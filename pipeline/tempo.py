"""Tempo map, key text and loop points (pure parts).

No librosa, numpy or scipy import at module level: everything here is plain
Python so it can be tested without audio. The audio estimation is added later
and imports librosa inside its functions.

Requirement 11, design section "Tempo, key and loops".
"""

from __future__ import annotations

import math
import re
import statistics
from dataclasses import dataclass
from typing import NamedTuple, Optional, Sequence

MIN_BEATS = 2
MAX_BEATS = 20_000
MAX_BPM = 400.0
MAX_LOOPS = 3
MAX_BARS = 8
# Preference order of the bar count k (design: 4, then 2, 8, 1, 3, 5, 6, 7).
K_PREFERENCE: tuple[int, ...] = (4, 2, 8, 1, 3, 5, 6, 7)

KEY_PATTERN = re.compile(r"^[A-G]#? (major|minor) [+-]\d{1,2}c$")
TONICS: tuple[str, ...] = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
MODES: tuple[str, ...] = ("major", "minor")


@dataclass(frozen=True)
class Loop:
    """A loop on beat markers: startSec = beats[startIndex], endSec = beats[startIndex + nBeats]."""

    startSec: float
    endSec: float
    startIndex: int
    nBeats: int


@dataclass(frozen=True)
class TempoMap:
    medianBpm: float
    beats: tuple[float, ...]


# ---------------------------------------------------------------- tempo map


def round_beats(beats: Sequence[float]) -> list[float]:
    """Round each beat to 0.001 s."""
    return [round(float(b), 3) for b in beats]


def sanitize_beats(beats: Sequence[float], duration_sec: float) -> list[float]:
    """Round to 0.001 s, then drop non-finite, negative or beyond-duration beats and any
    beat not strictly greater than the one kept before it."""
    out: list[float] = []
    for raw in beats:
        b = float(raw)
        if not math.isfinite(b):
            continue
        b = round(b, 3)
        if b < 0 or b > duration_sec:
            continue
        if out and not b > out[-1]:
            continue
        out.append(b)
    return out


def median_bpm(beats: Sequence[float]) -> Optional[float]:
    """Median of 60 / diff(beats), rounded to 0.01. None if fewer than two beats."""
    if len(beats) < MIN_BEATS:
        return None
    tempos = [60.0 / (b - a) for a, b in zip(beats, beats[1:]) if b > a]
    if not tempos:
        return None
    return round(statistics.median(tempos), 2)


def build_tempo_map(beats: Sequence[float], duration_sec: float) -> Optional[TempoMap]:
    """Sanitize beats and return the Tempo_Map, or None (the `no-tempo-map` case):
    fewer than 2 beats, more than 20,000, or medianBpm outside (0, 400]."""
    clean = sanitize_beats(beats, duration_sec)
    if len(clean) < MIN_BEATS or len(clean) > MAX_BEATS:
        return None
    bpm = median_bpm(clean)
    if bpm is None or not (0 < bpm <= MAX_BPM):
        return None
    return TempoMap(medianBpm=bpm, beats=tuple(clean))


def tempo_map_to_dict(tm: TempoMap) -> dict:
    return {"medianBpm": tm.medianBpm, "beats": list(tm.beats)}


# ---------------------------------------------------------------------- key


def fold_cents(cents: float) -> int:
    """Round an offset from A440 in cents and fold it into -50..+50."""
    c = int(round(cents))
    c = (c + 50) % 100 - 50  # now in -50..49
    if c == -50 and cents > 0:
        c = 50
    return c


def format_key(tonic: str, mode: str, cents: float) -> str:
    """`<tonic> <mode> <+|-><cents>c`, e.g. `F# major -8c`. Raises ValueError on bad input."""
    if tonic not in TONICS:
        raise ValueError(f"bad tonic: {tonic!r}")
    if mode not in MODES:
        raise ValueError(f"bad mode: {mode!r}")
    if not math.isfinite(cents):
        raise ValueError("cents must be finite")
    c = fold_cents(cents)
    text = f"{tonic} {mode} {'-' if c < 0 else '+'}{abs(c)}c"
    if not KEY_PATTERN.match(text):  # defensive
        raise ValueError(f"bad key text: {text!r}")
    return text


def is_valid_key_text(text: str) -> bool:
    return isinstance(text, str) and KEY_PATTERN.match(text) is not None


# -------------------------------------------------------------------- loops


