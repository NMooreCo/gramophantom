"""The owner's ear review: the decisions file and the rule that turns decisions into a publish list.

`pipeline/review/decisions.json` is written by the review tool (`npm run review`) and read here. It
keeps the `gramophantom-decisions/1` format that `decisions.py` reads, with three extra keys on each
entry: `version` (which rendering the owner heard), `note` and `at` (UTC time of the decision).
There is one entry per (side, stem), so a new decision replaces the old one.

`select_for_publish` is pure. With `require_review` on, only stems the owner approved are published,
each in the version the owner chose. The scorer does not matter then: an approved stem the scorer
withheld is published (the owner's override). Rejected stems and stems with no decision never are.
With it off, the rule is the old one: published stems, in their default version.

Standard library only apart from `store.atomic_write`.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional, Union

from .decisions import APPROVE, DECISIONS_FORMAT, REJECT
from .store import atomic_write

VERSION_RAW = "raw"
VERSION_RESTORED = "restored"
VERSIONS = (VERSION_RAW, VERSION_RESTORED)
DEFAULT_VERSION = VERSION_RAW

DECISIONS_FILE_INVALID = "decisions-file-invalid"
VERSION_MISSING = "approved-version-missing"
NO_FILES = "approved-stem-has-no-files"

PathLike = Union[str, Path]


class DecisionsFileInvalid(Exception):
    code = DECISIONS_FILE_INVALID


@dataclass(frozen=True)
class ReviewDecision:
    side: str
    stem: str
    decision: str  # "approve" or "reject"
    version: str = DEFAULT_VERSION
    note: str = ""
    at: str = ""

    def as_json(self) -> dict[str, Any]:
        return {
            "side": self.side,
            "stem": self.stem,
            "decision": self.decision,
            "version": self.version,
            "note": self.note,
            "at": self.at,
        }


Key = tuple[str, str]


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---- the file ----


def read_decisions(path: PathLike) -> dict[Key, ReviewDecision]:
    """Decisions by (side, stem). A missing file is no decisions; a broken one raises.

    Strict, so a damaged file never reads as "nothing approved" by accident, and never as
    "everything approved" either.
    """
    try:
        raw = Path(path).read_bytes()
    except FileNotFoundError:
        return {}
    except OSError as exc:
        raise DecisionsFileInvalid(str(exc)) from exc
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise DecisionsFileInvalid("not JSON") from exc
    if not isinstance(doc, dict) or doc.get("format") != DECISIONS_FORMAT or not isinstance(doc.get("decisions"), list):
        raise DecisionsFileInvalid("wrong format")
    out: dict[Key, ReviewDecision] = {}
    for item in doc["decisions"]:
        if not isinstance(item, dict):
            raise DecisionsFileInvalid("entry is not an object")
        side, stem, verdict = item.get("side"), item.get("stem"), item.get("decision")
        version = item.get("version", DEFAULT_VERSION)
        note = item.get("note", "")
        at = item.get("at", "")
        if not isinstance(side, str) or not isinstance(stem, str) or verdict not in (APPROVE, REJECT):
            raise DecisionsFileInvalid("bad entry")
        if version not in VERSIONS or not isinstance(note, str) or not isinstance(at, str):
            raise DecisionsFileInvalid("bad entry")
        key = (side, stem)
        if key in out and out[key].decision != verdict:
            raise DecisionsFileInvalid("conflicting entries")
        out[key] = ReviewDecision(side, stem, verdict, version, note, at)
    return out


def write_decisions(path: PathLike, decisions: Iterable[ReviewDecision]) -> None:
    """Write the whole file atomically (temp name, fsync, os.replace), sorted by side and stem."""
    rows = sorted({(d.side, d.stem): d for d in decisions}.values(), key=lambda d: (d.side, d.stem))
    doc = {"format": DECISIONS_FORMAT, "decisions": [d.as_json() for d in rows]}
    atomic_write(path, (json.dumps(doc, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))


def record_decision(path: PathLike, new: ReviewDecision) -> None:
    """Add or replace one decision. The time is filled in when `new.at` is empty."""
    current = read_decisions(path)
    stamped = new if new.at else ReviewDecision(new.side, new.stem, new.decision, new.version, new.note, utc_now())
    current[(new.side, new.stem)] = stamped
    write_decisions(path, current.values())


def clear_decision(path: PathLike, side: str, stem: str) -> None:
    current = read_decisions(path)
    current.pop((side, stem), None)
    write_decisions(path, current.values())


# ---- the rule ----


@dataclass(frozen=True)
class StemCandidate:
    """One stem as the publisher sees it.

    `status` is the scorer's verdict (`published`, `withheld`, `rejected`, `failed`).
    `versions` are the renderings that exist on disk with both WAV and MP3.
    """

    side: str
    kind: str
    status: str
    versions: frozenset[str] = field(default_factory=lambda: frozenset({DEFAULT_VERSION}))


@dataclass(frozen=True)
class Selection:
    side: str
    kind: str
    version: str
    override: bool  # published although the scorer did not publish it


@dataclass(frozen=True)
class Problem:
    side: str
    kind: str
    reason: str


def select_for_publish(
    stems: Iterable[StemCandidate],
    decisions: Mapping[Key, ReviewDecision],
    require_review: bool,
) -> tuple[list[Selection], list[Problem]]:
    """The stems to publish and the approved stems that could not be (with the reason).

    require_review off:  every `published` stem, in the default version.
    require_review on:   every stem with an `approve` decision, in the version chosen. An approved
                         stem whose chosen version has no files is not published and is listed as a
                         problem; it is never swapped for another version. Rejected and undecided
                         stems are never selected, whatever the scorer said.
    """
    chosen: list[Selection] = []
    problems: list[Problem] = []
    for s in sorted(stems, key=lambda c: (c.side, c.kind)):
        if not require_review:
            if s.status == "published" and DEFAULT_VERSION in s.versions:
                chosen.append(Selection(s.side, s.kind, DEFAULT_VERSION, False))
            continue
        d: Optional[ReviewDecision] = decisions.get((s.side, s.kind))
        if d is None or d.decision != APPROVE:
            continue
        if not s.versions:
            problems.append(Problem(s.side, s.kind, NO_FILES))
        elif d.version not in s.versions:
            problems.append(Problem(s.side, s.kind, VERSION_MISSING))
        else:
            chosen.append(Selection(s.side, s.kind, d.version, s.status != "published"))
    return chosen, problems
