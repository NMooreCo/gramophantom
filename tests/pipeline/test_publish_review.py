"""`pipeline.publish`: the manifest of `--require-review`, and that publishing is local only."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from pipeline import publish as publish_mod
from pipeline import review_gate as rg
from pipeline import store, versions
from pipeline.catalog_runner import PublishResult

SIDE = "side-a"


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def make_world(tmp_path: Path, side: str = SIDE):
    """A Side with five stems: voice and band published by the scorer, cornet withheld, piano rejected
    earlier, tuba published. Voice and band also have a restored rendering. Call again with another
    `side` to add a second Side under the same pipeline root."""
    root = tmp_path / "pipeline"
    work = store.work_dir(root, side)
    work.mkdir(parents=True)
    state = store.SideState(side=side, original_sha256="0" * 64, source_url="https://example.invalid/a", finished=True)
    statuses = {"voice": "published", "band": "published", "instrument-cornet": "withheld", "instrument-piano": "rejected", "instrument-tuba": "published"}
    for kind, status in statuses.items():
        files = {}
        for fmt in ("wav", "mp3"):
            data = f"{kind}-{fmt}-raw".encode()
            (work / f"{kind}.{fmt}").write_bytes(data)
            files[fmt] = store.StemFile(_sha(data), len(data))
        state.stems[kind] = store.StemState(
            kind=kind, status=status, reasons=["leak-below-threshold"] if status == "withheld" else [],
            quality={"scored": True, "leakDb": 20.0, "keptScore": None, "leakThreshold": 30.0, "keptThreshold": None},
            model="m", version="1", settings={"sharedGainDb": -3.0}, files=files,
        )
    rec = {}
    for kind in ("voice", "band"):
        (work / "versions" / "restored").mkdir(parents=True, exist_ok=True)
        info = {"gainDb": -1.5, "peakBeforeDbfs": 0.5, "wavPeakDbfs": -1.05, "mp3PeakDbfs": -1.2, "restore": {"version": 1}, "files": {}}
        for fmt in ("wav", "mp3"):
            data = f"{kind}-{fmt}-restored".encode()
            (work / "versions" / "restored" / f"{kind}.{fmt}").write_bytes(data)
            info["files"][fmt] = {"sha256": _sha(data), "bytes": len(data)}
        rec[kind] = {"restored": info}
    versions.save(root, side, rec)
    store.save_side_state(root, state)
    return root, state


def decide(*items):
    return {(s, k): rg.ReviewDecision(s, k, d, v, "", "2026-11-22T10:00:00Z") for s, k, d, v in items}


def test_only_approved_stems_are_in_the_manifest_in_the_chosen_version(tmp_path: Path) -> None:
    root, state = make_world(tmp_path)
    decisions = decide(
        (SIDE, "voice", "approve", "restored"),
        (SIDE, "band", "reject", "raw"),
        (SIDE, "instrument-cornet", "approve", "raw"),  # the scorer withheld it: the owner's override
        (SIDE, "instrument-piano", "approve", "raw"),   # rejected earlier, approved now
    )
    manifest, errors, problems = publish_mod.build_reviewed_manifest([state], decisions, root, tmp_path)
    assert errors == [] and problems == []
    got = {(f["kind"], f["format"]): f for f in manifest["files"]}
    assert {k for k, _ in got} == {"voice", "instrument-cornet", "instrument-piano"}  # no band, no undecided tuba
    assert got[("voice", "wav")]["path"] == f"pipeline/work/{SIDE}/versions/restored/voice.wav"
    assert got[("voice", "wav")]["settings"]["audioVersion"] == "restored"
    assert got[("voice", "wav")]["settings"]["masterGainDb"] == -1.5
    assert got[("instrument-cornet", "mp3")]["path"] == f"pipeline/work/{SIDE}/instrument-cornet.mp3"
    for f in manifest["files"]:
        assert f["status"] == "published" and f["quality"]["ownerApproved"] is True
        disk = (tmp_path / f["path"]).read_bytes()
        assert f["sha256"] == _sha(disk) and f["bytes"] == len(disk)
    assert got[("instrument-cornet", "wav")]["quality"]["scorerStatus"] == "withheld"
    assert got[("instrument-cornet", "wav")]["quality"]["scorerReasons"] == ["leak-below-threshold"]


def test_an_approval_of_a_missing_version_is_not_published(tmp_path: Path) -> None:
    root, state = make_world(tmp_path)
    decisions = decide((SIDE, "instrument-tuba", "approve", "restored"))
    manifest, errors, problems = publish_mod.build_reviewed_manifest([state], decisions, root, tmp_path)
    assert manifest["files"] == []
    assert [(p.kind, p.reason) for p in problems] == [("instrument-tuba", rg.VERSION_MISSING)]


def test_a_changed_file_is_left_out_not_published(tmp_path: Path) -> None:
    root, state = make_world(tmp_path)
    (store.work_dir(root, SIDE) / "voice.wav").write_bytes(b"changed after it was reviewed")
    manifest, errors, _ = publish_mod.build_reviewed_manifest([state], decide((SIDE, "voice", "approve", "raw")), root, tmp_path)
    assert manifest["files"] == [] and errors == [(SIDE, publish_mod.ERR_CHANGED)]


class FakeRunner:
    def __init__(self) -> None:
        self.manifests: list[str] = []

    def publish(self, path: str) -> PublishResult:
        self.manifests.append(path)
        return PublishResult(accepted=len(json.loads(Path(path).read_text(encoding="utf-8"))["files"]), exit_code=0)


def fake_settings(tmp_path: Path):
    from tests.pipeline.night_env import Env

    return Env(tmp_path / "env").settings


def test_publish_with_require_review_reads_the_decisions_file(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    rg.record_decision(root / "review" / "decisions.json", rg.ReviewDecision(SIDE, "voice", "approve", "raw", "good"))
    runner = FakeRunner()
    lines: list[str] = []
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lines.append)
    assert code == 0 and len(runner.manifests) == 1
    sent = json.loads(Path(runner.manifests[0]).read_text(encoding="utf-8"))
    assert {f["kind"] for f in sent["files"]} == {"voice"}
    # a review run leaves the Side_State alone
    assert store.load_side_state(root, SIDE).confirmed is False


def test_publish_with_no_decisions_publishes_nothing_in_review_mode(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    runner = FakeRunner()
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lambda _l: None)
    assert code == 0 and runner.manifests == []


def test_a_damaged_decisions_file_stops_the_review_publish(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    (root / "review").mkdir(exist_ok=True)
    (root / "review" / "decisions.json").write_text("{broken", encoding="utf-8")
    runner = FakeRunner()
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lambda _l: None)
    assert code == 3 and runner.manifests == []


def test_the_publish_runner_is_always_local(tmp_path: Path, monkeypatch) -> None:
    root, _ = make_world(tmp_path)
    rg.record_decision(root / "review" / "decisions.json", rg.ReviewDecision(SIDE, "voice", "approve", "raw"))
    seen: dict = {}

    class Spy(FakeRunner):
        def __init__(self, npm, **kw) -> None:
            super().__init__()
            seen.update(kw)

    monkeypatch.setattr(publish_mod, "Runner", Spy)
    publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, out=lambda _l: None)
    assert seen.get("remote") is False
    assert "--remote" not in publish_mod.USAGE


def test_there_is_no_remote_flag_anywhere_in_the_new_commands() -> None:
    from pipeline import remaster

    for mod in (publish_mod, remaster):
        src = Path(mod.__file__).read_text(encoding="utf-8")
        assert 'add_argument("--remote"' not in src


# --- `--side`: a one-record (or few-record) reviewed publish -----------------------------------------

SIDE_B = "side-b"
SIDE_C = "side-c"


def approve_voice_everywhere(root: Path, *sides: str) -> None:
    for s in sides:
        rg.record_decision(root / "review" / "decisions.json", rg.ReviewDecision(s, "voice", "approve", "raw", "good"))


def sent_sides(runner: FakeRunner) -> set[str]:
    sent = json.loads(Path(runner.manifests[0]).read_text(encoding="utf-8"))
    return {f["side"] for f in sent["files"]}


def test_side_limits_the_manifest_to_that_side_and_ignores_the_others_silently(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    make_world(tmp_path, SIDE_B)
    approve_voice_everywhere(root, SIDE, SIDE_B)
    # side-b's file changed after review: if it were looked at it would be reported as left out
    (store.work_dir(root, SIDE_B) / "voice.wav").write_bytes(b"changed")
    runner, lines = FakeRunner(), []
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lines.append, sides=[SIDE])
    assert code == 0 and len(runner.manifests) == 1
    assert sent_sides(runner) == {SIDE}
    assert not any(SIDE_B in line for line in lines)  # not published, not reported as left out


def test_two_side_flags_publish_both_sides_and_not_a_third(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    make_world(tmp_path, SIDE_B)
    make_world(tmp_path, SIDE_C)
    approve_voice_everywhere(root, SIDE, SIDE_B, SIDE_C)
    runner = FakeRunner()
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lambda _l: None, sides=[SIDE_B, SIDE, SIDE_B])
    assert code == 0 and sent_sides(runner) == {SIDE, SIDE_B}


def test_side_flags_are_parsed_from_the_command_line(tmp_path: Path, monkeypatch) -> None:
    seen: dict = {}

    def fake_publish_local(settings, **kw):
        seen.update(kw)
        return 0

    monkeypatch.setattr(publish_mod.settings_mod, "load", lambda _p: object())
    monkeypatch.setattr(publish_mod, "publish_local", fake_publish_local)
    assert publish_mod.main(["--require-review", "--side", "a", "--side", "b"]) == 0
    assert seen["sides"] == ["a", "b"] and seen["require_review"] is True


def test_side_without_require_review_is_exit_3_and_nothing_runs(tmp_path: Path, monkeypatch, capsys) -> None:
    root, _ = make_world(tmp_path)
    called: list = []
    monkeypatch.setattr(publish_mod, "Runner", lambda *a, **k: called.append("runner"))
    assert publish_mod.main(["--side", SIDE]) == 3
    err = capsys.readouterr().err
    assert "--side needs --require-review" in err
    # the same refusal from the function itself, with a runner that must not be called
    runner = FakeRunner()
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=False, root=root, runner=runner, out=lambda _l: None, sides=[SIDE])
    assert code == 3 and runner.manifests == [] and called == []
    assert store.load_side_state(root, SIDE).confirmed is False


def test_an_unknown_side_is_exit_3_and_the_runner_is_never_called(tmp_path: Path, capsys) -> None:
    root, _ = make_world(tmp_path)
    approve_voice_everywhere(root, SIDE)
    for bad in (["no-such-side"], [SIDE, "no-such-side"], ["../escape"], [""]):
        runner = FakeRunner()
        code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lambda _l: None, sides=bad)
        assert code == 3 and runner.manifests == [], bad
    assert "unknown side" in capsys.readouterr().err
    assert not (root / "runs").exists() or not list((root / "runs").rglob("*.manifest.json"))


def test_without_side_every_side_is_still_considered(tmp_path: Path) -> None:
    root, _ = make_world(tmp_path)
    make_world(tmp_path, SIDE_B)
    approve_voice_everywhere(root, SIDE, SIDE_B)
    runner = FakeRunner()
    code = publish_mod.publish_local(fake_settings(tmp_path), require_review=True, root=root, runner=runner, out=lambda _l: None)
    assert code == 0 and sent_sides(runner) == {SIDE, SIDE_B}
    assert "--side" in publish_mod.USAGE and "--remote" not in publish_mod.USAGE
