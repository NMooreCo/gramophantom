"""models.json reader and weight SHA-256 check (`gramophantom-models/1`).

Reads and hashes files only; loads no model. Weights are looked up only inside
the Settings weights folder. Standard library only.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

MODELS_FORMAT = "gramophantom-models/1"
_CHUNK = 8 << 20


class ModelError(Exception):
    """`code` is model-missing or model-checksum-mismatch."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class ModelFile:
    file: str  # relative to the weights folder
    bytes: int
    sha256: str


@dataclass(frozen=True)
class Model:
    role: str
    name: str
    files: tuple[ModelFile, ...]


@dataclass(frozen=True)
class ModelsFile:
    models: tuple[Model, ...]

    def find(self, name: str) -> Model:
        for m in self.models:
            if m.name == name:
                return m
        raise ModelError("model-missing")


def load(path: str | Path) -> ModelsFile:
    """Any read, JSON, format or field problem raises ModelError("model-missing")."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if data["format"] != MODELS_FORMAT:
            raise ValueError
        models: list[Model] = []
        for m in data["models"]:
            files = []
            for f in m["files"]:
                rel, size, digest = f["file"], f["bytes"], f["sha256"]
                if not (isinstance(rel, str) and rel and isinstance(digest, str) and digest
                        and isinstance(size, int) and not isinstance(size, bool)):
                    raise ValueError
                files.append(ModelFile(rel, size, digest.lower()))
            if not (isinstance(m["role"], str) and isinstance(m["name"], str)):
                raise ValueError
            models.append(Model(m["role"], m["name"], tuple(files)))
        return ModelsFile(tuple(models))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise ModelError("model-missing") from None


def weight_path(weights_folder: str | Path, rel: str) -> Path:
    """Resolve `rel` inside the weights folder; anything that escapes it is missing."""
    root = Path(weights_folder).resolve()
    p = (root / rel).resolve()
    if p != root and root not in p.parents:
        raise ModelError("model-missing")
    return p


def verify_file(weights_folder: str | Path, f: ModelFile) -> Path:
    p = weight_path(weights_folder, f.file)
    h = hashlib.sha256()
    try:
        with open(p, "rb") as fh:
            while chunk := fh.read(_CHUNK):
                h.update(chunk)
    except OSError:
        raise ModelError("model-missing") from None
    if h.hexdigest() != f.sha256:
        raise ModelError("model-checksum-mismatch")
    return p


def verify_model(weights_folder: str | Path, model: Model) -> dict[str, Path]:
    """Check every file of `model`; returns {relative file: path}."""
    return {f.file: verify_file(weights_folder, f) for f in model.files}
