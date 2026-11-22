"""Quality_Scorer decision logic (pure).

Requirement 9 and the design's Quality_Scorer section. This module holds only
the threshold decision and the helper that applies it to a stem record. The
real listeners (torch, demucs, audio-separator) arrive in task 5 and are never
imported here.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Mapping, Optional, Tuple

UNSCORED_KINDS = frozenset({"clean", "dust"})
INSTRUMENT_KEY = "instrument"

LEAK_BELOW = "leak-below-threshold"
KEPT_BELOW = "kept-below-threshold"
NO_THRESHOLD = "no-threshold"
SCORE_UNAVAILABLE = "score-unavailable"


@dataclass(frozen=True)
class Scores:
    """Median Leak_Score (dB) and Kept_Score (0..1) of a Stem.

    A value of None (or NaN) means the score is unavailable, for example
    because a listener failed.
    """

    leak_db: Optional[float] = None
    kept: Optional[float] = None
    listener_leak: Tuple[float, ...] = ()
    listener_kept: Tuple[float, ...] = ()


@dataclass(frozen=True)
class Thresholds:
    """Minimum scores per kind, from Settings.

    Keys are `voice`, `band` and `instrument` (used for every Instrument_Stem
    kind). A kind named explicitly in a mapping takes precedence. A kind with
    no entry in either mapping has no Threshold.
    """

    leak_db: Mapping[str, float] = field(default_factory=dict)
    kept: Mapping[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class Decision:
    scored: bool
    publish: bool
    reasons: Tuple[str, ...] = ()
    leak_db: Optional[float] = None
    kept: Optional[float] = None
    leak_threshold: Optional[float] = None
    kept_threshold: Optional[float] = None


def _lookup(table: Mapping[str, float], kind: str) -> Optional[float]:
    if kind in table:
        return table[kind]
    if kind not in ("voice", "band"):
        return table.get(INSTRUMENT_KEY)
    return None


def _missing(value: Optional[float]) -> bool:
    return value is None or (isinstance(value, float) and math.isnan(value))


def decide_quality(kind: str, scores: Optional[Scores], thresholds: Thresholds) -> Decision:
    """Decide whether a Stem publishes. A score equal to its Threshold passes."""
    if kind in UNSCORED_KINDS:
        return Decision(scored=False, publish=True)

    leak_t = _lookup(thresholds.leak_db, kind)
    kept_t = _lookup(thresholds.kept, kind)
    leak = scores.leak_db if scores is not None else None
    kept = scores.kept if scores is not None else None

    if leak_t is None and kept_t is None:
        return Decision(True, False, (NO_THRESHOLD,), leak, kept, None, None)

    # A score with no Threshold for this kind is not checked.
    if (leak_t is not None and _missing(leak)) or (kept_t is not None and _missing(kept)):
        return Decision(True, False, (SCORE_UNAVAILABLE,), leak, kept, leak_t, kept_t)

    reasons = []
    if leak_t is not None and leak < leak_t:  # type: ignore[operator]
        reasons.append(LEAK_BELOW)
    if kept_t is not None and kept < kept_t:  # type: ignore[operator]
        reasons.append(KEPT_BELOW)
    return Decision(True, not reasons, tuple(reasons), leak, kept, leak_t, kept_t)


def apply_decision(stem: Mapping[str, Any], decision: Decision) -> dict:
    """Return a copy of a Stem record with the decision applied.

    A publishing decision sets `status` to `published`. Otherwise `status` is
    `withheld`, `reasons` lists the reasons and `review_copy` is True so the
    caller copies the files to the Review_Folder. A withheld Stem is never
    `published`. The `quality` object carries `scored` and, when scored, both
    scores and the Thresholds used.
    """
    out = dict(stem)
    quality: dict = {"scored": decision.scored}
    if decision.scored:
        quality.update(
            leakDb=decision.leak_db,
            keptScore=decision.kept,
            leakThreshold=decision.leak_threshold,
            keptThreshold=decision.kept_threshold,
        )
    out["quality"] = quality
    if decision.publish:
        out["status"] = "published"
        out["reasons"] = []
        out["review_copy"] = False
    else:
        out["status"] = "withheld"
        out["reasons"] = list(decision.reasons)
        out["review_copy"] = True
    return out
