"""Report_File writer (`gramophantom-report/1`, Requirement 14).

`pipeline/runs/<UTC date>/report.json`, then `report_002.json`, ... The report
holds no screened term, no transcript text, no Settings value and no absolute
path. Every list is always present, empty when there is nothing to report.
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from .store import atomic_write

REPORT_FORMAT = "gramophantom-report/1"
DETAIL_MAX = 200

STOPPED_ERRORS = (
    "settings-invalid",
    "gpu-unavailable",
    "queue-failed",
    "queue-missing",
    "queue-invalid-json",
    "queue-unknown-format",
    "queue-invalid",
    "catalog-file-invalid",
    "internal-error",
)
WORK_KINDS = ("separate", "screen")
NOTES = ("no-tempo-map", "no-loop-points", "no-key", "publish-skipped-no-files", "band-is-clean-record")
DECISION_PROBLEMS = (
    "unknown-side",
    "unknown-stem",
    "not-withheld",
    "conflicting-decisions",
    "decisions-file-invalid",
)
EXIT_CODES = (0, 1, 3)

_REPORT_RE = re.compile(r"^report(?:_(\d{3,}))?\.json$")
_MANIFEST_RE = re.compile(r"^manifest(?:_(\d{3,}))?\.json$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Windows drive paths, UNC paths, and rooted POSIX paths with at least one folder.
_PATH_RE = re.compile(r"(?:[A-Za-z]:[\\/]|\\\\|(?<![\w.])/(?=[\w.-]+/))[^\s'\"]*")

PathLike = Union[str, Path]


class ReportInvalid(ValueError):
    """A report document is malformed or breaks a rule (e.g. end before start)."""


def utc_iso(when: Optional[datetime] = None) -> str:
    """UTC ISO 8601 with a `Z` suffix and whole seconds."""
    t = when or datetime.now(timezone.utc)
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc(text: str) -> datetime:
    if not isinstance(text, str):
        raise ReportInvalid(f"timestamp must be a string, got {type(text).__name__}")
    try:
        t = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ReportInvalid(f"not an ISO 8601 timestamp: {text!r}") from exc
    if t.tzinfo is None:
        raise ReportInvalid(f"timestamp has no UTC offset: {text!r}")
    return t.astimezone(timezone.utc)


def clean_detail(text: Any) -> str:
    """Remove absolute paths and cut to DETAIL_MAX characters."""
    s = _PATH_RE.sub("<path>", str(text))
    s = " ".join(s.split())
    return s[:DETAIL_MAX]


@dataclass
class Publish:
    ran: bool = False
    skipped: bool = False
    exit_code: Optional[int] = None
    accepted: int = 0
    refused: List[Dict[str, Any]] = field(default_factory=list)  # {side, kind, reason}
    manifest_refused: Optional[str] = None
    manifest: Optional[str] = None  # repo-relative path


@dataclass
class Report:
    started_at: str
    ended_at: str
    sequence: int = 1
    remote: bool = False
    exit_code: int = 0
    replaced_stale_pid: Optional[int] = None
    stale_lock_replaced: bool = False
    stopped: Optional[Dict[str, str]] = None  # {error, detail}
    processed: List[Dict[str, str]] = field(default_factory=list)  # {side, work}
    withheld: List[Dict[str, str]] = field(default_factory=list)  # {side, stem, reason}
    failed: List[Dict[str, Any]] = field(default_factory=list)  # {side, error, detail?}
    notes: List[Dict[str, Any]] = field(default_factory=list)  # {side|None, note}
    decision_problems: List[Dict[str, Any]] = field(default_factory=list)  # {side, stem, reason}
    decisions_applied: List[Dict[str, Any]] = field(default_factory=list)  # {side, stem, decision}
    publish: Publish = field(default_factory=Publish)

    def validate(self) -> None:
        """Raise ReportInvalid when a rule of the design is broken."""
        if parse_utc(self.ended_at) < parse_utc(self.started_at):
            raise ReportInvalid("endedAt is before startedAt")
        if not isinstance(self.sequence, int) or isinstance(self.sequence, bool) or self.sequence < 1:
            raise ReportInvalid("sequence must be an integer >= 1")
        if self.exit_code not in EXIT_CODES or isinstance(self.exit_code, bool):
            raise ReportInvalid(f"exitCode must be one of {EXIT_CODES}")
        if self.stopped is not None and self.stopped.get("error") not in STOPPED_ERRORS:
            raise ReportInvalid("stopped.error is not a known code")
        for p in self.processed:
            if p.get("work") not in WORK_KINDS:
                raise ReportInvalid("processed.work must be separate or screen")


def _stopped_out(s: Optional[Dict[str, str]]) -> Optional[Dict[str, str]]:
    if s is None:
        return None
    return {"error": s["error"], "detail": clean_detail(s.get("detail", ""))}


def _failed_out(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    for f in entries:
        row: Dict[str, Any] = {"side": f["side"], "error": f["error"]}
        if f.get("detail") is not None:
            row["detail"] = clean_detail(f["detail"])
        out.append(row)
    return out


def to_dict(report: Report) -> Dict[str, Any]:
    """The design's report document. Validates first; copies every list."""
    report.validate()
    p = report.publish
    return {
        "format": REPORT_FORMAT,
        "sequence": report.sequence,
        "startedAt": report.started_at,
        "endedAt": report.ended_at,
        "remote": bool(report.remote),
        "exitCode": report.exit_code,
        "replacedStalePid": report.replaced_stale_pid,
        "staleLockReplaced": bool(report.stale_lock_replaced),
        "stopped": _stopped_out(report.stopped),
        "processed": [{"side": x["side"], "work": x["work"]} for x in report.processed],
        "withheld": [
            {"side": x["side"], "stem": x["stem"], "reason": x["reason"]} for x in report.withheld
        ],
        "failed": _failed_out(report.failed),
        "notes": [{"side": x.get("side"), "note": x["note"]} for x in report.notes],
        "decisionProblems": [
            {"side": x.get("side"), "stem": x.get("stem"), "reason": x["reason"]}
            for x in report.decision_problems
        ],
        "decisionsApplied": [
            {"side": x["side"], "stem": x["stem"], "decision": x["decision"]}
            for x in report.decisions_applied
        ],
        "publish": {
            "ran": bool(p.ran),
            "skipped": bool(p.skipped),
            "exitCode": p.exit_code,
            "accepted": p.accepted,
            "refused": [
                {"side": x["side"], "kind": x["kind"], "reason": x["reason"]} for x in p.refused
            ],
            "manifestRefused": p.manifest_refused,
            "manifest": p.manifest,
        },
    }


