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


# --- task 5.16: seeded draws -------------------------------------------------

def test_draw_seed_is_the_documented_hash_and_stable():
    import hashlib

    want = int.from_bytes(hashlib.sha256(b"side-a|instrument-banjo|0|1").digest()[:8], "big")
    assert chunks.draw_seed("side-a", "instrument-banjo", 0, 1) == want
    assert chunks.draw_seed("side-a", "instrument-banjo", 0, 1) == want
    assert 0 <= want < 2**64


def test_draw_seed_differs_when_any_part_changes():
    base = ("side-a", "instrument-banjo", 0, 1)
    seeds = {chunks.draw_seed(*base),
             chunks.draw_seed("side-b", *base[1:]),
             chunks.draw_seed(base[0], "instrument-piano", 0, 1),
             chunks.draw_seed(base[0], base[1], 1, 1),
             chunks.draw_seed(base[0], base[1], 0, 2)}
    assert len(seeds) == 5


def test_draw_seed_is_stable_across_processes():
    import subprocess
    import sys

    out = subprocess.run(
        [sys.executable, "-c",
         "from pipeline import chunks; print(chunks.draw_seed('side-a','instrument-banjo',3,2))"],
        capture_output=True, text=True, check=True).stdout.strip()
    assert int(out) == chunks.draw_seed("side-a", "instrument-banjo", 3, 2)


def _recorded_run():
    p = chunks.plan(5500, RATE, 20, 2)
    sig = np.full(5500, 0.3, np.float32)
    tries: dict[int, int] = {}
    seen: list[tuple[int, int, int]] = []

    def seeded(s, e, chunk, try_no):
        seen.append((chunk, try_no, chunks.draw_seed("side-a", "instrument-banjo", chunk, try_no)))
        tries[chunk] = try_no
        if chunk == 1 and try_no < 3:  # Chunk 1 needs two Redraws
            return np.zeros(e - s, np.float32)
        return sig[s:e]

    res = chunks.generate(None, p, FLOORS, 4, source=sig, seeded_draw=seeded)
    return res, seen


def test_generate_tells_the_draw_the_chunk_and_try_and_repeats_exactly():
    res, seen = _recorded_run()
    res2, seen2 = _recorded_run()
    assert [(c, t) for c, t, _ in seen if c == 1] == [(1, 1), (1, 2), (1, 3)]
    assert seen[0][:2] == (0, 1)  # chunk 0-based, try 1 first
    assert res.draws[1] == 3 and not res.withheld
    assert seen == seen2 and np.array_equal(res.audio, res2.audio)


def test_generate_needs_a_draw():
    p = chunks.plan(500, RATE, 20, 2)
    with pytest.raises(ValueError):
        chunks.generate(None, p, FLOORS, 1)
