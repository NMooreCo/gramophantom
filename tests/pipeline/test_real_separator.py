"""RealSeparator with fake model runners injected (no models, no GPU)."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from pipeline import bands, voice_ensemble
from pipeline.models import ModelError
from pipeline.separator import (
    VOICE_MODELS,
    Audio,
    ChunkSettings,
    InstrumentRequest,
    InstrumentResult,
    RealSeparator,
)

N = 6000


def _gained() -> Audio:
    rng = np.random.default_rng(3)
    t = np.arange(N) / 48000
    x = 0.4 * np.sin(2 * np.pi * 440 * t) + 0.1 * rng.standard_normal(N)
    return Audio(x.astype(np.float32))


def _weights(tmp_path: Path, *, skip: str | None = None, corrupt: str | None = None) -> tuple[Path, Path]:
    """A weights folder and a models.json with a tiny file pair per voice model."""
    folder = tmp_path / "weights"
    entries = []
    for spec in VOICE_MODELS:
        files = []
        for ext, body in (("ckpt", f"ckpt-{spec.tag}".encode()), ("yaml", f"yaml-{spec.tag}".encode())):
            rel = f"roformer/{spec.tag}.{ext}"
            digest = hashlib.sha256(body).hexdigest()
            if spec.tag != skip:
                (folder / "roformer").mkdir(parents=True, exist_ok=True)
                (folder / rel).write_bytes(b"tampered" if spec.tag == corrupt else body)
            files.append({"file": rel, "bytes": len(body), "sha256": digest})
        entries.append({"role": "voice ensemble", "name": spec.name, "files": files})
    models_json = tmp_path / "models.json"
    models_json.write_text(json.dumps({"format": "gramophantom-models/1", "models": entries}), encoding="utf-8")
    return folder, models_json


class FakeRunner:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []
        self.closed = 0

    def split(self, spec, ckpt, audio):
        self.calls.append((spec.tag, Path(ckpt).name))
        k = {"rof": 0.6, "revive": 0.5, "resinst": 0.4, "fv7z": 0.3}[spec.tag]
        voc = (k * audio).astype(np.float32)
        return voc, (audio - voc).astype(np.float32)

    def close(self) -> None:
        self.closed += 1


class FakeDemucs:
    def __init__(self) -> None:
        self.calls = 0
        self.closed = 0

    def split(self, audio):
        self.calls += 1
        return (0.2 * audio).astype(np.float32), (0.8 * audio).astype(np.float32)

    def close(self) -> None:
        self.closed += 1


class RmsScorer:
    """Quieter candidates score higher; records every stem it sees."""

    def __init__(self) -> None:
        self.stems: list[np.ndarray] = []
        self.closed = 0

    def score(self, kind, gained=None, stem=None):
        assert kind == "band" and gained is not None
        self.stems.append(stem.samples)
        return SimpleNamespace(leak_db=-float(np.sqrt(np.mean(stem.samples.astype(np.float64) ** 2))), kept=None)

    def close(self) -> None:
        self.closed += 1


def _make(tmp_path: Path, **kw):
    folder, mj = _weights(tmp_path, **kw)
    runner, demucs, scorer = FakeRunner(), FakeDemucs(), RmsScorer()
    sep = RealSeparator(weights_folder=folder, models_json=mj, runner=runner, demucs=demucs, scorer=scorer)
    return sep, runner, demucs, scorer


def _expected_tracks(g: np.ndarray) -> list[np.ndarray]:
    ks = {"rof": 0.6, "revive": 0.5, "resinst": 0.4, "fv7z": 0.3}
    out = []
    for s in VOICE_MODELS:
        voc = (ks[s.tag] * g).astype(np.float32)
        band = (g - voc).astype(np.float32)
        out.append(voc if s.kind == "vocal" else (g - band).astype(np.float32))
    return out


def test_voice_is_the_ensemble_of_four_tracks(tmp_path: Path) -> None:
    sep, runner, _, _ = _make(tmp_path)
    g = _gained()
    v = sep.voice(g, vocal=True)
    assert v is not None and v.n_samples == g.n_samples
    expected = voice_ensemble.ensemble_voice(_expected_tracks(g.samples))
    np.testing.assert_allclose(v.samples, expected, atol=1e-6)
    assert [t for t, _ in runner.calls] == ["rof", "revive", "resinst", "fv7z"]
    assert runner.calls[0][1] == "rof.ckpt"


def test_instrumental_voice_track_is_gained_minus_band(tmp_path: Path) -> None:
    sep, *_ = _make(tmp_path)
    g = _gained()
    sep.voice(g, vocal=True)
    # fv7z is instrumental: its band is 0.7 g, so its voice track is 0.3 g
    np.testing.assert_allclose(sep._voice_tracks["fv7z"], 0.3 * g.samples, atol=1e-6)
    np.testing.assert_allclose(sep._model_bands["fv7z_band"], 0.7 * g.samples, atol=1e-6)


def test_not_vocal_returns_none_and_runs_nothing(tmp_path: Path) -> None:
    sep, runner, _, _ = _make(tmp_path)
    assert sep.voice(_gained(), vocal=False) is None
    assert runner.calls == []


def test_band_reuses_voice_runs_and_scores_the_candidate_set(tmp_path: Path) -> None:
    sep, runner, demucs, scorer = _make(tmp_path)
    g = _gained()
    voice = sep.voice(g, vocal=True)
    choice = sep.band(g, voice)
    assert len(runner.calls) == 4  # not rerun
    assert demucs.calls == 1
    assert len(scorer.stems) == len(bands.CANDIDATE_NAMES) == 9
    # same choice as bands.choose_band run by hand over the same inputs
    model_bands = {s.band_name: _expected_band(s.tag, g.samples) for s in VOICE_MODELS}
    model_bands["demucs_band"] = (0.8 * g.samples).astype(np.float32)
    cands = bands.make_candidates(g, model_bands, _expected_tracks(g.samples))
    want = bands.choose_band(
        cands, lambda n, a: (-float(np.sqrt(np.mean(a.astype(np.float64) ** 2))), None)
    )
    assert choice.name == want.name
    assert set(choice.leak_scores) == set(bands.CANDIDATE_NAMES)
    np.testing.assert_allclose(choice.audio.samples, want.audio.samples, atol=1e-6)
    info = sep.run_info()
    assert info["band"] == choice.name
    assert info["settings"]["precision"] == "fp32"
    assert all(len(m["version"]) == 12 for m in info["models"][:4])


def _expected_band(tag: str, g: np.ndarray) -> np.ndarray:
    ks = {"rof": 0.6, "revive": 0.5, "resinst": 0.4, "fv7z": 0.3}
    return (g - (ks[tag] * g).astype(np.float32)).astype(np.float32)


def test_band_frees_models_after_the_side(tmp_path: Path) -> None:
    sep, runner, demucs, scorer = _make(tmp_path)
    g = _gained()
    sep.band(g, sep.voice(g, vocal=True))
    assert demucs.closed >= 1 and scorer.closed == 1 and runner.closed >= 4
    assert sep._voice_tracks == {} and sep._key is None


def test_band_without_a_voice_run_recomputes(tmp_path: Path) -> None:
    sep, runner, *_ = _make(tmp_path)
    g = _gained()
    sep.band(g, Audio(g.samples * 0.5))  # resumed run: no cache
    assert len(runner.calls) == 4


def test_nonvocal_band_is_the_given_audio(tmp_path: Path) -> None:
    sep, runner, demucs, scorer = _make(tmp_path)
    g = _gained()
    choice = sep.band(g, None)
    assert choice.name == bands.CLEAN_BAND_NAME
    np.testing.assert_array_equal(choice.audio.samples, g.samples)
    assert runner.calls == [] and demucs.calls == 0 and scorer.stems == []


def test_missing_weight_raises_model_missing_before_any_run(tmp_path: Path) -> None:
    sep, runner, *_ = _make(tmp_path, skip="resinst")
    with pytest.raises(ModelError) as e:
        sep.voice(_gained(), vocal=True)
    assert e.value.code == "model-missing"
    assert runner.calls == []


def test_checksum_mismatch_raises(tmp_path: Path) -> None:
    sep, runner, *_ = _make(tmp_path, corrupt="fv7z")
    with pytest.raises(ModelError) as e:
        sep.voice(_gained(), vocal=True)
    assert e.value.code == "model-checksum-mismatch"
    assert runner.calls == []


def test_runner_failure_propagates_and_leaves_no_cache(tmp_path: Path) -> None:
    sep, runner, *_ = _make(tmp_path)

    def boom(spec, ckpt, audio):
        raise RuntimeError("cuda out of memory")

    runner.split = boom  # type: ignore[method-assign]
    with pytest.raises(RuntimeError):
        sep.voice(_gained(), vocal=True)
    assert sep._voice_tracks == {}


def test_instruments_delegate_to_sam_client_and_propagate_errors(tmp_path: Path) -> None:
    from pipeline.sam_client import SamWorkerError

    folder, mj = _weights(tmp_path)
    seen = {}

    class Sam:
        def generate(self, band, requests, settings):
            seen["args"] = (band, requests, settings)
            return [InstrumentResult(r.kind, band) for r in requests]

    runner = FakeRunner()
    sep = RealSeparator(weights_folder=folder, models_json=mj, runner=runner, sam_client=Sam())
    b = _gained()
    reqs = [InstrumentRequest("clarinet", "clarinet")]
    out = sep.instruments(b, reqs, ChunkSettings())
    assert [r.kind for r in out] == ["clarinet"] and seen["args"][1] == reqs
    assert runner.closed >= 1  # GPU released first

    class Bad:
        def generate(self, *a):
            raise SamWorkerError("timeout")

    sep2 = RealSeparator(weights_folder=folder, models_json=mj, runner=runner, sam_client=Bad())
    with pytest.raises(SamWorkerError):
        sep2.instruments(b, reqs, ChunkSettings())
