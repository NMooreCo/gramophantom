"""Originals_Manifest reader and checksum verify, using tiny temp files."""

from __future__ import annotations

import hashlib
import json
import os

import pytest

from pipeline.originals import MANIFEST_FORMAT, Original, OriginalsError, OriginalsManifest, verify

BYTES = b"placeholder-original-bytes"
DIGEST = hashlib.sha256(BYTES).hexdigest()


def _entry(side="side-a", path="x.bin", sha=DIGEST, **kw):
    return {"kind": "original", "side": side, "path": path, "sha256": sha,
            "sourceUrl": "https://example.test/a", **kw}


def _manifest(tmp_path, files, fmt=MANIFEST_FORMAT):
    p = tmp_path / "manifest.json"
    p.write_text(json.dumps({"format": fmt, "files": files}), encoding="utf-8")
    return OriginalsManifest.load(p)


def _code(fn, *a):
    with pytest.raises(OriginalsError) as e:
        fn(*a)
    return e.value.code


def _orig(tmp_path, sha=DIGEST, name="o.bin", data=BYTES):
    f = tmp_path / name
    if data is not None:
        f.write_bytes(data)
    return Original("side-a", f, sha, "u")


def test_checksum_match(tmp_path):
    assert verify(_orig(tmp_path)) == DIGEST


def test_checksum_case_insensitive(tmp_path):
    assert verify(_orig(tmp_path, sha=DIGEST.upper())) == DIGEST


def test_checksum_mismatch(tmp_path):
    assert _code(verify, _orig(tmp_path, sha="0" * 64)) == "original-checksum-mismatch"


def test_missing_file(tmp_path):
    assert _code(verify, _orig(tmp_path, data=None)) == "original-missing"


def test_verify_leaves_original_untouched(tmp_path):
    o = _orig(tmp_path)
    os.utime(o.path, (1_000_000_000, 1_000_000_000))
    before = (o.path.read_bytes(), o.path.stat().st_mtime_ns, sorted(os.listdir(tmp_path)))
    verify(o)
    assert (o.path.read_bytes(), o.path.stat().st_mtime_ns, sorted(os.listdir(tmp_path))) == before


def test_find_listed(tmp_path):
    o = _manifest(tmp_path, [_entry(), _entry(side="side-b", path="y.bin")]).find("side-a")
    assert (o.side, o.sha256, o.source_url) == ("side-a", DIGEST, "https://example.test/a")
    assert o.path.name == "x.bin"


def test_find_not_listed(tmp_path):
    m = _manifest(tmp_path, [_entry(), {"kind": "clean", "side": "side-z"}, "junk"])
    assert _code(m.find, "side-z") == "original-not-listed"
    assert _code(m.find, "nothing") == "original-not-listed"


def test_two_entries_not_listed(tmp_path):
    assert _code(_manifest(tmp_path, [_entry(), _entry(path="z.bin")]).find, "side-a") == "original-not-listed"


@pytest.mark.parametrize("field", ["path", "sha256", "sourceUrl", "side"])
@pytest.mark.parametrize("bad", ["", None, 4, "drop"])
def test_broken_entry_not_listed(tmp_path, field, bad):
    e = _entry()
    if bad == "drop":
        del e[field]
    else:
        e[field] = bad
    m = _manifest(tmp_path, [e])
    assert _code(m.find, "side-a") == "original-not-listed"


def test_manifest_file_missing(tmp_path):
    assert _code(OriginalsManifest.load, tmp_path / "none.json") == "originals-manifest-invalid"


@pytest.mark.parametrize("raw", ["{bad", "[]", json.dumps({"format": "other/1", "files": []}),
                                 json.dumps({"format": MANIFEST_FORMAT}),
                                 json.dumps({"format": MANIFEST_FORMAT, "files": {}})])
def test_manifest_invalid(tmp_path, raw):
    p = tmp_path / "m.json"
    p.write_text(raw, encoding="utf-8")
    assert _code(OriginalsManifest.load, p) == "originals-manifest-invalid"
