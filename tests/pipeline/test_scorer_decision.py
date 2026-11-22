"""Unit tests for pipeline.scorer.decide_quality (Requirement 9)."""

import sys

import pytest

from pipeline.scorer import (
    Decision,
    Scores,
    Thresholds,
    apply_decision,
    decide_quality,
)

T = Thresholds(
    leak_db={"voice": 40.0, "band": 30.0, "instrument": 30.0},
    kept={"voice": 0.90},
)
EPS = 1e-6


def test_no_listener_import():
    import subprocess

    code = (
        "import sys, pipeline.scorer; "
        "bad = [m for m in ('torch','librosa','transformers','audio_separator','demucs') if m in sys.modules]; "
        "sys.exit(1 if bad else 0)"
    )
    assert subprocess.run([sys.executable, "-c", code]).returncode == 0


@pytest.mark.parametrize("kind,thr", [("voice", 40.0), ("band", 30.0), ("tenor-saxophone", 30.0)])
def test_leak_threshold_at_below_above(kind, thr):
    kept = 0.95
    assert decide_quality(kind, Scores(thr, kept), T).publish
    assert decide_quality(kind, Scores(thr + EPS, kept), T).publish
    d = decide_quality(kind, Scores(thr - EPS, kept), T)
    assert not d.publish and d.reasons == ("leak-below-threshold",)


def test_kept_threshold_at_below_above():
    assert decide_quality("voice", Scores(50, 0.90), T).publish
    assert decide_quality("voice", Scores(50, 0.90 + EPS), T).publish
    d = decide_quality("voice", Scores(50, 0.90 - EPS), T)
    assert not d.publish and d.reasons == ("kept-below-threshold",)


def test_kept_not_checked_without_threshold():
    d = decide_quality("band", Scores(35, None), T)
    assert d.publish and d.scored
    assert decide_quality("band", Scores(35, 0.0), T).publish


def test_reason_order_both_fail():
    d = decide_quality("voice", Scores(10, 0.1), T)
    assert d.reasons == ("leak-below-threshold", "kept-below-threshold")
    assert not d.publish


def test_no_threshold():
    d = decide_quality("band", Scores(99, 1.0), Thresholds())
    assert not d.publish and d.reasons == ("no-threshold",) and d.scored


def test_score_unavailable():
    for s in (None, Scores(None, 0.95), Scores(float("nan"), 0.95), Scores(50, None)):
        d = decide_quality("voice", s, T)
        assert not d.publish and d.reasons == ("score-unavailable",)


@pytest.mark.parametrize("kind", ["clean", "dust"])
def test_clean_dust_unscored(kind):
    for s in (None, Scores(0, 0)):
        d = decide_quality(kind, s, Thresholds())
        assert d == Decision(scored=False, publish=True)
        rec = apply_decision({"kind": kind}, d)
        assert rec["status"] == "published"
        assert rec["quality"] == {"scored": False}
        assert rec["review_copy"] is False


def test_apply_withheld_never_published():
    d = decide_quality("voice", Scores(10, 0.1), T)
    rec = apply_decision({"kind": "voice", "status": "published"}, d)
    assert rec["status"] == "withheld"
    assert rec["reasons"] == ["leak-below-threshold", "kept-below-threshold"]
    assert rec["review_copy"] is True
    assert rec["quality"]["scored"] is True and rec["quality"]["leakThreshold"] == 40.0


def test_apply_published_scored():
    d = decide_quality("voice", Scores(40, 0.9), T)
    rec = apply_decision({"kind": "voice"}, d)
    assert rec["status"] == "published" and rec["quality"]["keptScore"] == 0.9


def test_non_vocal_band_is_unscored_and_publishes():
    for s in (None, Scores(0, 0)):
        d = decide_quality("band", s, T, vocal=False)
        assert d == Decision(scored=False, publish=True)
    rec = apply_decision({"kind": "band"}, decide_quality("band", None, T, vocal=False))
    assert rec["status"] == "published" and rec["quality"] == {"scored": False} and rec["reasons"] == []


def test_non_vocal_flag_changes_only_the_band():
    assert not decide_quality("band", Scores(10, None), T).publish  # vocal default: still scored
    assert not decide_quality("band", Scores(10, None), T, vocal=True).publish
    for kind in ("voice", "tenor-saxophone"):
        assert decide_quality(kind, Scores(10, 0.1), T, vocal=False) == decide_quality(kind, Scores(10, 0.1), T)
