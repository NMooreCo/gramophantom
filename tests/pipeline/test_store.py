"""Tests for pipeline/store.py (task 3.11). Synthetic bytes only; tmp_path is the pipeline root."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os

import pytest

from pipeline import store
from pipeline.store import (
    STEP_NAMES,
    FileWriteFailed,
    ReviewCopyFailed,
    SideState,
    SideStateInvalid,
    StemFile,
    StemState,
    StepState,
)

SIDE = "side-a"


def _write(path, data=b"x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def _full_state(root) -> SideState:
    """A state whose every step is done with real output files on disk."""
    wd = store.work_dir(root, SIDE)
    steps = {}
    for name in STEP_NAMES:
        p = _write(wd / f"{name}.bin", name.encode())
        steps[name] = StepState(done=True, outputs={f"{name}.bin": store.sha256_file(p)})
    return SideState(side=SIDE, original_sha256="a" * 64, source_url="https://example.test/o", steps=steps)


# ---- atomic_write / sha256 ----


def test_atomic_write_creates_file_and_parents(tmp_path):
    target = tmp_path / "a" / "b" / "f.bin"
    store.atomic_write(target, b"hello")
    assert target.read_bytes() == b"hello"
    assert [p.name for p in target.parent.iterdir()] == ["f.bin"]


def test_sha256_file_matches_hashlib(tmp_path):
    data = os.urandom(3 * (1 << 20) + 17)
    p = _write(tmp_path / "f", data)
    assert store.sha256_file(p) == hashlib.sha256(data).hexdigest()


def test_atomic_write_replace_failure_keeps_old_content(tmp_path, monkeypatch):
    target = _write(tmp_path / "f.bin", b"old")

    def boom(src, dst):
        raise OSError("disk gone")

    monkeypatch.setattr(store.os, "replace", boom)
    with pytest.raises(FileWriteFailed) as ei:
        store.atomic_write(target, b"new")
    assert ei.value.code == "file-write-failed"
    monkeypatch.undo()
    assert target.read_bytes() == b"old"
    assert [p.name for p in tmp_path.iterdir()] == ["f.bin"]


def test_atomic_write_failure_midway_leaves_no_final_name(tmp_path, monkeypatch):
    target = tmp_path / "new.bin"

    def boom(fd):
        raise OSError("fsync failed")

    monkeypatch.setattr(store.os, "fsync", boom)
    with pytest.raises(FileWriteFailed):
        store.atomic_write(target, b"partial?")
    monkeypatch.undo()
    assert not target.exists()
    assert list(tmp_path.iterdir()) == []


def test_atomic_write_non_oserror_propagates_and_cleans_tmp(tmp_path, monkeypatch):
    target = _write(tmp_path / "f.bin", b"old")

    def boom(src, dst):
        raise KeyboardInterrupt

    monkeypatch.setattr(store.os, "replace", boom)
    with pytest.raises(KeyboardInterrupt):
        store.atomic_write(target, b"new")
    monkeypatch.undo()
    assert target.read_bytes() == b"old"
    assert [p.name for p in tmp_path.iterdir()] == ["f.bin"]


# ---- layout ----


def test_layout_helpers(tmp_path):
    assert store.work_dir(tmp_path, SIDE) == tmp_path / "work" / SIDE
    assert store.review_dir(tmp_path, SIDE) == tmp_path / "review" / SIDE
    assert store.state_path(tmp_path, SIDE) == tmp_path / "work" / SIDE / "state.json"
    assert store.tmp_dir(tmp_path, SIDE) == tmp_path / "work" / SIDE / "_tmp"
    assert store.runs_dir(tmp_path, dt.date(2026, 1, 2)) == tmp_path / "runs" / "2026-01-02"
    assert store.runs_dir(tmp_path, "2026-01-02") == tmp_path / "runs" / "2026-01-02"
    assert store.cleanup_roots(tmp_path) == [tmp_path / "work", tmp_path / "review", tmp_path / "runs"]


# ---- Side_State round trip ----


def _rich_state() -> SideState:
    return SideState(
        side=SIDE,
        original_sha256="b" * 64,
        source_url="https://example.test/o",
        steps={"decode": StepState(done=True, outputs={"decode.wav": "c" * 64}), "voice": StepState()},
        stems={
            "voice": StemState(
                kind="voice",
                status="withheld",
                reasons=["band-leak"],
                quality={"scored": True, "leakDb": -41.5, "keptScore": 0.93},
                model="m",
                version="1.2",
                settings={"k": [1, 2]},
                files={"wav": StemFile(sha256="d" * 64, bytes=10), "mp3": StemFile(sha256="e" * 64, bytes=5)},
                confirmed=True,
            ),
            "band": StemState(kind="band"),
        },
        shared_gain_db=-3.25,
        duration_sec=181.5,
        tempo_map={"medianBpm": 120.0, "beats": [0.0, 0.5]},
        musical_key="A minor",
        loop_points=[{"start": 0.0, "end": 8.0}],
        notes=["no-key"],
        finished=True,
        confirmed=True,
    )


def test_round_trip_all_fields_via_dict_and_disk(tmp_path):
    st = _rich_state()
    assert store.side_state_from_dict(json.loads(json.dumps(store.side_state_to_dict(st)))) == st
    path = store.save_side_state(tmp_path, st)
    assert path == store.state_path(tmp_path, SIDE)
    assert store.load_side_state(tmp_path, SIDE) == st


def test_round_trip_minimal_omits_optional_keys(tmp_path):
    st = SideState(side=SIDE, original_sha256="a" * 64, source_url="u")
    doc = store.side_state_to_dict(st)
    for key in ("sharedGainDb", "durationSec", "tempoMap", "musicalKey", "loopPoints"):
        assert key not in doc
    store.save_side_state(tmp_path, st)
    loaded = store.load_side_state(tmp_path, SIDE)
    assert loaded == st
    assert loaded.shared_gain_db is None and loaded.tempo_map is None and loaded.loop_points is None


def test_rejected_property_lists_rejected_kinds_sorted():
    st = SideState(side=SIDE, original_sha256="a", source_url="u")
    st.stems = {k: StemState(kind=k, status=s) for k, s in
                (("voice", "rejected"), ("band", "published"), ("instrument-banjo", "rejected"))}
    assert st.rejected == ["instrument-banjo", "voice"]


def test_unknown_extra_keys_ignored():
    doc = store.side_state_to_dict(_rich_state())
    doc["future"] = {"x": 1}
    doc["original"]["extra"] = 1
    doc["stems"]["voice"]["extra"] = 1
    doc["steps"]["decode"]["extra"] = 1
    assert store.side_state_from_dict(doc) == _rich_state()


# ---- load errors ----


def test_load_missing_file_is_none(tmp_path):
    assert store.load_side_state(tmp_path, SIDE) is None


@pytest.mark.parametrize("content", [b"{not json", b"\xff\xfe\x00", b"[]", b'"x"'])
def test_load_garbage_raises(tmp_path, content):
    _write(store.state_path(tmp_path, SIDE), content)
    with pytest.raises(SideStateInvalid) as ei:
        store.load_side_state(tmp_path, SIDE)
    assert ei.value.code == "side-state-invalid"


def test_load_wrong_format_raises(tmp_path):
    doc = store.side_state_to_dict(_rich_state())
    doc["format"] = "gramophantom-side-state/0"
    _write(store.state_path(tmp_path, SIDE), json.dumps(doc).encode())
    with pytest.raises(SideStateInvalid):
        store.load_side_state(tmp_path, SIDE)


def test_load_state_of_other_side_raises(tmp_path):
    doc = store.side_state_to_dict(_rich_state())
    doc["side"] = "someone-else"
    _write(store.state_path(tmp_path, SIDE), json.dumps(doc).encode())
    with pytest.raises(SideStateInvalid):
        store.load_side_state(tmp_path, SIDE)


def _drop(doc, *path):
    for p in path[:-1]:
        doc = doc[p]
    del doc[path[-1]]


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: _drop(d, "side"),
        lambda d: _drop(d, "original"),
        lambda d: _drop(d, "original", "sha256"),
        lambda d: _drop(d, "steps"),
        lambda d: _drop(d, "stems", "voice", "files"),
        lambda d: _drop(d, "finished"),
        lambda d: d.__setitem__("finished", "yes"),
        lambda d: d.__setitem__("notes", [1]),
        lambda d: d.__setitem__("sharedGainDb", True),
        lambda d: d.__setitem__("sharedGainDb", "loud"),
        lambda d: d["steps"]["decode"].__setitem__("outputs", {"a": 1}),
        lambda d: d["stems"]["voice"]["files"]["wav"].__setitem__("bytes", "10"),
        lambda d: d.__setitem__("tempoMap", []),
    ],
)
def test_from_dict_rejects_incomplete_or_mistyped(mutate):
    doc = store.side_state_to_dict(_rich_state())
    mutate(doc)
    with pytest.raises(SideStateInvalid):
        store.side_state_from_dict(doc)


# ---- step reuse ----


def test_all_steps_valid_gives_none(tmp_path):
    st = _full_state(tmp_path)
    assert all(store.step_is_valid(st, n, tmp_path) for n in STEP_NAMES)
    assert store.first_invalid_step(st, tmp_path) is None


def test_missing_output_invalidates_step(tmp_path):
    st = _full_state(tmp_path)
    (store.work_dir(tmp_path, SIDE) / "band.bin").unlink()
    assert store.step_is_valid(st, "band", tmp_path) is False
    assert store.first_invalid_step(st, tmp_path) == "band"


def test_altered_output_invalidates_step(tmp_path):
    st = _full_state(tmp_path)
    _write(store.work_dir(tmp_path, SIDE) / "mixes.bin", b"changed")
    assert store.step_is_valid(st, "mixes", tmp_path) is False
    assert store.first_invalid_step(st, tmp_path) == "mixes"


def test_first_invalid_is_earliest_in_step_order(tmp_path):
    st = _full_state(tmp_path)
    wd = store.work_dir(tmp_path, SIDE)
    (wd / "score.bin").unlink()
    (wd / "voice.bin").unlink()
    assert store.first_invalid_step(st, tmp_path) == "voice"


def test_not_done_or_absent_step_is_invalid(tmp_path):
    st = _full_state(tmp_path)
    st.steps["export"].done = False
    assert store.step_is_valid(st, "export", tmp_path) is False
    assert store.first_invalid_step(st, tmp_path) == "export"
    del st.steps["decode"]
    assert store.first_invalid_step(st, tmp_path) == "decode"
    assert store.first_invalid_step(SideState(SIDE, "a", "u"), tmp_path) == "decode"


# ---- temp cleanup ----


def test_cleanup_temp_removes_only_tmp_files_under_roots(tmp_path):
    tmps = [
        tmp_path / "work" / SIDE / "voice.wav.tmp-123",
        tmp_path / "work" / SIDE / "_tmp" / "deep" / "x.json.tmp-9",
        tmp_path / "review" / SIDE / "band.mp3.tmp-1",
        tmp_path / "runs" / "2026-01-01" / "report.json.tmp-77",
    ]
    keep = [
        tmp_path / "work" / SIDE / "state.json",
        tmp_path / "work" / SIDE / "_tmp" / "scratch.wav",
        tmp_path / "review" / SIDE / "band.mp3",
        tmp_path / "runs" / "2026-01-01" / "report.json",
        tmp_path / "outside.bin.tmp-5",
        tmp_path / "originals" / "o.mp3.tmp-5",
    ]
    for p in tmps + keep:
        _write(p)
    removed = store.cleanup_temp(store.cleanup_roots(tmp_path))
    assert sorted(removed) == sorted(tmps)
    assert not any(p.exists() for p in tmps)
    assert all(p.exists() for p in keep)


def test_cleanup_temp_skips_missing_roots(tmp_path):
    assert store.cleanup_temp(store.cleanup_roots(tmp_path)) == []


def test_cleanup_removes_tmp_left_by_failed_write_in_flight(tmp_path):
    leftover = _write(tmp_path / "work" / SIDE / f"state.json{store.TMP_MARKER}4242", b"half")
    store.cleanup_temp(store.cleanup_roots(tmp_path))
    assert not leftover.exists()


# ---- discard_work ----


def test_discard_work_removes_only_side_work_folder(tmp_path):
    work = store.work_dir(tmp_path, SIDE)
    _write(work / "state.json")
    _write(work / "voice.wav")
    _write(work / "_tmp" / "t.wav")
    other_work = _write(store.work_dir(tmp_path, "side-b") / "state.json")
    review = _write(store.review_dir(tmp_path, SIDE) / "voice.wav")
    run = _write(store.runs_dir(tmp_path, "2026-01-01") / "report.json")
    original = _write(tmp_path / "original" / f"{SIDE}.mp3", b"orig")
    assert store.discard_work(SIDE, tmp_path) is True
    assert not work.exists()
    assert other_work.exists() and review.exists() and run.exists() and original.exists()


def test_discard_work_without_folder_returns_false(tmp_path):
    assert store.discard_work(SIDE, tmp_path) is False


def test_original_hash_change_flow_discards_and_restarts(tmp_path):
    """The caller's rule: saved original sha differs from the manifest -> discard, then no state."""
    st = _rich_state()
    store.save_side_state(tmp_path, st)
    review = _write(store.review_dir(tmp_path, SIDE) / "voice.wav")
    loaded = store.load_side_state(tmp_path, SIDE)
    assert loaded is not None and loaded.original_sha256 != "f" * 64
    store.discard_work(SIDE, tmp_path)
    assert store.load_side_state(tmp_path, SIDE) is None
    assert review.exists()