def _need(obj: Dict[str, Any], key: str, where: str = "report") -> Any:
    if key not in obj:
        raise ReportInvalid(f"{where}: missing {key!r}")
    return obj[key]


def _list(obj: Dict[str, Any], key: str, where: str = "report") -> List[Any]:
    v = _need(obj, key, where)
    if not isinstance(v, list):
        raise ReportInvalid(f"{where}: {key!r} must be a list")
    return v


def from_dict(doc: Any) -> Report:
    """Build a Report from a document. Raises ReportInvalid; unknown keys are ignored."""
    if not isinstance(doc, dict):
        raise ReportInvalid("report must be an object")
    if doc.get("format") != REPORT_FORMAT:
        raise ReportInvalid(f"unknown report format: {doc.get('format')!r}")
    pub = _need(doc, "publish")
    if not isinstance(pub, dict):
        raise ReportInvalid("publish must be an object")
    stopped = _need(doc, "stopped")
    if stopped is not None and not (isinstance(stopped, dict) and "error" in stopped):
        raise ReportInvalid("stopped must be null or {error, detail}")
    try:
        report = Report(
            sequence=_need(doc, "sequence"),
            started_at=_need(doc, "startedAt"),
            ended_at=_need(doc, "endedAt"),
            remote=_need(doc, "remote"),
            exit_code=_need(doc, "exitCode"),
            replaced_stale_pid=_need(doc, "replacedStalePid"),
            stale_lock_replaced=_need(doc, "staleLockReplaced"),
            stopped=None if stopped is None else {"error": stopped["error"], "detail": stopped.get("detail", "")},
            processed=[dict(x) for x in _list(doc, "processed")],
            withheld=[dict(x) for x in _list(doc, "withheld")],
            failed=[dict(x) for x in _list(doc, "failed")],
            notes=[dict(x) for x in _list(doc, "notes")],
            decision_problems=[dict(x) for x in _list(doc, "decisionProblems")],
            decisions_applied=[dict(x) for x in _list(doc, "decisionsApplied")],
            publish=Publish(
                ran=_need(pub, "ran", "publish"),
                skipped=_need(pub, "skipped", "publish"),
                exit_code=_need(pub, "exitCode", "publish"),
                accepted=_need(pub, "accepted", "publish"),
                refused=[dict(x) for x in _list(pub, "refused", "publish")],
                manifest_refused=_need(pub, "manifestRefused", "publish"),
                manifest=_need(pub, "manifest", "publish"),
            ),
        )
    except (TypeError, AttributeError) as exc:
        raise ReportInvalid(f"malformed report: {exc}") from exc
    report.validate()
    return report


