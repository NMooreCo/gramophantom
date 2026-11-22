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
from typing import Optional, Sequence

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
