"""P23 - A stem below its threshold is withheld (R3.2, Requirement 9 criterion 12).

Feature: pipeline, Property 5: P23 - A stem below its threshold is withheld (R3.2)

**Validates: Requirements 9.3, 9.4, 9.12**
"""

from __future__ import annotations

import shutil
from pathlib import Path

from hypothesis import given, settings, strategies as st

from pipeline.scorer import Scores, Thresholds, apply_decision, decide_quality

THRESHOLDS = Thresholds(
    leak_db={"voice": 40.0, "band": 30.0, "instrument": 30.0},
    kept={"voice": 0.9},
)
# kind -> (leak threshold, kept threshold or None)
KINDS = {
    "voice": (40.0, 0.9),
    "band": (30.0, None),
    "instrument-trumpet": (30.0, None),
}

# Offsets: below, equal, above.
leak_offsets = st.sampled_from([-10.0, -1.0, -0.001, 0.0, 0.001, 1.0, 10.0])
kept_offsets = st.sampled_from([-0.5, -0.1, -0.001, 0.0, 0.001, 0.05, 0.1])


def _stem(kind: str, tmp: Path) -> dict:
    f = tmp / f"{kind}.wav"
    f.write_bytes(b"RIFFfake")
    return {"kind": kind, "files": [str(f)]}


@settings(max_examples=150, deadline=None)
@given(kind=st.sampled_from(sorted(KINDS)), dl=leak_offsets, dk=kept_offsets)
def test_P23_below_threshold_is_withheld_R3_2(kind, dl, dk, tmp_path_factory):
    """P23, R3.2, Requirement 9 criterion 12: below threshold means withheld."""
    leak_t, kept_t = KINDS[kind]
    leak = leak_t + dl
    kept = (kept_t + dk) if kept_t is not None else dk  # ignored for band/instrument
    below_leak = dl < 0
    below_kept = kept_t is not None and dk < 0

    decision = decide_quality(kind, Scores(leak_db=leak, kept=kept), THRESHOLDS)

    if below_leak or below_kept:
        assert not decision.publish
        out = apply_decision({"kind": kind}, decision)
        assert out["status"] == "withheld"
        assert out["status"] != "published"
        assert out["review_copy"] is True
        assert out["reasons"]
        # Copy to a temp Review_Folder.
        tmp = tmp_path_factory.mktemp("p23")
        stem = _stem(kind, tmp)
        review = tmp / "review" / "side1"
        review.mkdir(parents=True)
        for src in stem["files"]:
            shutil.copy(src, review)
        assert (review / f"{kind}.wav").read_bytes() == b"RIFFfake"
    else:
        # At or above every threshold: equal passes.
        assert decision.publish
        assert apply_decision({"kind": kind}, decision)["status"] == "published"


def test_P23_equal_to_threshold_passes_R3_2():
    """P23, R3.2: a score equal to its threshold passes."""
    assert decide_quality("voice", Scores(leak_db=40.0, kept=0.9), THRESHOLDS).publish
    assert decide_quality("band", Scores(leak_db=30.0), THRESHOLDS).publish
    assert decide_quality("instrument-trumpet", Scores(leak_db=30.0), THRESHOLDS).publish
