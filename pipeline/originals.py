"""Originals_Manifest reader and SHA-256 check (`gramophantom-manifest/1`).

Originals are opened read-only ("rb") and never changed. The check runs before
any decoding. Standard library only.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

MANIFEST_FORMAT = "gramophantom-manifest/1"
_CHUNK = 1 << 20


class OriginalsError(Exception):
    """Codes: original-missing, original-not-listed, original-checksum-mismatch
    (per Side), and originals-manifest-invalid (file missing, bad JSON or bad
    format; the caller maps it to exit 3)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Original:
    side: str
    path: Path
    sha256: str
    source_url: str


def _is_entry(f: dict) -> bool:
    return all(isinstance(f.get(k), str) and f[k] != "" for k in ("side", "path", "sha256", "sourceUrl"))


class OriginalsManifest:
    def __init__(self, entries_by_side: dict[str, list[dict]]) -> None:
        self._by_side = entries_by_side

    @classmethod
    def load(cls, path: str | Path) -> "OriginalsManifest":
        try:
            data = json.loads(Path(path).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raise OriginalsError("originals-manifest-invalid") from None
        if not isinstance(data, dict) or data.get("format") != MANIFEST_FORMAT or not isinstance(data.get("files"), list):
            raise OriginalsError("originals-manifest-invalid")
        by_side: dict[str, list[dict]] = {}
        for f in data["files"]:
            if isinstance(f, dict) and f.get("kind") == "original" and isinstance(f.get("side"), str):
                by_side.setdefault(f["side"], []).append(f)
        return cls(by_side)

    def find(self, side: str) -> Original:
        """The one listed Original for `side`; no entry, two entries or a
        missing field raise original-not-listed."""
        entries = self._by_side.get(side, [])
        if len(entries) != 1 or not _is_entry(entries[0]):
            raise OriginalsError("original-not-listed")
        e = entries[0]
        return Original(side, Path(e["path"]), e["sha256"], e["sourceUrl"])


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(_CHUNK):
            h.update(chunk)
    return h.hexdigest()


def verify(original: Original) -> str:
    """Hash the file and compare with the listed SHA-256, ignoring case.
    Returns the lowercase digest. Raises original-missing or
    original-checksum-mismatch. Writes nothing."""
    try:
        digest = sha256_file(original.path)
    except OSError:
        raise OriginalsError("original-missing") from None
    if digest != original.sha256.strip().lower():
        raise OriginalsError("original-checksum-mismatch")
    return digest
