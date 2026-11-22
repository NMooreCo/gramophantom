"""Side_State data classes (Requirement 15, design section 11).

This part of the module is data only: no disk I/O, no imports beyond the
standard library. Task 3.10 adds `atomic_write`, `SideState.load/save` and
`cleanup_temp` further down in this file, below the marker.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

SIDE_STATE_FORMAT = "gramophantom-side-state/1"

STEP_NAMES = (
    "decode",
    "voice",
    "band",
    "instruments",
    "mixes",
    "export",
    "score",
    "tempo",
)

STEM_STATUSES = ("published", "withheld", "rejected", "failed")


@dataclass
class StemFile:
    """One written file of a Stem, as recorded when it was written."""

    sha256: str
    bytes: int


@dataclass
class StepState:
    """A finished (or not) step; `outputs` maps relative path to SHA-256."""

    done: bool = False
    outputs: Dict[str, str] = field(default_factory=dict)


@dataclass
class StemState:
    """One Stem of a Side.

    `files` is keyed by format (`wav`, `mp3`). `quality` is the dict produced
    by `scorer.apply_decision` (scored, leakDb, keptScore, leakThreshold,
    keptThreshold) and may carry `listeners`; it may be empty for unscored
    kinds. `status` is one of STEM_STATUSES; a rejected Stem is remembered here
    so it is not queued for review again.
    """

    kind: str
    status: str = "published"
    reasons: List[str] = field(default_factory=list)
    quality: Dict[str, Any] = field(default_factory=dict)
    model: Optional[str] = None
    version: Optional[str] = None
    settings: Dict[str, Any] = field(default_factory=dict)
    files: Dict[str, StemFile] = field(default_factory=dict)
    confirmed: bool = False


@dataclass
class SideState:
    """Side_State of one Side (`pipeline/work/<side id>/state.json`)."""

    side: str
    original_sha256: str
    source_url: str
    steps: Dict[str, StepState] = field(default_factory=dict)
    stems: Dict[str, StemState] = field(default_factory=dict)
    shared_gain_db: Optional[float] = None
    duration_sec: Optional[float] = None
    tempo_map: Optional[Dict[str, Any]] = None
    musical_key: Optional[str] = None
    loop_points: Optional[List[Dict[str, float]]] = None
    notes: List[str] = field(default_factory=list)
    finished: bool = False
    confirmed: bool = False

    @property
    def rejected(self) -> List[str]:
        """Kinds of Stems a person rejected."""
        return sorted(k for k, s in self.stems.items() if s.status == "rejected")


# ---- disk I/O (task 3.10) ----
#
# Layout, all under a "pipeline root" (the `pipeline/` folder; tests pass a
# tmp_path):
#   <root>/work/<side id>/state.json, <kind>.wav/.mp3, _tmp/
#   <root>/review/<side id>/<kind>.wav, <kind>.mp3, <kind>.review.json
#   <root>/runs/<UTC date>/
#
# Step outputs in Side_State are paths relative to work_dir(root, side).

import datetime as _dt
import hashlib
import json
import os
import shutil
from pathlib import Path
from typing import Iterable, Mapping, Sequence, Union

PathLike = Union[str, "os.PathLike[str]"]

REVIEW_COPY_FAILED = "review-copy-failed"
FILE_WRITE_FAILED = "file-write-failed"
TMP_MARKER = ".tmp-"


class StoreError(Exception):
    """Base error of this module; `code` is the Report_File failure code."""

    code = "store-error"


class FileWriteFailed(StoreError):
    code = FILE_WRITE_FAILED


class ReviewCopyFailed(StoreError):
    code = REVIEW_COPY_FAILED


class SideStateInvalid(StoreError):
    """state.json is not valid JSON, has an unknown format or lacks a field.

    The caller discards the Side's work files (`discard_work`) and starts again.
    """

    code = "side-state-invalid"


# ---- atomic write ----


def atomic_write(path: PathLike, data: bytes) -> None:
    """Write `data` to `path` so that the final name never holds partial data.

    Writes `<final>.tmp-<pid>` in the same folder, flushes, fsyncs, then moves
    it over the final name with `os.replace`. On any failure the temporary file
    is removed, the final name is untouched and `FileWriteFailed` is raised.
    """
    final = Path(path)
    tmp = final.with_name(f"{final.name}{TMP_MARKER}{os.getpid()}")
    try:
        final.parent.mkdir(parents=True, exist_ok=True)
        with open(tmp, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, final)
    except BaseException as exc:
        try:
            tmp.unlink()
        except OSError:
            pass
        if isinstance(exc, OSError):
            raise FileWriteFailed(f"cannot write {final}: {exc}") from exc
        raise


def sha256_file(path: PathLike) -> str:
    """Hex SHA-256 of a file on disk."""
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


# ---- layout ----


def work_dir(root: PathLike, side: str) -> Path:
    return Path(root) / "work" / side


def review_dir(root: PathLike, side: str) -> Path:
    return Path(root) / "review" / side


def runs_dir(root: PathLike, date: Union[str, _dt.date]) -> Path:
    """`<root>/runs/<UTC date>`; `date` is a date or a `YYYY-MM-DD` string."""
    name = date.isoformat() if isinstance(date, _dt.date) else str(date)
    return Path(root) / "runs" / name


def state_path(root: PathLike, side: str) -> Path:
    return work_dir(root, side) / "state.json"


def tmp_dir(root: PathLike, side: str) -> Path:
    return work_dir(root, side) / "_tmp"


# ---- Side_State <-> JSON ----


def side_state_to_dict(state: SideState) -> Dict[str, Any]:
    """The design's `gramophantom-side-state/1` document (optional keys omitted when None)."""
    doc: Dict[str, Any] = {
        "format": SIDE_STATE_FORMAT,
        "side": state.side,
        "original": {"sha256": state.original_sha256, "sourceUrl": state.source_url},
    }
    if state.shared_gain_db is not None:
        doc["sharedGainDb"] = state.shared_gain_db
    if state.duration_sec is not None:
        doc["durationSec"] = state.duration_sec
    doc["steps"] = {
        name: {"done": st.done, "outputs": dict(st.outputs)}
        for name, st in state.steps.items()
    }
    doc["stems"] = {
        kind: {
            "status": s.status,
            "reasons": list(s.reasons),
            "quality": dict(s.quality),
            "model": s.model,
            "version": s.version,
            "settings": dict(s.settings),
            "files": {
                fmt: {"sha256": f.sha256, "bytes": f.bytes} for fmt, f in s.files.items()
            },
            "confirmed": s.confirmed,
        }
        for kind, s in state.stems.items()
    }
    if state.tempo_map is not None:
        doc["tempoMap"] = state.tempo_map
    if state.musical_key is not None:
        doc["musicalKey"] = state.musical_key
    if state.loop_points is not None:
        doc["loopPoints"] = state.loop_points
    doc["notes"] = list(state.notes)
    doc["finished"] = state.finished
    doc["confirmed"] = state.confirmed
    return doc


