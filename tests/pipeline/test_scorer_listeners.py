"""Scorer with fake listeners (task 5.7). No model is loaded.

Validates: Requirements 9.1, 9.2, 9.12
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from pipeline import scorer as sc
from pipeline.scorer import Scorer, Scores, Thresholds, decide_quality

RATE = sc.SCORE_RATE
HOP = RATE // 2


def tone(freq, seconds, amp):
    t = np.arange(int(RATE * seconds)) / RATE
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class Fake:
    """Splits by a rule: vocals = a * audio, no_vocals = b * audio."""

    def __init__(self, a, b, name="fake"):
        self.name, self.a, self.b = name, a, b

    def split(self, audio):
        return audio * self.a, audio * self.b


class Boom:
    name = "boom"

    def split(self, audio):
        raise RuntimeError("listener failed")


def three(a, b):
    return [Fake(a, b), Fake(a, b), Fake(a, b)]


def test_leak_is_minus_db_of_unwanted_over_stem_for_band():
    audio = tone(220, 3, 0.5)
    # vocals = 0.1 * stem -> unwanted is 20 dB below the stem
    s = Scorer(three(0.1, 0.9)).score("band", gained=audio, stem=audio)
    assert s.leak_db == pytest.approx(20.0, abs=1e-3)
    assert s.kept is None


def test_voice_leak_uses_no_vocals_and_kept_is_ratio_clamped():
    audio = tone(220, 3, 0.5)
    s = Scorer(three(0.9, 0.01)).score("voice", gained=audio, stem=audio)
    assert s.leak_db == pytest.approx(40.0, abs=1e-3)
    assert s.kept == pytest.approx(1.0)  # same stem and gained -> ratio 1
    half = Scorer(three(0.9, 0.01)).score("voice", gained=audio, stem=audio * 0.5)
    assert half.kept == pytest.approx(0.5, abs=1e-3)
    big = Scorer(three(0.9, 0.01)).score("voice", gained=audio * 0.5, stem=audio)
    assert big.kept == 1.0  # clamped


def test_median_of_three_not_worst_or_best():
    audio = tone(220, 3, 0.5)
    ls = [Fake(0.01, 1), Fake(0.1, 1), Fake(0.5, 1)]  # leak 40, 20, ~6 dB
    s = Scorer(ls).score("band", gained=audio, stem=audio)
    assert s.leak_db == pytest.approx(20.0, abs=1e-3)
    assert s.listener_leak[0] > s.listener_leak[1] > s.listener_leak[2]
    assert len(s.listener_leak) == 3 and s.listener_kept == ()


def test_failing_listener_gives_no_median_and_score_unavailable():
    audio = tone(220, 3, 0.5)
    s = Scorer([Fake(0.1, 1), Boom(), Fake(0.1, 1)]).score("band", gained=audio, stem=audio)
    assert s == Scores(None, None)
    d = decide_quality("band", s, Thresholds(leak_db={"band": 30.0}))
    assert d.reasons == (sc.SCORE_UNAVAILABLE,) and not d.publish


def test_unscored_kinds_call_no_listener():
    assert Scorer([Boom(), Boom(), Boom()]).score("clean", gained=None, stem=np.zeros(10, np.float32)) == Scores()


def test_sung_frames_need_two_of_three_listeners():
    # 6 s record: a loud tone in seconds 0-2 only; silence elsewhere
    n = 6 * RATE
    loud = np.zeros(n, np.float32)
    loud[: 2 * RATE] = tone(300, 2, 0.5)
    other = np.zeros(n, np.float32)
    other[4 * RATE:5 * RATE] = tone(300, 1, 0.5)  # a different place
    flags = sc.sung_frames([loud, loud, other], HOP)
    assert flags[:4].all() and not flags[4:8].any()
    only_one = sc.sung_frames([loud, other, np.roll(other, RATE)], HOP)
    assert not only_one[:4].any()  # a frame only one listener hears is not sung


def test_frames_within_25_db_of_the_90th_percentile_are_loud():
    n = 4 * RATE
    x = np.zeros(n, np.float32)
    x[:2 * HOP] = 0.5  # 0 dB reference
    x[2 * HOP:4 * HOP] = 0.5 * 10 ** (-20 / 20)  # -20 dB: loud
    x[4 * HOP:6 * HOP] = 0.5 * 10 ** (-40 / 20)  # -40 dB: not loud
    x[6 * HOP:] = 0.5 * 10 ** (-10 / 20)
    flags = list(sc.loud_frames(x, HOP))
    # each 0.5 s frame of the 4 s clip: 8 frames; frames 0,1 at 0 dB, 2,3 at -20, 4,5 at -40, 6,7 at -10
    assert flags == [True, True, True, True, False, False, True, True]


def test_leak_measured_only_over_sung_frames():
    n = 6 * RATE
    gained = np.zeros(n, np.float32)
    gained[: 3 * RATE] = tone(300, 3, 0.5)
    stem = gained.copy()
    stem[3 * RATE:] = tone(500, 3, 0.4)  # noise outside the sung part must be ignored

    class Gate:
        name = "g"

        def split(self, audio):
            v = audio.copy()
            nv = np.zeros_like(audio)
            nv[: 3 * RATE] = audio[: 3 * RATE] * 0.1  # leak only in the sung part
            nv[3 * RATE:] = audio[3 * RATE:]  # huge leak elsewhere
            return v, nv

    s = Scorer([Gate(), Gate(), Gate()]).score("voice", gained=gained, stem=stem)
    assert s.leak_db == pytest.approx(20.0, abs=1e-2)


def test_instrumental_falls_back_to_stems_own_loud_frames():
    n = 4 * RATE
    stem = np.zeros(n, np.float32)
    stem[: 2 * RATE] = tone(220, 2, 0.5)
    gained = stem.copy()
    silent = Fake(0.0, 1.0)  # listeners hear no voice anywhere -> no sung frames
    s = Scorer([silent, silent, silent]).score("band", gained=gained, stem=stem)
    # unwanted (vocals) is zero over the stem's loud frames -> very large leak
    assert s.leak_db is not None and s.leak_db > 100


def test_deterministic_and_cache_does_not_change_result():
    audio = tone(220, 3, 0.5) + tone(1500, 3, 0.1)
    scorer = Scorer([Fake(0.1, 0.9), Fake(0.2, 0.8), Fake(0.05, 0.95)])
    a = scorer.score("voice", gained=audio, stem=audio * 0.9)
    b = scorer.score("voice", gained=audio, stem=audio * 0.9)
    c = Scorer([Fake(0.1, 0.9), Fake(0.2, 0.8), Fake(0.05, 0.95)]).score("voice", gained=audio, stem=audio * 0.9)
    assert a == b == c
    assert all(math.isfinite(v) for v in a.listener_leak)


def test_correlation_helper():
    a = tone(220, 1, 0.5)
    assert sc.correlation(a, a) == pytest.approx(1.0)
    assert sc.correlation(a, tone(331, 1, 0.5)) < 0.1


def test_scorer_import_loads_no_torch():
    import subprocess
    import sys

    out = subprocess.run([sys.executable, "-c",
                          "import sys; import pipeline.scorer; print('torch' in sys.modules)"],
                         capture_output=True, text=True, cwd=str(__import__('pathlib').Path(__file__).parents[2]))
    assert out.stdout.strip() == "False", out.stderr
