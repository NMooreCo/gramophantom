"""Unit tests for pipeline/manifest_out.py (task 1.12)."""

from __future__ import annotations

import hashlib
import json
import os

from pipeline import manifest_out
from pipeline.store import SideState, StemFile, StemState

REQUIRED = [
    "side", "kind", "format", "path", "sha256", "bytes", "kbps", "sourceUrl",
    "model", "version", "settings", "quality", "status",
]


def _put(root, rel, data):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    return hashlib.sha256(data).hexdigest(), len(data)


def _stem(root, side, kind, status="published", scored=True):
    folder = "review" if status == "withheld" else "work"
    files = {}
    for fmt in ("wav", "mp3"):
        sha, n = _put(root, f"pipeline/{folder}/{side}/{kind}.{fmt}", f"{side}{kind}{fmt}".encode())
        files[fmt] = StemFile(sha, n)
    quality = {"scored": False}
    if scored:
        quality = {"scored": True, "leakDb": 35.0, "keptScore": None,
                   "leakThreshold": 30, "keptThreshold": None}
    return StemState(kind=kind, status=status, reasons=[] if status == "published" else ["leak-below-threshold"],
                     quality=quality, model="m", version="1", settings={"sharedGainDb": -3.0},
                     files=files)


def _side(root, side="s-1", kinds=("voice", "band", "clean"), **kw):
    st = SideState(side=side, original_sha256="a" * 64, source_url="https://example.invalid/x", finished=True, **kw)
    for k in kinds:
        st.stems[k] = _stem(root, side, k, scored=k not in ("clean", "dust"))
    return st


def test_order_and_required_fields(tmp_path):
    states = [_side(tmp_path, "s-2"), _side(tmp_path, "s-1")]
    m, errs = manifest_out.build_with_errors(states, tmp_path)
    assert errs == []
    assert m["format"] == "gramophantom-manifest/1"
    keys = [(f["side"], f["kind"], f["format"]) for f in m["files"]]
    assert keys == sorted(keys) and len(keys) == 12
    for f in m["files"]:
        assert list(f) == REQUIRED
        assert f["kind"] != "original"
        assert f["kbps"] == (160 if f["format"] == "mp3" else None)
    by = {(f["kind"], f["format"]): f for f in m["files"] if f["side"] == "s-1"}
    assert by[("band", "wav")]["settings"] == by[("band", "mp3")]["settings"]
    assert by[("clean", "wav")]["quality"] == {"scored": False, "reasons": []}
    q = by[("band", "wav")]["quality"]
    assert q["thresholds"] == {"leakDb": 30, "keptScore": None} and q["reasons"] == []
    assert manifest_out.build(states, tmp_path) == m


def test_sha_recomputed_from_disk_and_changed_detected(tmp_path):
    st = _side(tmp_path, kinds=("band",))
    m = manifest_out.build([st], tmp_path)
    f = next(x for x in m["files"] if x["format"] == "wav")
    data = (tmp_path / f["path"]).read_bytes()
    assert f["sha256"] == hashlib.sha256(data).hexdigest() and f["bytes"] == len(data)
    (tmp_path / f["path"]).write_bytes(b"changed")
    m2, errs = manifest_out.build_with_errors([st], tmp_path)
    assert errs == [("s-1", "manifest-file-changed")] and m2["files"] == []


def test_optional_fields_only_when_present(tmp_path):
    plain = _side(tmp_path, "s-1", kinds=("band",))
    rich = _side(tmp_path, "s-2", kinds=("band",), tempo_map={"medianBpm": 100.0, "beats": [0.1, 0.7]},
                 musical_key="C major +0c", loop_points=[{"startSec": 0.1, "endSec": 0.7}], duration_sec=10.5)
    m = manifest_out.build([plain, rich], tmp_path)
    for f in m["files"]:
        extra = [k for k in f if k not in REQUIRED]
        if f["side"] == "s-1":
            assert extra == []
        else:
            assert extra == ["tempoMap", "musicalKey", "loopPoints", "durationSec"]
        assert None not in [f[k] for k in extra]


def test_withheld_points_at_review_copy(tmp_path):
    st = _side(tmp_path, kinds=())
    st.stems["instrument-piano"] = _stem(tmp_path, "s-1", "instrument-piano", status="withheld")
    m = manifest_out.build([st], tmp_path)
    assert {f["path"] for f in m["files"]} == {
        "pipeline/review/s-1/instrument-piano.wav", "pipeline/review/s-1/instrument-piano.mp3"}
    assert all(f["status"] == "withheld" and f["quality"]["reasons"] == ["leak-below-threshold"] for f in m["files"])


def test_missing_file_leaves_side_out(tmp_path):
    good, bad = _side(tmp_path, "s-1"), _side(tmp_path, "s-2")
    (tmp_path / "pipeline/work/s-2/band.mp3").unlink()
    m, errs = manifest_out.build_with_errors([good, bad], tmp_path)
    assert errs == [("s-2", "manifest-file-missing")]
    assert {f["side"] for f in m["files"]} == {"s-1"}


def test_incomplete_and_confirmed_sides(tmp_path):
    unfinished = _side(tmp_path, "s-1")
    unfinished.finished = False
    no_mp3 = _side(tmp_path, "s-2")
    del no_mp3.stems["band"].files["mp3"]
    done = _side(tmp_path, "s-3")
    done.confirmed = True
    m, errs = manifest_out.build_with_errors([unfinished, no_mp3, done], tmp_path)
    assert errs == [("s-1", "files-incomplete"), ("s-2", "files-incomplete")]
    assert m["files"] == []


def test_write_is_atomic(tmp_path, monkeypatch):
    target = tmp_path / "runs" / "d" / "manifest.json"
    manifest_out.write({"format": manifest_out.MANIFEST_FORMAT, "files": []}, target)
    assert json.loads(target.read_text("utf-8"))["files"] == []
    assert [p.name for p in target.parent.iterdir()] == ["manifest.json"]

    def boom(src, dst):
        raise OSError("replace failed")

    monkeypatch.setattr(os, "replace", boom)
    try:
        manifest_out.write({"format": "x", "files": [1]}, target)
    except OSError:
        pass
    assert json.loads(target.read_text("utf-8"))["files"] == []
    assert [p.name for p in target.parent.iterdir()] == ["manifest.json"]
