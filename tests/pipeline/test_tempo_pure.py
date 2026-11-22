"""Unit tests for the pure parts of pipeline/tempo.py (Requirement 11)."""

import sys

import pytest

from pipeline import tempo
from pipeline.tempo import (
    build_tempo_map,
    choose_loops,
    downbeat_phase,
    fold_cents,
    format_key,
    is_valid_key_text,
    median_bpm,
    sanitize_beats,
)


def test_no_librosa_at_import():
    assert "librosa" not in vars(tempo)


def test_sanitize_rounds_drops_non_increasing_and_beyond_duration():
    out = sanitize_beats([0.5004, 1.0, 1.0004, 0.9, 1.5, 2.0, 99.0], duration_sec=2.0)
    assert out == [0.5, 1.0, 1.5, 2.0]


def test_median_bpm_rounded_to_hundredths():
    assert median_bpm([0.0, 0.5, 1.0, 1.5]) == 120.0
    assert median_bpm([0.0, 0.7]) == 85.71
    assert median_bpm([1.0]) is None


def test_build_tempo_map_ok_and_rejections():
    tm = build_tempo_map([0.0, 0.5, 1.0], duration_sec=10)
    assert tm is not None and tm.medianBpm == 120.0 and tm.beats == (0.0, 0.5, 1.0)
    assert build_tempo_map([1.0], 10) is None
    assert build_tempo_map([0.0, 20.0], 10) is None  # second beat beyond duration
    assert build_tempo_map([0.0, 0.1], 10) is None  # 600 bpm > 400
    assert build_tempo_map([i * 0.5 for i in range(20_001)], 10_000) is None


@pytest.mark.parametrize(
    "tonic,mode,cents,text",
    [
        ("F#", "major", -8, "F# major -8c"),
        ("A", "minor", 0, "A minor +0c"),
        ("C", "major", 12.4, "C major +12c"),
        ("B", "minor", 50, "B minor +50c"),
        ("D", "major", -50, "D major -50c"),
        ("G", "major", 75, "G major -25c"),
    ],
)
def test_format_key(tonic, mode, cents, text):
    assert format_key(tonic, mode, cents) == text
    assert is_valid_key_text(text)


def test_format_key_rejects_bad_input():
    with pytest.raises(ValueError):
        format_key("H", "major", 0)
    with pytest.raises(ValueError):
        format_key("C", "dorian", 0)
    with pytest.raises(ValueError):
        format_key("C", "major", float("nan"))


def test_key_pattern():
    assert not is_valid_key_text("H major +0c")
    assert not is_valid_key_text("Cb major +0c")
    assert not is_valid_key_text("C major 5c")
    assert not is_valid_key_text("C major +123c")


def test_fold_cents_range():
    assert all(-50 <= fold_cents(c) <= 50 for c in range(-400, 400, 7))


def test_downbeat_phase_picks_strongest():
    strength = [1, 1, 5, 1] * 4
    assert downbeat_phase(strength, 4) == 2


def test_choose_loops_on_beats_whole_bars_and_order():
    beats = [i * 0.5 for i in range(40)]
    strength = [5.0 if i % 4 == 1 else 1.0 for i in range(40)]
    loops = choose_loops(beats, 4, strength)
    assert 1 <= len(loops) <= 3
    for lp in loops:
        assert lp.startIndex % 4 == 1
        assert beats[lp.startIndex] == lp.startSec
        assert beats[lp.startIndex + lp.nBeats] == lp.endSec
        assert lp.nBeats % 4 == 0 and 4 <= lp.nBeats <= 32
        assert lp.startIndex + lp.nBeats <= len(beats) - 1
    assert loops[0].nBeats == 16  # k = 4 preferred


def test_choose_loops_prefers_louder_span_within_same_k():
    beats = [float(i) for i in range(13)]  # k=4 (16 beats) does not fit; k=2 (8 beats) does
    rms = [1.0] * 13
    for i in range(4, 12):
        rms[i] = 9.0
    loops = choose_loops(beats, 4, [1.0] * 13, rms=rms)
    assert loops[0].nBeats == 8 and loops[0].startIndex == 4


def test_choose_loops_empty_cases():
    assert choose_loops([0.0], 4, [1.0]) == []
    assert choose_loops([0.0, 1.0, 2.0], 4, [1.0] * 3) == []  # no 4-beat span fits
    assert choose_loops([0.0, 1.0, 2.0], 0, [1.0] * 3) == []
    assert choose_loops([0.0, 1.0, 2.0], 1, [1.0]) == []  # strength too short


def test_one_beat_per_bar_uses_single_beats():
    beats = [0.0, 1.0, 2.5]
    loops = choose_loops(beats, 1, [1.0, 1.0, 1.0])
    assert loops and all(lp.nBeats <= 2 for lp in loops)
