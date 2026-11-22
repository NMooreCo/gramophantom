"""Real tempo / key analysis on synthetic signals (task 5.9; Requirement 11).

Synthetic click tracks and chords only; no record audio.
"""

import numpy as np
import pytest

pytest.importorskip("librosa")

from pipeline import tempo  # noqa: E402

SR = 22_050


def click_track(beat_times, duration, sr=SR):
    y = np.zeros(int(duration * sr), dtype=np.float32)
    t = np.arange(int(0.03 * sr)) / sr
    click = (np.sin(2 * np.pi * 1000 * t) * np.exp(-t * 150)).astype(np.float32)
    for b in beat_times:
        i = int(round(b * sr))
        if i < len(y):
            m = min(len(click), len(y) - i)
            y[i : i + m] += click[:m]
    return y


@pytest.mark.parametrize("bpm", [90, 120, 140])
def test_click_track_tempo(bpm):
    dur = 30.0
    beats = np.arange(0.5, dur - 0.5, 60.0 / bpm)
    res = tempo.analyse_tempo(click_track(beats, dur), SR, 4, dur)
    tm = tempo.build_tempo_map(res.beats, dur)
    assert tm is not None
    assert abs(tm.medianBpm - bpm) / bpm < 0.03
    assert len(res.strength) == len(res.beats) == len(res.rms)


def test_drifting_click_track_keeps_one_beat_per_click():
    dur = 40.0
    times, t, i = [], 0.5, 0
    while t < dur - 1:
        times.append(t)
        t += 60.0 / (100 + 12 * np.sin(i / 20.0))  # 88..112 bpm
        i += 1
    res = tempo.analyse(click_track(times, dur), SR, 4, dur)
    assert abs(len(res.beats) - len(times)) <= max(2, int(0.05 * len(times)))
    diffs = np.diff(res.beats)
    assert diffs.min() > 0.4 * np.median(diffs)


def chord_signal(tuning_cents, dur_each=3.0, sr=SR):
    # C major progression: C, F, G, C (triads), detuned from A440
    shift = 2 ** (tuning_cents / 1200.0)
    prog = [(0, 4, 7), (5, 9, 0), (7, 11, 2), (0, 4, 7)]
    out = []
    for chord in prog:
        t = np.arange(int(dur_each * sr)) / sr
        seg = np.zeros_like(t)
        for pc in chord:
            for octave in (3, 4):
                midi = 12 * (octave + 1) + pc
                f = 440.0 * 2 ** ((midi - 69) / 12.0) * shift
                seg += np.sin(2 * np.pi * f * t)
        out.append(seg * np.hanning(len(t)) ** 0.25)
    y = np.concatenate(out)
    return (0.3 * y / np.max(np.abs(y))).astype(np.float32)


def test_key_tonic_mode_and_tuning():
    key = tempo.estimate_key(chord_signal(0.0))
    assert key is not None and key.startswith("C major")
    key = tempo.estimate_key(chord_signal(30.0))
    assert key is not None and tempo.is_valid_key_text(key)
    assert key.startswith("C major")
    cents = int(key.split()[-1][:-1])
    assert abs(cents - 30) <= 8


def test_silence_gives_no_tempo_map_and_no_key():
    res = tempo.analyse_tempo(np.zeros(SR * 5, dtype=np.float32), SR, 4, 5.0)
    assert tempo.build_tempo_map(res.beats, 5.0) is None
    assert res.key is None


def test_empty_and_tiny_input_do_not_raise():
    assert tempo.analyse(np.zeros(0, dtype=np.float32), SR, 4, 0.0).beats == ()
    tempo.analyse(np.ones(100, dtype=np.float32), SR, 4, 0.01)


def test_deterministic():
    dur = 15.0
    y = click_track(np.arange(0.5, dur - 0.5, 0.5), dur)
    assert tempo.analyse(y, SR, 4, dur) == tempo.analyse(y, SR, 4, dur)


def test_clean_beats_fills_and_drops():
    beats = [i * 0.5 for i in range(10)]
    del beats[5]  # skipped beat
    filled = tempo.clean_beats(beats)
    assert len(filled) == 10
    doubled = [i * 0.5 for i in range(10)]
    doubled.insert(5, 2.5 + 0.1)
    assert len(tempo.clean_beats(doubled)) == 10
