"""Tests for pipeline/decisions.py (Requirement 12)."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from pipeline import decisions as D
from pipeline import manifest_out
from pipeline.store import (
    SideState,
    StemFile,
    StemState,
    copy_to_review,
    load_side_state,
    review_dir,
    save_side_state,
    sha256_file,
    state_path,
    work_dir,
)

SIDE = "side-a"
OTHER = "side-b"


# ---- helpers ----


def _write_stem_files(pipe: Path, side: str, kind: str) -> dict:
    wd = work_dir(pipe, side)
    wd.mkdir(parents=True, exist_ok=True)
    files = {}
    for fmt in ("wav", "mp3"):
        p = wd / f"{kind}.{fmt}"
        p.write_bytes(f"{side}/{kind}/{fmt}".encode())
        files[fmt] = StemFile(sha256=sha256_file(p), bytes=p.stat().st_size)
    return files


def _make_side(pipe: Path, side: str, kinds_status: dict) -> SideState:
    state = SideState(side=side, original_sha256="ab" * 32, source_url="https://example.test/x")
    state.finished = True
    state.duration_sec = 1.0
    for kind, status in kinds_status.items():
        files = _write_stem_files(pipe, side, kind)
        state.stems[kind] = StemState(
            kind=kind,
            status=status,
            reasons=["leak-too-high"] if status == "withheld" else [],
            quality={
                "scored": True,
                "leakDb": -35.0,
                "keptScore": 0.8,
                "leakThreshold": -40.0,
                "keptThreshold": 0.9,
            },
            model="model-x",
            version="1.2",
            settings={"k": 3},
            files=files,
        )
        if status == "withheld":
            wd = work_dir(pipe, side)
            copy_to_review(
                pipe, side, kind, wd / f"{kind}.wav", wd / f"{kind}.mp3",
                ["leak-too-high"], -35.0, 0.8,
            )
    save_side_state(pipe, state)
    return state


def _write_decisions(path: Path, items, fmt: str = D.DECISIONS_FORMAT) -> None:
    path.write_text(json.dumps({"format": fmt, "decisions": items}), encoding="utf-8")


def _dec(side, stem, decision, **extra):
    return {"side": side, "stem": stem, "decision": decision, **extra}


def _manifest(pipe: Path, states):
    return manifest_out.build(states, pipe.parent)


def _review_files(pipe: Path):
    base = pipe / "review"
    if not base.exists():
        return []
    return sorted(str(p.relative_to(base)) for p in base.rglob("*") if p.is_file())


@pytest.fixture
def pipe(tmp_path: Path) -> Path:
    p = tmp_path / "pipeline"
    p.mkdir()
    return p


@pytest.fixture
def dpath(pipe: Path) -> Path:
    return pipe / "review" / "decisions.json"


# ---- read ----


def test_missing_file_is_no_decisions_and_no_problem(dpath):
    r = D.read(dpath)
    assert r.entries == () and r.problem is None


def test_not_json_is_invalid(dpath):
    dpath.parent.mkdir(parents=True)
    dpath.write_text("{nope", encoding="utf-8")
    assert D.read(dpath).problem == D.INVALID


def test_unknown_format_is_invalid(dpath):
    dpath.parent.mkdir(parents=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "approve")], fmt="other/9")
    assert D.read(dpath).problem == D.INVALID


@pytest.mark.parametrize(
    "bad",
    [
        "not-an-object",
        {"side": SIDE, "stem": "voice"},
        {"side": SIDE, "stem": "voice", "decision": "maybe"},
        {"side": 1, "stem": "voice", "decision": "approve"},
        {"side": SIDE, "stem": None, "decision": "approve"},
        {"side": SIDE, "stem": "voice", "decision": "approve", "note": 5},
    ],
)
def test_malformed_entry_refuses_whole_file_and_applies_nothing(pipe, dpath, bad):
    state = _make_side(pipe, SIDE, {"voice": "withheld"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "approve"), bad])
    r = D.read(dpath)
    assert r.problem == D.INVALID and r.entries == ()
    before = state_path(pipe, SIDE).read_bytes()
    out = D.apply(r, [state], pipe)
    assert out.applied == []
    assert out.problems == [D.DecisionProblem(None, None, D.INVALID)]
    assert state.stems["voice"].status == "withheld"
    assert state_path(pipe, SIDE).read_bytes() == before


def test_string_note_accepted_and_identical_duplicates_count_once(dpath):
    dpath.parent.mkdir(parents=True)
    _write_decisions(
        dpath,
        [_dec(SIDE, "voice", "approve", note="ok"), _dec(SIDE, "voice", "approve")],
    )
    r = D.read(dpath)
    assert r.problem is None and r.entries == (D.Decision(SIDE, "voice", "approve"),)


# ---- approve ----


def test_approve_publishes_keeps_metadata_and_review_until_finalize(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld"})
    stem = state.stems["voice"]
    keep = (dict(stem.quality), stem.model, stem.version, dict(stem.settings))
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "approve")])

    before = _manifest(pipe, [state])
    assert before["files"][0]["path"].startswith(f"pipeline/review/{SIDE}/")

    out = D.apply(D.read(dpath), [state], pipe)
    assert out.applied == [D.Decision(SIDE, "voice", "approve")] and out.problems == []
    assert out.changed_sides == [SIDE]
    assert stem.status == "published"
    assert (stem.quality, stem.model, stem.version, stem.settings) == keep
    assert load_side_state(pipe, SIDE).stems["voice"].status == "published"

    # review files remain until finalize
    assert (review_dir(pipe, SIDE) / "voice.wav").is_file()

    manifest = _manifest(pipe, [state])
    assert {f["status"] for f in manifest["files"]} == {"published"}
    assert all(f["path"].startswith(f"pipeline/work/{SIDE}/") for f in manifest["files"])
    manifest_out.write(manifest, pipe / "manifest.json")

    removed = D.finalize(out, pipe)
    assert len(removed) == 3
    assert not review_dir(pipe, SIDE).exists()
    # work files still back the manifest
    assert _manifest(pipe, [state]) == manifest


# ---- reject ----


def test_reject_remembered_deleted_at_finalize_not_listed_not_requeued(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld", "band": "published"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "reject")])
    out = D.apply(D.read(dpath), [state], pipe)
    assert state.stems["voice"].status == "rejected"
    assert load_side_state(pipe, SIDE).rejected == ["voice"]
    assert (review_dir(pipe, SIDE) / "voice.wav").is_file()

    manifest = _manifest(pipe, [state])
    manifest_out.write(manifest, pipe / "manifest.json")
    D.finalize(out, pipe)
    assert _review_files(pipe) == ["decisions.json"]

    later = _manifest(pipe, [load_side_state(pipe, SIDE)])
    assert {f["kind"] for f in later["files"]} == {"band"}
    # a repeat run finds nothing withheld to decide, so nothing is re-queued
    reloaded = load_side_state(pipe, SIDE)
    out2 = D.apply(D.read(dpath), [reloaded], pipe)
    assert out2.applied == [] and out2.problems[0].reason == D.NOT_WITHHELD
    assert reloaded.stems["voice"].status == "rejected"


# ---- no decision / ignored ----


def test_no_decision_leaves_stem_and_files(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld", "band": "withheld"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "approve")])
    out = D.apply(D.read(dpath), [state], pipe)
    D.finalize(out, pipe)
    assert state.stems["band"].status == "withheld"
    assert (review_dir(pipe, SIDE) / "band.wav").is_file()
    assert (review_dir(pipe, SIDE) / "band.review.json").is_file()
    assert not (review_dir(pipe, SIDE) / "voice.wav").exists()


def test_unknown_side_unknown_stem_not_withheld_ignored_others_applied(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld", "band": "published"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(
        dpath,
        [
            _dec("ghost", "voice", "approve"),
            _dec(SIDE, "ghost", "approve"),
            _dec(SIDE, "band", "reject"),
            _dec(SIDE, "voice", "reject"),
        ],
    )
    out = D.apply(D.read(dpath), {SIDE: state}, pipe)
    reasons = {(p.side, p.stem): p.reason for p in out.problems}
    assert reasons == {
        ("ghost", "voice"): D.UNKNOWN_SIDE,
        (SIDE, "ghost"): D.UNKNOWN_STEM,
        (SIDE, "band"): D.NOT_WITHHELD,
    }
    assert out.applied == [D.Decision(SIDE, "voice", "reject")]
    assert state.stems["band"].status == "published"
    assert state.stems["voice"].status == "rejected"


def test_conflicting_decisions_apply_none(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld", "band": "withheld"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(
        dpath,
        [
            _dec(SIDE, "voice", "approve"),
            _dec(SIDE, "voice", "reject"),
            _dec(SIDE, "band", "approve"),
        ],
    )
    before_voice = (review_dir(pipe, SIDE) / "voice.wav").read_bytes()
    out = D.apply(D.read(dpath), [state], pipe)
    assert state.stems["voice"].status == "withheld"
    assert state.stems["band"].status == "published"
    assert [p.reason for p in out.problems] == [D.CONFLICTING]
    D.finalize(out, pipe)
    assert (review_dir(pipe, SIDE) / "voice.wav").read_bytes() == before_voice


# ---- idempotence and read-only ----


def test_applying_same_file_twice_changes_nothing(pipe, dpath):
    states = [
        _make_side(pipe, SIDE, {"voice": "withheld", "band": "withheld"}),
        _make_side(pipe, OTHER, {"voice": "withheld"}),
    ]
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(
        dpath,
        [_dec(SIDE, "voice", "approve"), _dec(SIDE, "band", "reject"), _dec(OTHER, "voice", "approve")],
    )
    out = D.apply(D.read(dpath), states, pipe)
    manifest = _manifest(pipe, states)
    manifest_out.write(manifest, pipe / "manifest.json")
    D.finalize(out, pipe)

    snap_state = {s: state_path(pipe, s).read_bytes() for s in (SIDE, OTHER)}
    snap_review = _review_files(pipe)
    snap_manifest = (pipe / "manifest.json").read_bytes()

    reloaded = [load_side_state(pipe, s) for s in (SIDE, OTHER)]
    out2 = D.apply(D.read(dpath), reloaded, pipe)
    assert out2.applied == [] and out2.changed_sides == [] and out2.pending_review_deletes == []
    assert {p.reason for p in out2.problems} == {D.NOT_WITHHELD}
    assert D.finalize(out2, pipe) == []

    assert {s: state_path(pipe, s).read_bytes() for s in (SIDE, OTHER)} == snap_state
    assert _review_files(pipe) == snap_review
    manifest2 = _manifest(pipe, reloaded)
    manifest_out.write(manifest2, pipe / "manifest.json")
    assert (pipe / "manifest.json").read_bytes() == snap_manifest


def test_finalize_twice_is_safe(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "reject")])
    out = D.apply(D.read(dpath), [state], pipe)
    assert len(D.finalize(out, pipe)) == 3
    assert D.finalize(out, pipe) == []


def test_module_never_writes_decisions_file(pipe, dpath):
    state = _make_side(pipe, SIDE, {"voice": "withheld", "band": "withheld"})
    dpath.parent.mkdir(parents=True, exist_ok=True)
    _write_decisions(dpath, [_dec(SIDE, "voice", "approve"), _dec(SIDE, "band", "reject")])
    os.utime(dpath, (1_000_000_000, 1_000_000_000))
    data, mtime = dpath.read_bytes(), dpath.stat().st_mtime_ns
    out = D.apply(D.read(dpath), [state], pipe)
    D.finalize(out, pipe)
    D.apply(D.read(dpath), [load_side_state(pipe, SIDE)], pipe)
    assert dpath.read_bytes() == data
    assert dpath.stat().st_mtime_ns == mtime