def _need(obj: Mapping[str, Any], key: str, typ: Any, where: str) -> Any:
    if key not in obj:
        raise SideStateInvalid(f"{where}: missing {key!r}")
    val = obj[key]
    if isinstance(val, bool) and typ is not bool:
        raise SideStateInvalid(f"{where}: {key!r} has the wrong type")
    if not isinstance(val, typ):
        raise SideStateInvalid(f"{where}: {key!r} has the wrong type")
    return val


def _opt_number(obj: Mapping[str, Any], key: str) -> Optional[float]:
    if key not in obj or obj[key] is None:
        return None
    val = obj[key]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise SideStateInvalid(f"{key!r} must be a number")
    return val


def side_state_from_dict(doc: Any) -> SideState:
    """Build a SideState; unknown extra keys are ignored. Raises SideStateInvalid."""
    if not isinstance(doc, dict):
        raise SideStateInvalid("state.json is not an object")
    if doc.get("format") != SIDE_STATE_FORMAT:
        raise SideStateInvalid(f"unknown format {doc.get('format')!r}")
    side = _need(doc, "side", str, "state")
    original = _need(doc, "original", dict, "state")
    sha = _need(original, "sha256", str, "original")
    url = _need(original, "sourceUrl", str, "original")

    steps: Dict[str, StepState] = {}
    for name, raw in _need(doc, "steps", dict, "state").items():
        if not isinstance(raw, dict):
            raise SideStateInvalid(f"step {name!r} is not an object")
        outputs = _need(raw, "outputs", dict, f"step {name}")
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in outputs.items()):
            raise SideStateInvalid(f"step {name!r} outputs must map paths to SHA-256 strings")
        steps[name] = StepState(done=_need(raw, "done", bool, f"step {name}"), outputs=dict(outputs))

    stems: Dict[str, StemState] = {}
    for kind, raw in _need(doc, "stems", dict, "state").items():
        if not isinstance(raw, dict):
            raise SideStateInvalid(f"stem {kind!r} is not an object")
        where = f"stem {kind}"
        files: Dict[str, StemFile] = {}
        for fmt, fraw in _need(raw, "files", dict, where).items():
            if not isinstance(fraw, dict):
                raise SideStateInvalid(f"{where}: file {fmt!r} is not an object")
            files[fmt] = StemFile(
                sha256=_need(fraw, "sha256", str, f"{where} {fmt}"),
                bytes=_need(fraw, "bytes", int, f"{where} {fmt}"),
            )
        model = raw.get("model")
        version = raw.get("version")
        if model is not None and not isinstance(model, str):
            raise SideStateInvalid(f"{where}: 'model' must be a string")
        if version is not None and not isinstance(version, str):
            raise SideStateInvalid(f"{where}: 'version' must be a string")
        reasons = raw.get("reasons", [])
        if not isinstance(reasons, list) or not all(isinstance(r, str) for r in reasons):
            raise SideStateInvalid(f"{where}: 'reasons' must be a list of strings")
        quality = raw.get("quality", {})
        settings = raw.get("settings", {})
        if not isinstance(quality, dict) or not isinstance(settings, dict):
            raise SideStateInvalid(f"{where}: 'quality' and 'settings' must be objects")
        stems[kind] = StemState(
            kind=kind,
            status=_need(raw, "status", str, where),
            reasons=list(reasons),
            quality=dict(quality),
            model=model,
            version=version,
            settings=dict(settings),
            files=files,
            confirmed=_need(raw, "confirmed", bool, where),
        )

    notes = _need(doc, "notes", list, "state")
    if not all(isinstance(n, str) for n in notes):
        raise SideStateInvalid("'notes' must be a list of strings")
    tempo_map = doc.get("tempoMap")
    loop_points = doc.get("loopPoints")
    musical_key = doc.get("musicalKey")
    if tempo_map is not None and not isinstance(tempo_map, dict):
        raise SideStateInvalid("'tempoMap' must be an object")
    if loop_points is not None and not isinstance(loop_points, list):
        raise SideStateInvalid("'loopPoints' must be a list")
    if musical_key is not None and not isinstance(musical_key, str):
        raise SideStateInvalid("'musicalKey' must be a string")

    return SideState(
        side=side,
        original_sha256=sha,
        source_url=url,
        steps=steps,
        stems=stems,
        shared_gain_db=_opt_number(doc, "sharedGainDb"),
        duration_sec=_opt_number(doc, "durationSec"),
        tempo_map=tempo_map,
        musical_key=musical_key,
        loop_points=loop_points,
        notes=list(notes),
        finished=_need(doc, "finished", bool, "state"),
        confirmed=_need(doc, "confirmed", bool, "state"),
    )


