"""Band candidates and the choice among them (design, "Band candidates").

Nine candidates, no SAM-based one and no kim_band. The scoring is injected as a
callable so this module needs no models. No heavy imports.
"""

from __future__ import annotations

import math
from typing import Callable, Mapping, Sequence

import numpy as np

from pipeline import voice_ensemble
from pipeline.separator import Audio, BandChoice

# The design's table order; it is the last tie-break.
CANDIDATE_NAMES: tuple[str, ...] = (
    "rof_band",
    "revive_band",
    "resinst_band",
    "fv7z_band",
    "ens_band",
    "demucs_band",
    "ens_all_band",
    "minus_voice",
    "minus_voice2",
)
ROFORMER_BANDS: tuple[str, ...] = ("rof_band", "revive_band", "resinst_band", "fv7z_band")
MODEL_BANDS: tuple[str, ...] = ROFORMER_BANDS + ("demucs_band",)
CLEAN_BAND_NAME = "clean"

# score(name, samples) -> (leak_db, kept) for the `band` kind
CandidateScorer = Callable[[str, np.ndarray], "tuple[float | None, float | None]"]


def _arr(x: "np.ndarray | Audio") -> np.ndarray:
    return np.asarray(x.samples if isinstance(x, Audio) else x, dtype=np.float32)


def make_candidates(
    gained: "np.ndarray | Audio",
    model_bands: Mapping[str, "np.ndarray | Audio"],
    voice_tracks: Sequence["np.ndarray | Audio"] | None,
) -> dict[str, np.ndarray]:
    """Build the candidates in design-table order, as float32 arrays.

    `model_bands` holds the model outputs by name (`rof_band`, `revive_band`,
    `resinst_band`, `fv7z_band`, `demucs_band`). `voice_tracks` are the four
    voice tracks of the voice ensemble. A candidate whose inputs are missing is
    left out. All candidates are cut to the shortest input length.
    """
    g = _arr(gained)
    bands = {k: _arr(v) for k, v in model_bands.items() if k in MODEL_BANDS}
    voices = [_arr(v) for v in voice_tracks] if voice_tracks else []
    n = min([g.shape[0]] + [b.shape[0] for b in bands.values()] + [v.shape[0] for v in voices])
    out: dict[str, np.ndarray] = {}
    have_four = all(k in bands for k in ROFORMER_BANDS)
    minus1 = minus2 = None
    if len(voices) >= 3:
        minus1 = g[:n] - voice_ensemble.ensemble_voice([v[:n] for v in voices])
        minus2 = g[:n] - voice_ensemble.second_quietest([v[:n] for v in voices])
    for name in CANDIDATE_NAMES:
        if name in MODEL_BANDS:
            if name in bands:
                out[name] = bands[name][:n]
        elif name == "ens_band" and have_four:
            out[name] = voice_ensemble.quietest([bands[k][:n] for k in ROFORMER_BANDS])
        elif name == "ens_all_band" and have_four and "demucs_band" in bands:
            out[name] = voice_ensemble.quietest([bands[k][:n] for k in MODEL_BANDS])
        elif name == "minus_voice" and minus1 is not None:
            out[name] = minus1.astype(np.float32)
        elif name == "minus_voice2" and minus2 is not None:
            out[name] = minus2.astype(np.float32)
    return out


def _num(value: "float | None") -> float:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return -math.inf
    return float(value)


def choose_band(candidates: Mapping[str, "np.ndarray | Audio"], score: CandidateScorer) -> BandChoice:
    """Score every candidate and pick: highest Leak_Score, then higher Kept_Score, then earlier name.

    Names not in CANDIDATE_NAMES are refused. An unavailable (None or NaN)
    score ranks below every real score. Raises ValueError if `candidates` is empty.
    """
    unknown = [k for k in candidates if k not in CANDIDATE_NAMES]
    if unknown:
        raise ValueError(f"unknown band candidate: {unknown[0]}")
    if not candidates:
        raise ValueError("no band candidates")
    leaks: dict[str, float] = {}
    kepts: dict[str, float] = {}
    best_name = None
    best_key = None
    for index, name in enumerate(CANDIDATE_NAMES):
        if name not in candidates:
            continue
        leak, kept = score(name, _arr(candidates[name]))
        leaks[name] = _num(leak)
        kepts[name] = _num(kept)
        key = (leaks[name], kepts[name], -index)
        if best_key is None or key > best_key:
            best_key, best_name = key, name
    assert best_name is not None
    return BandChoice(
        audio=Audio(_arr(candidates[best_name])),
        name=best_name,
        leak_scores=leaks,
        kept_scores=kepts,
    )


def nonvocal_band(clean: "np.ndarray | Audio") -> BandChoice:
    """A non-vocal Side makes no candidates: its band is the clean mix."""
    return BandChoice(audio=Audio(_arr(clean)), name=CLEAN_BAND_NAME)
