"""Unit tests for pipeline.chunks (task 1.4; Requirement 8 criteria 6 to 10)."""

import numpy as np
import pytest

from pipeline import chunks
from pipeline.separator import ChunkSettings

RATE = 100
FLOORS = ChunkSettings(silence_floor_db=-60.0, activity_floor_db=-50.0)


def test_plan_covers_input_with_crossfade_overlap():
    p = chunks.plan(5500, RATE, 20, 2)  # 55 s: chunk 2000, xfade 200
    assert p.spans[0].start == 0 and p.spans[-1].end == 5500
    for a, b in zip(p.spans, p.spans[1:]):
        assert a.end - b.start == p.xfade_samples
    assert all(s.end - s.start > p.xfade_samples for s in p.spans)


def test_plan_short_and_empty():
    assert len(chunks.plan(500, RATE, 20, 2).spans) == 1
    assert chunks.plan(0, RATE, 20, 2).spans == ()


def test_plan_rejects_bad_crossfade():
    with pytest.raises(ValueError):
        chunks.plan(1000, RATE, 20, 10)


def test_is_near_silent_needs_quiet_chunk_and_active_input():
    quiet, loud = np.zeros(50, np.float32), np.full(50, 0.5, np.float32)
    assert chunks.is_near_silent(quiet, loud, FLOORS)
    assert not chunks.is_near_silent(loud, loud, FLOORS)
    assert not chunks.is_near_silent(quiet, quiet, FLOORS)  # input silent too
    assert chunks.is_near_silent(quiet, None, FLOORS)


def test_generate_good_chunks_single_draw_and_reconstructs_signal():
    p = chunks.plan(5500, RATE, 20, 2)
    sig = np.full(5500, 0.3, np.float32)
    res = chunks.generate(lambda s, e: sig[s:e], p, FLOORS, 4, source=sig)
    assert not res.withheld and res.draws == [1] * len(p.spans)
    assert np.allclose(res.audio, sig, atol=1e-5)


def test_generate_redraws_only_the_silent_chunk():
    p = chunks.plan(5500, RATE, 20, 2)
    sig = np.full(5500, 0.3, np.float32)
    calls: dict[int, int] = {}

    def draw(s, e):
        calls[s] = calls.get(s, 0) + 1
        if s == p.spans[1].start and calls[s] < 3:
            return np.zeros(e - s, np.float32)
        return sig[s:e]

    res = chunks.generate(draw, p, FLOORS, 4, source=sig)
    assert not res.withheld and res.draws[1] == 3
    assert res.draws[0] == 1 and all(d == 1 for d in res.draws[2:])


def test_generate_withholds_after_limit_and_zero_means_no_redraw():
    p = chunks.plan(1500, RATE, 20, 2)
    sig = np.full(1500, 0.3, np.float32)
    n = {"c": 0}

    def draw(s, e):
        n["c"] += 1
        return np.zeros(e - s, np.float32)

    res = chunks.generate(draw, p, FLOORS, 3, source=sig)
    assert res.withheld and res.reason == "silent-chunk" and res.draws == [4]
    n["c"] = 0
    res0 = chunks.generate(draw, p, FLOORS, 0, source=sig)
    assert n["c"] == 1 and res0.withheld