def _mean(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def downbeat_phase(strength: Sequence[float], beats_per_bar: int) -> int:
    """Phase p in 0..B-1 whose beats (index p, p+B, ...) have the highest mean strength.
    Ties go to the lowest phase."""
    best_p, best_v = 0, -math.inf
    for p in range(beats_per_bar):
        v = _mean(list(strength[p::beats_per_bar]))
        if v > best_v:
            best_p, best_v = p, v
    return best_p


def choose_loops(
    beats: Sequence[float],
    beats_per_bar: int,
    strength: Sequence[float],
    rms: Optional[Sequence[float]] = None,
) -> list[Loop]:
    """Choose up to three loops on beat markers, best first.

    `strength[i]` is the low-band onset strength at beat i (used for the downbeat phase);
    `rms[i]` is the band-stem RMS at beat i (defaults to `strength`). Loop (i, n) is scored
    by the mean `rms` over beats i..i+n-1. A loop starts at index p + B*j and spans n = B*k
    beats, k in 1..8, with start + n <= len(beats) - 1. Order: k preference (4, 2, 8, 1, 3,
    5, 6, 7), then higher mean rms, then earlier start. Returns [] if no candidate fits or
    the inputs are unusable.
    """
    b = int(beats_per_bar)
    if b < 1 or len(beats) < MIN_BEATS or len(strength) < len(beats):
        return []
    values = strength if rms is None else rms
    if len(values) < len(beats):
        return []
    last = len(beats) - 1
    p = downbeat_phase(strength[: len(beats)], b)
    candidates: list[tuple[int, float, int, int]] = []
    for k_rank, k in enumerate(K_PREFERENCE):
        n = b * k
        i = p
        while i + n <= last:
            candidates.append((k_rank, -_mean(list(values[i : i + n])), i, n))
            i += b
    candidates.sort()
    return [
        Loop(startSec=float(beats[i]), endSec=float(beats[i + n]), startIndex=i, nBeats=n)
        for _, _, i, n in candidates[:MAX_LOOPS]
    ]


def loop_to_dict(loop: Loop) -> dict:
    return {"startSec": loop.startSec, "endSec": loop.endSec}


# ----------------------------------------------------------- audio analysis
# librosa, numpy and scipy are imported inside the functions below only.

ANALYSIS_RATE = 22_050
ONSET_HOP = 256
MIN_ANALYSIS_BPM = 70.0
MAX_ANALYSIS_BPM = 180.0
START_BPM = 110.0
TIGHTNESS = 30
LOW_BAND_FMAX = 200
SKIP_FACTOR = 1.6
DOUBLE_FACTOR = 0.6
SAVGOL_WINDOW = 9
SAVGOL_ORDER = 2
# Krumhansl-Schmuckler key profiles (index 0 = tonic).
KS_MAJOR: tuple[float, ...] = (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88)
KS_MINOR: tuple[float, ...] = (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17)
FLAT_CHROMA_RATIO = 1e-3


class AnalysisResult(NamedTuple):
    """Same shape as `night.TempoAnalysis(beats, key, strength, rms)`."""

    beats: Sequence[float] = ()
    key: Optional[str] = None
    strength: Sequence[float] = ()
    rms: Optional[Sequence[float]] = None


def fold_bpm(bpm: float, low: float = MIN_ANALYSIS_BPM, high: float = MAX_ANALYSIS_BPM) -> float:
    """Halve or double a tempo until it lies in [low, high]."""
    if not math.isfinite(bpm) or bpm <= 0:
        return START_BPM
    while bpm < low:
        bpm *= 2.0
    while bpm > high:
        bpm /= 2.0
    return bpm


def clean_beats(beats: Sequence[float]) -> list[float]:
    """Beatlock clean pass: fill a beat after a gap over 1.6x the recent median, drop a beat
    that follows under 0.6x of it, then Savitzky-Golay smoothing (window 9, order 2)."""
    if len(beats) == 0:
        return []
    out = [float(beats[0])]
    for raw in beats[1:]:
        b = float(raw)
        gap = b - out[-1]
        if gap <= 0:
            continue
        if len(out) > 2:
            window = out[-9:]
            recent = statistics.median([q - p for p, q in zip(window, window[1:])])
        else:
            recent = gap
        if gap < DOUBLE_FACTOR * recent:
            continue
        if gap > SKIP_FACTOR * recent:
            out.append(out[-1] + gap / 2)
        out.append(b)
    if len(out) >= SAVGOL_WINDOW:
        from scipy.signal import savgol_filter

        out = [float(v) for v in savgol_filter(out, SAVGOL_WINDOW, SAVGOL_ORDER)]
    return out


def _mono_float(samples, rate: int):
    import librosa
    import numpy as np

    y = np.asarray(samples, dtype=np.float32)
    if y.ndim > 1:
        y = y.mean(axis=0) if y.shape[0] < y.shape[-1] else y.mean(axis=1)
    y = np.nan_to_num(y, nan=0.0, posinf=0.0, neginf=0.0)
    if int(rate) != ANALYSIS_RATE and y.size:
        y = librosa.resample(y, orig_sr=int(rate), target_sr=ANALYSIS_RATE)
    return np.ascontiguousarray(y, dtype=np.float32)


def estimate_key(y, sr: int = ANALYSIS_RATE) -> Optional[str]:
    """Key text from tuning (cents from A440, folded to -50..+50) and CQT chroma matched
    against the Krumhansl-Schmuckler profiles. None when the chroma is flat."""
    import librosa
    import numpy as np

    if y.size < sr // 2 or float(np.max(np.abs(y))) < 1e-5:
        return None
    tuning = float(librosa.estimate_tuning(y=y, sr=sr))  # fractions of a semitone
    if not math.isfinite(tuning):
        tuning = 0.0
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr, tuning=tuning)
    profile = chroma.sum(axis=1).astype(np.float64)
    if not np.all(np.isfinite(profile)) or profile.sum() <= 0:
        return None
    if float(profile.max() - profile.min()) <= FLAT_CHROMA_RATIO * float(profile.max()):
        return None
    best: Optional[tuple[float, int, str]] = None
    for mode, ks in (("major", KS_MAJOR), ("minor", KS_MINOR)):
        k = np.asarray(ks, dtype=np.float64)
        for tonic in range(12):
            r = float(np.corrcoef(profile, np.roll(k, tonic))[0, 1])
            if math.isfinite(r) and (best is None or r > best[0]):
                best = (r, tonic, mode)
    if best is None:
        return None
    return format_key(TONICS[best[1]], best[2], tuning * 100.0)