# --- naming -----------------------------------------------------------------


def name_for(sequence: int, stem: str = "report") -> str:
    """`report.json` for 1, else `report_002.json` (zero-padded to 3 digits)."""
    if sequence < 1:
        raise ValueError("sequence must be >= 1")
    return f"{stem}.json" if sequence == 1 else f"{stem}_{sequence:03d}.json"


def sequence_of(name: str) -> Optional[int]:
    """Sequence number of a report file name, or None if it is not one."""
    m = _REPORT_RE.match(name)
    if not m:
        return None
    return int(m.group(1)) if m.group(1) else 1


def next_sequence(folder: PathLike) -> int:
    """Smallest sequence whose report AND manifest names are both unused.

    The manifest of a run uses the same sequence number as its report.
    """
    f = Path(folder)
    used = set()
    if f.is_dir():
        for p in f.iterdir():
            for rx in (_REPORT_RE, _MANIFEST_RE):
                m = rx.match(p.name)
                if m:
                    used.add(int(m.group(1)) if m.group(1) else 1)
    n = 1
    while n in used:
        n += 1
    return n


def next_path(folder: PathLike) -> Path:
    """`<folder>/report.json`, then `report_002.json`, ... never an existing name."""
    return Path(folder) / name_for(next_sequence(folder))


def manifest_path_for(report_path: PathLike) -> Path:
    """The manifest name sharing the sequence number of `report_path`."""
    p = Path(report_path)
    seq = sequence_of(p.name)
    if seq is None:
        raise ValueError(f"not a report file name: {p.name}")
    return p.with_name(name_for(seq, "manifest"))


# --- writing and finding ----------------------------------------------------


def write(report: Report, folder: PathLike) -> Path:
    """Atomically write the report to `next_path(folder)`; returns the path.

    Sets `report.sequence` from the chosen name. Raises ReportInvalid for a
    broken report, store.FileWriteFailed when the disk write fails.
    """
    path = next_path(folder)
    report.sequence = sequence_of(path.name) or 1
    data = (json.dumps(to_dict(report), indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    atomic_write(path, data)
    return path


def write_at(report: Report, folder: PathLike, sequence: int) -> Path:
    """Atomically write the report under the given sequence number.

    `night.py` picks the sequence before it writes the manifest (which shares
    the number), so `next_path` could no longer be used afterwards.
    """
    path = Path(folder) / name_for(sequence)
    report.sequence = sequence
    data = (json.dumps(to_dict(report), indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    atomic_write(path, data)
    return path


def write_or_degrade(report: Report, folder: PathLike, exit_code: int) -> int:
    """Write the report; on any failure print to stderr and map exit 0 -> 1.

    Returns the exit code the process should use.
    """
    try:
        write(report, folder)
    except (OSError, ReportInvalid, Exception) as exc:  # noqa: BLE001 - report must never crash the run
        print(f"report not written: {clean_detail(exc)}", file=sys.stderr)
        return 1 if exit_code == 0 else exit_code
    return exit_code


def load(path: PathLike) -> Report:
    """Read and validate one report file. Raises ReportInvalid."""
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ReportInvalid(f"cannot read report: {exc}") from exc
    return from_dict(doc)


def find_latest(runs_folder: PathLike) -> Optional[Path]:
    """Latest report: last date folder holding a report, greatest sequence in it.

    Sequences are compared as numbers, so more than 999 runs a day still work.
    """
    root = Path(runs_folder)
    if not root.is_dir():
        return None
    dates = sorted((d for d in root.iterdir() if d.is_dir() and _DATE_RE.match(d.name)), key=lambda d: d.name)
    for d in reversed(dates):
        found = [(sequence_of(p.name), p) for p in d.iterdir() if p.is_file() and sequence_of(p.name)]
        if found:
            return max(found, key=lambda t: t[0])[1]
    return None
