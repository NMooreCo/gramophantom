"""P9: a published loop is a whole number of beats (R3.3, Requirement 11 criterion 10).

Feature: pipeline, Property 2: P9 - A published loop is a whole number of beats (R3.3)

**Validates: Requirements 11.10, 11.3**
"""

from __future__ import annotations

from hypothesis import given, settings, strategies as st

from pipeline.tempo import build_tempo_map, choose_loops, loop_to_dict, sanitize_beats


@st.composite
def drifting_beats(draw):
    """Strictly increasing beats whose gap (0.3 to 1.0 s) drifts slowly with small jitter."""
    n = draw(st.integers(min_value=2, max_value=120))
    gap = draw(st.floats(min_value=0.3, max_value=1.0))
    drift = draw(st.floats(min_value=-0.01, max_value=0.01))
    jitters = draw(st.lists(st.floats(min_value=-0.02, max_value=0.02), min_size=n, max_size=n))
    t = draw(st.floats(min_value=0.0, max_value=5.0))
    beats = [t]
    for j in jitters[1:]:
        gap = min(1.0, max(0.3, gap + drift))
        t += min(1.0, max(0.3, gap + j))
        beats.append(t)
    return beats


def _values(n):
    return st.lists(st.floats(min_value=0.0, max_value=1.0), min_size=n, max_size=n)


@st.composite
def loop_inputs(draw):
    beats = draw(drifting_beats())
    bpb = draw(st.integers(min_value=1, max_value=8))
    strength = draw(_values(len(beats)))
    rms = draw(st.one_of(st.none(), _values(len(beats))))
    return beats, bpb, strength, rms


def _check_loops(loops, markers, bpb):
    for lp in loops:
        assert lp.startSec in markers
        assert lp.endSec in markers
        assert isinstance(lp.nBeats, int)
        assert markers.index(lp.endSec) - markers.index(lp.startSec) == lp.nBeats
        assert lp.nBeats % bpb == 0
        assert 1 <= lp.nBeats // bpb <= 8
        d = loop_to_dict(lp)
        assert set(d) == {"startSec", "endSec"}
        assert 0 <= d["startSec"] < d["endSec"]


@settings(max_examples=150, deadline=None)
@given(loop_inputs())
def test_P9_loop_points_are_beat_markers_and_whole_bars(inp):
    """P9 (R3.3): loop points sit on tempo-map beat markers, spanning whole bars of 1 to 8."""
    beats, bpb, strength, rms = inp
    duration = beats[-1] + 1.0
    tm = build_tempo_map(beats, duration)
    clean = sanitize_beats(beats, duration)
    if tm is None:
        # Not a tempo map: no loops are published for it.
        return
    markers = list(tm.beats)
    assert markers == clean
    n = len(markers)
    loops = choose_loops(markers, bpb, strength[:n], None if rms is None else rms[:n])
    _check_loops(loops, markers, bpb)
