"""Chunk plan, crossfade and redraw rule (Requirement 8, criteria 6 to 10).

Pure numpy. No model import. The model call is a ``draw(start, end)``
callable supplied by the Sam_Worker (or a scripted fake in tests).
"""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from typing import Callable, Protocol

import numpy as np

SILENT_CHUNK = "silent-chunk"


class Floors(Protocol):
    """Anything with the two floors in dBFS. ``ChunkSettings`` fits."""

    silence_floor_db: float
    activity_floor_db: float


@dataclass(frozen=True)
class ChunkSpan:
    index: int
    start: int  # sample, inclusive
    end: int  # sample, exclusive


@dataclass(frozen=True)
class ChunkPlan:
    n_samples: int
    rate: int
    chunk_samples: int
    xfade_samples: int
    spans: tuple[ChunkSpan, ...]


@dataclass
class ChunkedResult:
    audio: np.ndarray  # float32, n_samples long (best effort when withheld)
    withheld: bool = False
    reason: str | None = None  # "silent-chunk" when withheld
    draws: list[int] = field(default_factory=list)  # draws used per Chunk
    silent_chunks: list[int] = field(default_factory=list)  # still silent at the end


Draw = Callable[[int, int], np.ndarray]
# Draw that is told which Chunk (0-based) and which try (1 for the first draw,
# 2 to retry_limit + 1 for Redraws) it is making, so it can seed itself.
SeededDraw = Callable[[int, int, int, int], np.ndarray]


def draw_seed(side: str, kind: str, chunk: int, try_no: int) -> int:
    """Seed of one SAM draw: first 8 bytes of sha256 of ``side|kind|chunk|try``."""
    text = f"{side}|{kind}|{chunk}|{try_no}"
    return int.from_bytes(hashlib.sha256(text.encode("utf-8")).digest()[:8], "big")


def plan(n_samples: int, rate: int, chunk_sec: float, xfade_sec: float) -> ChunkPlan:
    """Split ``n_samples`` into Chunks of ``chunk_sec`` overlapping by ``xfade_sec``.

    Chunk i starts at ``i * (chunk - xfade)``. The last Chunk ends at
    ``n_samples`` and is always longer than the crossfade. An empty input
    gives no Chunks.
    """
    if n_samples < 0:
        raise ValueError("n_samples must be >= 0")
    chunk = int(round(chunk_sec * rate))
    xfade = int(round(xfade_sec * rate))
    if chunk <= 0:
        raise ValueError("chunk length must be positive")
    if xfade <= 0 or 2 * xfade >= chunk:
        raise ValueError("crossfade must be > 0 and under half the chunk length")
    spans: list[ChunkSpan] = []
    if n_samples > 0:
        hop = chunk - xfade
        start = 0
        while True:
            end = min(start + chunk, n_samples)
            spans.append(ChunkSpan(len(spans), start, end))
            if end >= n_samples:
                break
            start += hop
    return ChunkPlan(n_samples, rate, chunk, xfade, tuple(spans))


def level_db(x: np.ndarray) -> float:
    """RMS level in dBFS; ``-inf`` for empty or all-zero audio."""
    if x.size == 0:
        return -math.inf
    rms = float(np.sqrt(np.mean(np.square(x.astype(np.float64)))))
    if rms <= 0.0 or not math.isfinite(rms):
        return -math.inf
    return 20.0 * math.log10(rms)


def is_near_silent(chunk: np.ndarray, input_span: np.ndarray | None, floors: Floors) -> bool:
    """True when the Chunk is below the silence floor while its input span is
    above the activity floor. ``input_span`` None counts as active."""
    if not level_db(chunk) < floors.silence_floor_db:
        return False
    if input_span is None:
        return True
    return level_db(input_span) > floors.activity_floor_db


def generate(
    draw: Draw | None,
    plan: ChunkPlan,  # noqa: F811 - parameter name follows the design
    floors: Floors,
    retry_limit: int,
    *,
    source: np.ndarray | None = None,
    seeded_draw: SeededDraw | None = None,
) -> ChunkedResult:
    """Draw every Chunk, redraw near-silent ones, crossfade into one array.

    Each Chunk gets at most ``1 + retry_limit`` draws. A Chunk that comes
    back good is never redrawn, and a redraw replaces only its own Chunk.
    A Chunk still near-silent after ``retry_limit`` redraws makes the result
    ``withheld`` with reason ``silent-chunk``. ``source`` is the input audio
    (same length as the plan) used for the activity test; without it every
    span counts as active. When ``seeded_draw`` is given it is used instead of
    ``draw`` and is called as ``seeded_draw(start, end, chunk_index, try_no)``.
    """
    if seeded_draw is None and draw is None:
        raise ValueError("draw or seeded_draw is required")
    if retry_limit < 0:
        raise ValueError("retry_limit must be >= 0")
    if source is not None and len(source) != plan.n_samples:
        raise ValueError("source length must equal the plan length")

    out = np.zeros(plan.n_samples, dtype=np.float64)
    draws: list[int] = []
    silent: list[int] = []
    last = len(plan.spans) - 1
    for span in plan.spans:
        length = span.end - span.start
        in_span = None if source is None else source[span.start : span.end]
        used = 0
        while True:
            if seeded_draw is not None:
                raw = seeded_draw(span.start, span.end, span.index, used + 1)
            else:
                raw = draw(span.start, span.end)  # type: ignore[misc]
            audio = np.asarray(raw, dtype=np.float32)
            used += 1
            if audio.shape != (length,):
                raise ValueError("draw must return a 1-D array of end - start samples")
            if not is_near_silent(audio, in_span, floors):
                still_silent = False
                break
            if used > retry_limit:
                still_silent = True
                break
        draws.append(used)
        if still_silent:
            silent.append(span.index)

        w = np.ones(length, dtype=np.float64)
        x = min(plan.xfade_samples, length)
        if span.index > 0:
            w[:x] = np.linspace(0.0, 1.0, x, endpoint=False) if x else w[:0]
        if span.index < last:
            w[length - x :] = np.linspace(1.0, 0.0, x, endpoint=False) if x else w[:0]
        out[span.start : span.end] += audio.astype(np.float64) * w

    return ChunkedResult(
        audio=out.astype(np.float32),
        withheld=bool(silent),
        reason=SILENT_CHUNK if silent else None,
        draws=draws,
        silent_chunks=silent,
    )