def save_side_state(root: PathLike, state: SideState) -> Path:
    """Atomically write `<root>/work/<side>/state.json`; returns its path."""
    path = state_path(root, state.side)
    text = json.dumps(side_state_to_dict(state), indent=2, ensure_ascii=False) + "\n"
    atomic_write(path, text.encode("utf-8"))
    return path


def load_side_state(root: PathLike, side: str) -> Optional[SideState]:
    """Read a Side's state. Missing file gives None (start from the first step).

    An unreadable, non-JSON, wrong-format or incomplete file raises
    SideStateInvalid; the caller then calls `discard_work` and starts again.
    """
    path = state_path(root, side)
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise SideStateInvalid(f"cannot read {path}: {exc}") from exc
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise SideStateInvalid(f"{path} is not valid JSON: {exc}") from exc
    state = side_state_from_dict(doc)
    if state.side != side:
        raise SideStateInvalid(f"{path} belongs to side {state.side!r}")
    return state


# ---- step reuse ----


def step_is_valid(state: SideState, step: str, root: PathLike) -> bool:
    """True when `step` is done and every recorded output exists with its SHA-256.

    A finished step whose output file is missing or differs must be redone.
    """
    st = state.steps.get(step)
    if st is None or not st.done:
        return False
    base = work_dir(root, state.side)
    for rel, expected in st.outputs.items():
        p = base / rel
        try:
            if not p.is_file() or sha256_file(p) != expected:
                return False
        except OSError:
            return False
    return True


