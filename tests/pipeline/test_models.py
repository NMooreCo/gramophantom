"""models.json reader and weight checksum, using tiny temp files."""

from __future__ import annotations

import hashlib
import json

import pytest

from pipeline import models
from pipeline.models import ModelError, ModelFile, load, verify_file, verify_model, weight_path

DATA = b"placeholder-weights"
DIGEST = hashlib.sha256(DATA).hexdigest()


def _doc(files=None, **kw):
    files = files if files is not None else [{"file": "a/w.bin", "bytes": len(DATA), "sha256": DIGEST.upper()}]
    return {"format": models.MODELS_FORMAT,
            "models": [{"role": "voice", "name": "model-one", "files": files, **kw}]}


def _write(tmp_path, doc, raw=None):
    p = tmp_path / "models.json"
    p.write_text(raw if raw is not None else json.dumps(doc), encoding="utf-8")
    return p


def _code(fn, *a):
    with pytest.raises(ModelError) as e:
        fn(*a)
    return e.value.code


def test_parse(tmp_path):
    mf = load(_write(tmp_path, _doc()))
    m = mf.find("model-one")
    assert (m.role, m.name) == ("voice", "model-one")
    assert m.files == (ModelFile("a/w.bin", len(DATA), DIGEST),)  # digest lowercased
    assert _code(mf.find, "other") == "model-missing"


def test_extra_keys_ignored(tmp_path):
    d = _doc()
    d["extra"] = 1
    assert load(_write(tmp_path, d)).find("model-one")


@pytest.mark.parametrize("bad", [
    {"format": "x/1", "models": []}, {"models": []}, {"format": models.MODELS_FORMAT},
    _doc(files=[{"file": "", "bytes": 1, "sha256": "ab"}]),
    _doc(files=[{"file": "w", "bytes": True, "sha256": "ab"}]),
    _doc(files=[{"file": "w", "bytes": "1", "sha256": "ab"}]),
    _doc(files=[{"file": "w", "bytes": 1, "sha256": ""}]),
    _doc(files=[{"file": "w", "bytes": 1}]),
    [],
])
def test_load_bad_content_is_model_missing(tmp_path, bad):
    assert _code(load, _write(tmp_path, bad)) == "model-missing"


def test_load_missing_file_and_bad_json(tmp_path):
    assert _code(load, tmp_path / "none.json") == "model-missing"
    assert _code(load, _write(tmp_path, None, raw="{bad")) == "model-missing"


def _weights(tmp_path):
    w = tmp_path / "weights"
    (w / "a").mkdir(parents=True)
    (w / "a" / "w.bin").write_bytes(DATA)
    return w


def test_checksum_ok(tmp_path):
    w = _weights(tmp_path)
    m = load(_write(tmp_path, _doc())).find("model-one")
    got = verify_model(w, m)
    assert got == {"a/w.bin": (w / "a" / "w.bin").resolve()}


def test_checksum_mismatch(tmp_path):
    w = _weights(tmp_path)
    (w / "a" / "w.bin").write_bytes(DATA + b"!")
    assert _code(verify_file, w, ModelFile("a/w.bin", 1, DIGEST)) == "model-checksum-mismatch"


def test_missing_file(tmp_path):
    w = _weights(tmp_path)
    assert _code(verify_file, w, ModelFile("a/none.bin", 1, DIGEST)) == "model-missing"


def test_path_escape_is_model_missing_and_not_read(tmp_path):
    w = _weights(tmp_path)
    (tmp_path / "outside.bin").write_bytes(DATA)  # would match if read
    f = ModelFile("../outside.bin", len(DATA), DIGEST)
    assert _code(weight_path, w, "../outside.bin") == "model-missing"
    assert _code(verify_file, w, f) == "model-missing"
    assert _code(verify_file, w, ModelFile("a/../../outside.bin", len(DATA), DIGEST)) == "model-missing"
    assert _code(verify_file, w, ModelFile(str(tmp_path / "outside.bin"), len(DATA), DIGEST)) == "model-missing"


def test_weight_path_inside(tmp_path):
    w = _weights(tmp_path)
    assert weight_path(w, "a/../a/w.bin") == (w / "a" / "w.bin").resolve()


def test_reads_only_inside_weights_folder(tmp_path, monkeypatch):
    w = _weights(tmp_path)
    opened = []
    real = open

    def spy(file, *a, **k):
        opened.append(file)
        return real(file, *a, **k)

    monkeypatch.setattr(models, "open", spy, raising=False)
    verify_model(w, load(_write(tmp_path, _doc())).find("model-one"))
    root = w.resolve()
    assert opened and all(root in __import__("pathlib").Path(p).parents for p in opened)