# ---- review copy ----


def _srcs(tmp_path):
    return (
        _write(tmp_path / "src" / "voice.wav", b"WAVDATA"),
        _write(tmp_path / "src" / "voice.mp3", b"MP3DATA"),
    )


def test_copy_to_review_writes_files_and_info(tmp_path):
    wav, mp3 = _srcs(tmp_path)
    dest = store.copy_to_review(tmp_path, SIDE, "voice", wav, mp3, ["band-leak"], leak_db=-20.0, kept_score=0.5)
    assert dest == store.review_dir(tmp_path, SIDE)
    assert (dest / "voice.wav").read_bytes() == b"WAVDATA"
    assert (dest / "voice.mp3").read_bytes() == b"MP3DATA"
    info = json.loads((dest / "voice.review.json").read_text("utf-8"))
    assert info == {"side": SIDE, "kind": "voice", "reasons": ["band-leak"], "leakDb": -20.0, "keptScore": 0.5}
    assert not [p for p in dest.iterdir() if store.TMP_MARKER in p.name]


def test_copy_to_review_missing_source_raises_and_writes_no_info(tmp_path):
    wav, _ = _srcs(tmp_path)
    with pytest.raises(ReviewCopyFailed) as ei:
        store.copy_to_review(tmp_path, SIDE, "voice", wav, tmp_path / "src" / "nope.mp3", ["r"])
    assert ei.value.code == "review-copy-failed"
    rd = store.review_dir(tmp_path, SIDE)
    assert not (rd / "voice.review.json").exists()
    assert not (rd / "voice.mp3").exists()