def first_invalid_step(state: SideState, root: PathLike) -> Optional[str]:
    """First step in STEP_NAMES order that is not valid, or None when all are.

    That step and every later one are redone.
    """
    for name in STEP_NAMES:
        if not step_is_valid(state, name, root):
            return name
    return None


# ---- Review_Folder copy ----


def copy_to_review(
    root: PathLike,
    side: str,
    kind: str,
    wav_src: PathLike,
    mp3_src: PathLike,
    reasons: Sequence[str],
    leak_db: Optional[float] = None,
    kept_score: Optional[float] = None,
) -> Path:
    """Copy a withheld Stem's wav and mp3 to `review/<side>/` with `<kind>.review.json`.

    Every file is written atomically; the review.json is written last. Any
    failure raises ReviewCopyFailed (code `review-copy-failed`); the caller must
    then not list the Stem as published. Returns the review folder.
    """
    dest = review_dir(root, side)
    try:
        for src, ext in ((wav_src, "wav"), (mp3_src, "mp3")):
            atomic_write(dest / f"{kind}.{ext}", Path(src).read_bytes())
        info = {
            "side": side,
            "kind": kind,
            "reasons": list(reasons),
            "leakDb": leak_db,
            "keptScore": kept_score,
        }
        atomic_write(
            dest / f"{kind}.review.json",
            (json.dumps(info, indent=2) + "\n").encode("utf-8"),
        )
    except (OSError, StoreError) as exc:
        raise ReviewCopyFailed(f"cannot copy {side}/{kind} to review: {exc}") from exc
    return dest


# ---- temp cleanup and discard ----


def cleanup_roots(root: PathLike) -> List[Path]:
    """The three folders `cleanup_temp` sweeps at the start of a run."""
    r = Path(root)
    return [r / "work", r / "review", r / "runs"]


def cleanup_temp(roots: Iterable[PathLike]) -> List[Path]:
    """Delete every file named `*.tmp-*` under each root; returns what was removed.

    Missing roots are skipped. Call with `cleanup_roots(root)` at run start.
    """
    removed: List[Path] = []
    for base in roots:
        b = Path(base)
        if not b.is_dir():
            continue
        for p in b.rglob(f"*{TMP_MARKER}*"):
            if p.is_file():
                try:
                    p.unlink()
                    removed.append(p)
                except OSError:
                    pass
    return removed


def discard_work(side: str, root: PathLike) -> bool:
    """Delete the Side's whole Work_Folder (state.json, stems, `_tmp/`).

    Used when the Original's SHA-256 changed (or state.json is invalid). Rule:
    only `<root>/work/<side>/` is removed. The Original (outside the pipeline
    folder), the Review_Folder, run reports and files already sent to the
    Publisher are never touched. Returns True if a folder was removed.
    """
    d = work_dir(root, side)
    if not d.is_dir():
        return False
    shutil.rmtree(d)
    return True

