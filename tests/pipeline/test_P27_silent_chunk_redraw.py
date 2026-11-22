# Feature: pipeline, Property 4: P27 - Near-silent chunks are redrawn up to the limit, then withheld (R3.4, Requirement 8 criterion 10)
"""P27 (R3.4, Requirement 8 criterion 10): near-silent Chunks are redrawn up to
the Retry_Limit, a good Chunk stops being redrawn, a redraw touches only its
own Chunk, and a stem with a Chunk still silent afterwards is withheld with
reason ``silent-chunk`` and never published.

**Validates: Requirements 8.8, 8.9, 8.10**
"""

from collections import Counter

import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st

from pipeline import chunks
from pipeline.scorer import Decision, apply_decision
from pipeline.separator import ChunkSettings

RATE = 100
FLOORS = ChunkSettings(silence_floor_db=-60.0, activity_floor_db=-50.0)


def _good(start: int, end: int) -> np.ndarray:
    return (0.5 * np.sin(np.arange(start, end) * 0.3 + 1.0)).astype(np.float32)


def _silent(start: int, end: int) -> np.ndarray:
    return np.zeros(end - start, dtype=np.float32)


@st.composite
def scenarios(draw):
    n_samples = draw(st.integers(1, 1500))  # up to 15 s: chunk 2 s, xfade 0.2 s
    p = chunks.plan(n_samples, RATE, 2.0, 0.2)
    # Attempts that come back silent per chunk: 0..25, or None for forever.
    script = draw(
        st.lists(
            st.one_of(st.none(), st.integers(0, 25)),
            min_size=len(p.spans),
            max_size=len(p.spans),
        )
    )
    return p, script, draw(st.integers(0, 20))


@settings(max_examples=150, deadline=None)
@given(scenarios())
def test_P27_silent_chunk_redraw_limit_then_withheld(scenario):
    """P27 / R3.4: redraw up to the limit, then withhold with 'silent-chunk'."""
    p, script, limit = scenario
    by_start = {s.start: script[s.index] for s in p.spans}
    calls: Counter = Counter()

    def scripted(start, end):
        calls[start] += 1
        n_silent = by_start[start]
        if n_silent is None or calls[start] <= n_silent:
            return _silent(start, end)
        return _good(start, end)

    source = np.full(p.n_samples, 0.5, dtype=np.float32)  # input is active
    res = chunks.generate(scripted, p, FLOORS, limit, source=source)

    expected_draws, expected_silent = [], []
    for span, n_silent in zip(p.spans, script):
        if n_silent is None or n_silent > limit:
            expected_draws.append(1 + limit)
            expected_silent.append(span.index)
        else:
            expected_draws.append(n_silent + 1)  # good chunk stops being redrawn

    assert len(res.draws) == len(p.spans)
    for span, used in zip(p.spans, res.draws):
        assert used <= 1 + limit
        assert calls[span.start] == used  # draws reported match real calls
    assert res.draws == expected_draws
    assert res.silent_chunks == expected_silent

    # A redraw replaces only its own chunk: the audio equals one built from
    # each chunk's final result drawn exactly once.
    def final(start, end):
        n_silent = by_start[start]
        return _silent(start, end) if n_silent is None or n_silent > limit else _good(start, end)

    ref = chunks.generate(final, p, FLOORS, 0, source=source)
    assert np.array_equal(res.audio, ref.audio)

    # Withheld iff any chunk is still silent; reason is 'silent-chunk'.
    assert res.withheld == bool(expected_silent)
    assert res.reason == (chunks.SILENT_CHUNK if expected_silent else None)
    assert chunks.SILENT_CHUNK == "silent-chunk"

    # A withheld stem is never listed as published.
    decision = Decision(
        scored=False, publish=not res.withheld, reasons=(res.reason,) if res.withheld else ()
    )
    stem = apply_decision({"kind": "instrument-fake"}, decision)
    if res.withheld:
        assert stem["status"] == "withheld"
        assert stem["status"] != "published"
        assert stem["reasons"] == ["silent-chunk"]
    else:
        assert stem["status"] == "published"