def test_copy_to_review_write_failure_leaves_no_half_written_names(tmp_path, monkeypatch):
    wav, mp3 = _srcs(tmp_path)
    real_replace = os.replace

    def fail_on_mp3(src, dst):
        if str(dst).endswith(".mp3"):
            raise OSError("disk full")
        return real_replace(src, dst)

    monkeypatch.setattr(store.os, "replace", fail_on_mp3)
    with pytest.raises(ReviewCopyFailed):
        store.copy_to_review(tmp_path, SIDE, "voice", wav, mp3, ["r"])
    monkeypatch.undo()
    rd = store.review_dir(tmp_path, SIDE)
    names = sorted(p.name for p in rd.iterdir()) if rd.exists() else []
    assert not [n for n in names if store.TMP_MARKER in n]
    assert "voice.mp3" not in names
    assert "voice.review.json" not in names  # written last, so the Stem is not listed for review/publish


def test_copy_to_review_info_write_failure_raises(tmp_path, monkeypatch):
    wav, mp3 = _srcs(tmp_path)
    real_replace = os.replace

    def fail_on_json(src, dst):
        if str(dst).endswith(".review.json"):
            raise OSError("nope")
        return real_replace(src, dst)

    monkeypatch.setattr(store.os, "replace", fail_on_json)
    with pytest.raises(ReviewCopyFailed):
        store.copy_to_review(tmp_path, SIDE, "voice", wav, mp3, ["r"])
    monkeypatch.undo()
    assert not (store.review_dir(tmp_path, SIDE) / "voice.review.json").exists()
