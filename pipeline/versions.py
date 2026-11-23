"""Two renderings of a stem: `raw` (as separated) and `restored` (declick and denoise applied).

Only the sides chosen for the restoration study have both. The default files, `work/<side>/<kind>.wav`
and `.mp3`, are the `raw` rendering. The `restored` rendering lives in
`work/<side>/versions/restored/<kind>.wav` and `.mp3`. `work/<side>/versions.json` records, for each
stem, what was measured and written for the restored rendering:

    {"format": "gramophantom-versions/1",
     "stems": {"voice": {"restored": {"gainDb", "peakBeforeDbfs", "wavPeakDbfs", "mp3PeakDbfs",
                                      "restore": {...settings used...},
                                      "files": {"wav": {"sha256", "bytes"}, "mp3": {...}}}}}}

Standard library only apart from `store`.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Union

from .store import atomic_write, work_dir

FORMAT = "gramophantom-versions/1"
VERSIONS_FILE = "versions.json"
RAW = "raw"
RESTORED = "restored"

PathLike = Union[str, Path]


def versions_path(root: PathLike, side: str) -> Path:
    return work_dir(root, side) / VERSIONS_FILE


def version_dir(root: PathLike, side: str, version: str) -> Path:
    """Folder that holds `<kind>.wav` and `<kind>.mp3` of one rendering."""
    base = work_dir(root, side)
    return base if version == RAW else base / "versions" / version


def load(root: PathLike, side: str) -> dict[str, dict[str, Any]]:
    """The recorded renderings, `{kind: {version: info}}`. Missing or unreadable file: none."""
    try:
        doc = json.loads(versions_path(root, side).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    stems = doc.get("stems") if isinstance(doc, dict) and doc.get("format") == FORMAT else None
    return {k: dict(v) for k, v in stems.items() if isinstance(v, dict)} if isinstance(stems, dict) else {}


def save(root: PathLike, side: str, stems: dict[str, dict[str, Any]]) -> None:
    doc = {"format": FORMAT, "stems": stems}
    atomic_write(versions_path(root, side), (json.dumps(doc, indent=2) + "\n").encode("utf-8"))


def available(root: PathLike, side: str, kind: str, recorded: dict[str, dict[str, Any]] | None = None) -> frozenset[str]:
    """Renderings of `kind` with both files on disk."""
    found = set()
    info = load(root, side) if recorded is None else recorded
    for version in (RAW, *[v for v in info.get(kind, {}) if v != RAW]):
        d = version_dir(root, side, version)
        if (d / f"{kind}.wav").is_file() and (d / f"{kind}.mp3").is_file():
            found.add(version)
    return frozenset(found)
