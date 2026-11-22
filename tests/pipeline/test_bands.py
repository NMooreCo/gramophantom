"""Band candidates and choice (Requirements 7.3, 7.4, 7.6)."""

import numpy as np
import pytest

from pipeline import bands
from pipeline.separator import Audio


def _noise(seed, n=6000):
    return np.random.default_rng(seed).standard_normal(n).astype(np.float32) * 0.1


def _cands(names=bands.CANDIDATE_NAMES):
    return {name: _noise(i) for i, name in enumerate(names)}


def test_nine_candidates_no_sam_no_kim():
    assert len(bands.CANDIDATE_NAMES) == 9
    assert len(set(bands.CANDIDATE_NAMES)) == 9
    for name in bands.CANDIDATE_NAMES:
        assert "sam" not in name and "kim" not in name
        assert not name.startswith(("both", "trim"))


def test_make_candidates_builds_all_nine_in_order():
    gained = _noise(99)
    model_bands = {k: _noise(i) for i, k in enumerate(bands.MODEL_BANDS)}
    voices = [_noise(10 + i) for i in range(4)]
    out = bands.make_candidates(gained, model_bands, voices)
    assert tuple(out) == bands.CANDIDATE_NAMES
    assert all(v.shape == (6000,) and v.dtype == np.float32 for v in out.values())


def test_make_candidates_skips_missing_inputs():
    gained = _noise(99)
    out = bands.make_candidates(gained, {"rof_band": _noise(1)}, None)
    assert tuple(out) == ("rof_band",)


def test_highest_leak_wins():
    scores = {"rof_band": (30, 0.9), "fv7z_band": (45, 0.5), "demucs_band": (40, 0.99)}
    choice = bands.choose_band(_cands(tuple(scores)), lambda n, _s: scores[n])
    assert choice.name == "fv7z_band"
    assert set(choice.leak_scores) == set(scores) == set(choice.kept_scores)


def test_tie_goes_to_higher_kept_then_earlier_name():
    scores = {"rof_band": (40, 0.80), "demucs_band": (40, 0.95), "minus_voice": (40, 0.95)}
    choice = bands.choose_band(_cands(tuple(scores)), lambda n, _s: scores[n])
    assert choice.name == "demucs_band"  # equal leak, higher kept; demucs_band before minus_voice
    same = {"minus_voice2": (40, 0.9), "revive_band": (40, 0.9)}
    choice = bands.choose_band(_cands(tuple(same)), lambda n, _s: same[n])
    assert choice.name == "revive_band"  # all tied: earlier in the design table


def test_unavailable_score_loses_and_unknown_name_refused():
    scores = {"rof_band": (None, None), "ens_band": (float("nan"), 0.9), "minus_voice": (1.0, 0.1)}
    choice = bands.choose_band(_cands(tuple(scores)), lambda n, _s: scores[n])
    assert choice.name == "minus_voice"
    with pytest.raises(ValueError):
        bands.choose_band({"sam_band": _noise(1)}, lambda n, s: (1, 1))
    with pytest.raises(ValueError):
        bands.choose_band({"kim_band": _noise(1)}, lambda n, s: (1, 1))
    with pytest.raises(ValueError):
        bands.choose_band({}, lambda n, s: (1, 1))


def test_choice_is_deterministic():
    cands = _cands()
    score = lambda n, s: (float(np.abs(s).mean() * 100) // 1, 0.5)  # noqa: E731
    a = bands.choose_band(cands, score)
    b = bands.choose_band(cands, score)
    assert a.name == b.name and np.array_equal(a.audio.samples, b.audio.samples)


def test_nonvocal_band_is_the_clean_mix():
    clean = _noise(5)
    choice = bands.nonvocal_band(Audio(clean))
    assert choice.name == "clean"
    assert np.array_equal(choice.audio.samples, clean)