def analyse(band_samples, rate: int, beats_per_bar: int, duration_sec: float) -> AnalysisResult:
    """Beats (seconds), key text, low-band onset strength and band RMS at each beat.

    Deterministic; never raises on silence or featureless audio (returns no beats / no key).
    """
    import librosa
    import numpy as np

    y = _mono_float(band_samples, rate)
    if y.size < ANALYSIS_RATE // 4 or float(np.max(np.abs(y))) < 1e-6:
        return AnalysisResult()
    sr = ANALYSIS_RATE
    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=ONSET_HOP)
    beats: list[float] = []
    if onset.size and float(np.max(onset)) > 0:
        tempo = float(np.atleast_1d(
            librosa.feature.tempo(onset_envelope=onset, sr=sr, hop_length=ONSET_HOP, start_bpm=START_BPM)
        )[0])
        tempo = fold_bpm(tempo)
        _, raw = librosa.beat.beat_track(
            onset_envelope=onset, sr=sr, hop_length=ONSET_HOP, bpm=tempo, tightness=TIGHTNESS, units="time"
        )
        beats = sanitize_beats(clean_beats([float(b) for b in np.asarray(raw, dtype=float)]), duration_sec)
    try:
        key = estimate_key(y, sr)
    except Exception:  # noqa: BLE001 - key is optional
        key = None
    if len(beats) < MIN_BEATS:
        return AnalysisResult(beats=tuple(beats), key=key)
    low = librosa.onset.onset_strength(y=y, sr=sr, hop_length=ONSET_HOP, fmax=LOW_BAND_FMAX, n_mels=32)
    level = librosa.feature.rms(y=y, frame_length=1024, hop_length=ONSET_HOP)[0]
    frames = np.rint(np.asarray(beats) * sr / ONSET_HOP).astype(int)
    strength = [float(low[min(max(f, 0), len(low) - 1)]) for f in frames]
    rms = [float(level[min(max(f, 0), len(level) - 1)]) for f in frames]
    return AnalysisResult(beats=tuple(beats), key=key, strength=tuple(strength), rms=tuple(rms))


def analyse_tempo(band, rate: int, beats_per_bar: int, duration_sec: float) -> AnalysisResult:
    """The seam `night.run` calls: `analyse_tempo(band, rate, beats_per_bar, duration_sec)`."""
    return analyse(band, rate, beats_per_bar, duration_sec)
