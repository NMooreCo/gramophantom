"""Decisions_File reader and applier (Requirement 12, design section 3).

`pipeline/review/decisions.json` is written by a person; this module only
reads it. Flow of a Night_Run:

    decisions = read(path)
    outcome = apply(decisions, states, root)   # updates and saves Side_State
    ... build and write the manifest from the states ...
    finalize(outcome, root)                    # only now delete review files

File location rule for approved Stems: an approved Stem becomes `published`,
so `manifest_out` points it at `pipeline/work/<side>/<kind>.<fmt>` (the work
files, which `copy_to_review` copied from and which are never touched here).
The Review_Folder holds only copies, so deleting them after the manifest is
written cannot break a manifest entry. Until `finalize` runs, the review copies
stay in place.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple, Union

from .store import SideState, review_dir, save_side_state

DECISIONS_FORMAT = "gramophantom-decisions/1"

INVALID = "decisions-file-invalid"
UNKNOWN_SIDE = "unknown-side"
UNKNOWN_STEM = "unknown-stem"
NOT_WITHHELD = "not-withheld"
CONFLICTING = "conflicting-decisions"

APPROVE = "approve"
REJECT = "reject"

PathLike = Union[str, Path]


@dataclass(frozen=True)
class Decision:
    side: str
    stem: str
    decision: str  # "approve" or "reject"


@dataclass(frozen=True)
class Decisions:
    """Result of `read`. `problem` is None, or `decisions-file-invalid`.

    When `problem` is set, `entries` is empty and nothing may be applied.
    """

    entries: Tuple[Decision, ...] = ()
    problem: Optional[str] = None


@dataclass(frozen=True)
class DecisionProblem:
    """Report_File `decisionProblems` entry; side and stem may be None."""

    side: Optional[str]
    stem: Optional[str]
    reason: str


@dataclass
class Outcome:
    """What `apply` did. `applied` and `problems` go to the Report_File."""

    applied: List[Decision] = field(default_factory=list)
    problems: List[DecisionProblem] = field(default_factory=list)
    # (side, kind) pairs whose Review_Folder files `finalize` deletes.
    pending_review_deletes: List[Tuple[str, str]] = field(default_factory=list)
    changed_sides: List[str] = field(default_factory=list)


# ---- read ----


def _invalid() -> Decisions:
    return Decisions(entries=(), problem=INVALID)


def read(path: PathLike) -> Decisions:
    """Read the Decisions_File. Never writes it.

    Missing file: no decisions, no problem. Unreadable, not JSON, wrong format,
    or any malformed entry: the whole file is refused with `decisions-file-invalid`.
    Two identical entries for one Stem count once. `note` is checked, never used.
    """
    try:
        raw = Path(path).read_bytes()
    except FileNotFoundError:
        return Decisions()
    except OSError:
        return _invalid()
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return _invalid()
    if not isinstance(doc, dict) or doc.get("format") != DECISIONS_FORMAT:
        return _invalid()
    items = doc.get("decisions")
    if not isinstance(items, list):
        return _invalid()
    entries: List[Decision] = []
    seen = set()
    for item in items:
        if not isinstance(item, dict):
            return _invalid()
        side, stem, verdict = item.get("side"), item.get("stem"), item.get("decision")
        if not isinstance(side, str) or not isinstance(stem, str):
            return _invalid()
        if verdict not in (APPROVE, REJECT):
            return _invalid()
        if "note" in item and not isinstance(item["note"], str):
            return _invalid()
        d = Decision(side, stem, verdict)
        if d not in seen:
            seen.add(d)
            entries.append(d)
    return Decisions(entries=tuple(entries))


# ---- apply ----


def apply(
    decisions: Decisions,
    states: Union[Mapping[str, SideState], Iterable[SideState]],
    root: PathLike,
) -> Outcome:
    """Apply decisions to the withheld Stems in `states` and save changed Side_State.

    approve -> status `published`; quality, model, version, settings, reasons
    and files are kept. reject -> status `rejected`; reasons, quality and files
    stay recorded so the Stem is not queued again. No decision, or an ignored
    one, leaves the Stem as it is. Ignored decisions are listed in
    `Outcome.problems` (`unknown-side`, `unknown-stem`, `not-withheld`), and
    disagreeing decisions for one Stem apply none (`conflicting-decisions`).
    A refused file (`decisions.problem`) applies nothing and yields one
    problem entry with null side and stem.

    Review_Folder files are NOT deleted here: `finalize` does that after the
    manifest is written. Applying the same file again changes nothing: the
    Stems are no longer withheld, so each decision is ignored as `not-withheld`
    (reported, but no state or file changes).
    """
    out = Outcome()
    if decisions.problem:
        out.problems.append(DecisionProblem(None, None, decisions.problem))
        return out

    by_side: Dict[str, SideState] = (
        dict(states) if isinstance(states, Mapping) else {s.side: s for s in states}
    )

    groups: Dict[Tuple[str, str], List[str]] = {}
    for d in decisions.entries:
        verdicts = groups.setdefault((d.side, d.stem), [])
        if d.decision not in verdicts:
            verdicts.append(d.decision)

    changed = set()
    for (side, stem), verdicts in sorted(groups.items()):
        state = by_side.get(side)
        if state is None:
            out.problems.append(DecisionProblem(side, stem, UNKNOWN_SIDE))
            continue
        st = state.stems.get(stem)
        if st is None:
            out.problems.append(DecisionProblem(side, stem, UNKNOWN_STEM))
            continue
        if len(verdicts) > 1:
            out.problems.append(DecisionProblem(side, stem, CONFLICTING))
            continue
        if st.status != "withheld":
            out.problems.append(DecisionProblem(side, stem, NOT_WITHHELD))
            continue
        verdict = verdicts[0]
        st.status = "published" if verdict == APPROVE else "rejected"
        out.applied.append(Decision(side, stem, verdict))
        out.pending_review_deletes.append((side, stem))
        changed.add(side)

    for side in sorted(changed):
        save_side_state(root, by_side[side])
    out.changed_sides = sorted(changed)
    return out


# ---- finalize ----


def finalize(outcome: Outcome, root: PathLike) -> List[Path]:
    """Delete the Review_Folder files of every Stem decided in `apply`.

    Call only after the manifest has been written (Requirement 12, criterion 2).
    Removes `<kind>.wav`, `<kind>.mp3` and `<kind>.review.json` under
    `review/<side>/`, then the side folder if it is empty. Missing files are
    skipped, so calling it twice is safe. Returns the files removed.
    """
    removed: List[Path] = []
    for side, kind in outcome.pending_review_deletes:
        folder = review_dir(root, side)
        for name in (f"{kind}.wav", f"{kind}.mp3", f"{kind}.review.json"):
            p = folder / name
            try:
                p.unlink()
                removed.append(p)
            except FileNotFoundError:
                pass
            except OSError:
                pass
        try:
            folder.rmdir()  # only succeeds when empty
        except OSError:
            pass
    return removed
