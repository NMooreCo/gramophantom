"""Pipeline_Manifest writer (`gramophantom-manifest/1`, Requirement 13).

Built from Side_State. SHA-256 and byte counts are recomputed from the files
on disk. Never lists an `original`.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple, Union

from .store import SideState, StemState

MANIFEST_FORMAT = "gramophantom-manifest/1"
MP3_KBPS = 160
FORMATS = ("wav", "mp3")

ERR_MISSING = "manifest-file-missing"
ERR_CHANGED = "manifest-file-changed"
ERR_INCOMPLETE = "files-incomplete"

LISTED_STATUSES = ("published", "withheld")

REPO_ROOT = Path(__file__).resolve().parent.parent

BuildErrors = List[Tuple[str, str]]


def _rel_path(side: str, stem: StemState, fmt: str) -> str:
    folder = "review" if stem.status == "withheld" else "work"
    return f"pipeline/{folder}/{side}/{stem.kind}.{fmt}"


def _hash_file(path: Path) -> Tuple[str, int]:
    h = hashlib.sha256()
    n = 0
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
            n += len(block)
    return h.hexdigest(), n


def _quality(stem: StemState) -> Dict[str, Any]:
    q = stem.quality or {}
    if not q.get("scored"):
        return {"scored": False, "reasons": []}
    thresholds = q.get("thresholds") or {}
    out: Dict[str, Any] = {
        "scored": True,
        "leakDb": q.get("leakDb"),
        "keptScore": q.get("keptScore"),
    }
    if "listeners" in q:
        out["listeners"] = copy.deepcopy(q["listeners"])
    out["thresholds"] = {
        "leakDb": q.get("leakThreshold", thresholds.get("leakDb")),
        "keptScore": q.get("keptThreshold", thresholds.get("keptScore")),
    }
    out["reasons"] = [] if stem.status == "published" else list(stem.reasons)
    return out


def _side_files(state: SideState, root: Path) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Return (files, error) for one Side. On error the file list is empty."""
    # A withheld Stem with no files (Sam_Worker failed) has nothing to list; a Stem already
    # confirmed published is not sent again.
    stems = [
        s for _, s in sorted(state.stems.items())
        if s.status in LISTED_STATUSES and not s.confirmed and not (s.status == "withheld" and not s.files)
    ]
    if not state.finished or any(set(s.files) != set(FORMATS) for s in stems):
        return [], ERR_INCOMPLETE

    rows: List[Tuple[StemState, str, str, str, int]] = []
    changed = False
    for stem in stems:
        for fmt in FORMATS:
            rel = _rel_path(state.side, stem, fmt)
            disk = root / rel
            if not disk.is_file():
                return [], ERR_MISSING
            sha, size = _hash_file(disk)
            if sha != stem.files[fmt].sha256.lower():
                changed = True
            rows.append((stem, fmt, rel, sha, size))
    if changed:
        return [], ERR_CHANGED

    optional: Dict[str, Any] = {}
    if state.tempo_map is not None:
        optional["tempoMap"] = state.tempo_map
    if state.musical_key is not None:
        optional["musicalKey"] = state.musical_key
    if state.loop_points is not None:
        optional["loopPoints"] = state.loop_points
    if state.duration_sec is not None:
        optional["durationSec"] = state.duration_sec

    files = []
    for stem, fmt, rel, sha, size in rows:
        entry: Dict[str, Any] = {
            "side": state.side,
            "kind": stem.kind,
            "format": fmt,
            "path": rel,
            "sha256": sha,
            "bytes": size,
            "kbps": MP3_KBPS if fmt == "mp3" else None,
            "sourceUrl": state.source_url,
            "model": stem.model,
            "version": stem.version,
            "settings": copy.deepcopy(stem.settings),
            "quality": _quality(stem),
            "status": stem.status,
        }
        entry.update(copy.deepcopy(optional))
        files.append(entry)
    return files, None


def build_with_errors(
    states: Iterable[SideState], root: Union[str, Path, None] = None
) -> Tuple[Dict[str, Any], BuildErrors]:
    """Build the manifest and the list of (side, error) for Sides left out.

    Sides already confirmed published are skipped without an error. `root` is
    the repo root that manifest paths are relative to (default: this repo).
    """
    base = Path(root) if root is not None else REPO_ROOT
    files: List[Dict[str, Any]] = []
    errors: BuildErrors = []
    for state in sorted(states, key=lambda s: s.side):
        if state.confirmed:
            continue
        side_files, err = _side_files(state, base)
        if err:
            errors.append((state.side, err))
        else:
            files.extend(side_files)
    files.sort(key=lambda f: (f["side"], f["kind"], f["format"]))
    return {"format": MANIFEST_FORMAT, "files": files}, errors


def build(states: Iterable[SideState], root: Union[str, Path, None] = None) -> Dict[str, Any]:
    """The manifest document only; use `build_with_errors` to see Sides left out."""
    return build_with_errors(states, root)[0]


def write(manifest: Dict[str, Any], path: Union[str, Path]) -> None:
    """Write the manifest atomically: temp name in the same folder, then os.replace."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(f"{target.name}.tmp-{os.getpid()}")
    try:
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump(manifest, f, indent=2, ensure_ascii=False)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, target)
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise
