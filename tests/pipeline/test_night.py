"""Orchestration tests for `pipeline.night` (task 3.21; requirements 1, 3, 4,
13, 14, 15). Every collaborator is a fake: no npm, no model, no network, no
ffmpeg. See `night_env.py` for the tmp layout."""

from __future__ import annotations

import dataclasses
import json
import shutil
from pathlib import Path

import pytest

from pipeline import audio_io, lock as lock_mod, night, sam_client
from pipeline import screen as screen_mod
from pipeline import settings as settings_mod
from pipeline.catalog_runner import PublishResult, RefusedFile
from pipeline.sam_client import SamWorkerError

from .fakes import FakeCatalogRunner, FakeScores, FakeSeparator, FakeTranscriber, Segment
from .night_env import (
    PLACEHOLDER_TERM, RUNS_DATE, SENTINEL, TERM_CATEGORY, TRANSCRIPT_TEXT,
    Crash, Env, copy_encoder, go, names,
)

LOW = FakeScores(leak_db=10.0, kept=0.1)
CORE = {"voice", "band", "clean", "dust"}


def kinds(manifest: dict) -> set[str]:
    return {f["kind"] for f in manifest["files"]}


def write_lock(env: Env, pid: int) -> bytes:
    env.lock_path.write_text(json.dumps({"pid": pid, "started": "2026-01-01T00:00:00Z"}) + "\n")
    return env.lock_path.read_bytes()


@pytest.fixture
def env(tmp_path: Path) -> Env:
    return Env(tmp_path)


# ---------------------------------------------------------------- exit codes


def test_exit_0_on_success_and_published_side_is_skipped_when_unchanged(env: Env) -> None:
    assert go(env) == 0
    rep = env.report()
    assert rep["exitCode"] == 0 and rep["stopped"] is None and rep["failed"] == []
    assert rep["processed"] == [{"side": "side-a", "work": "separate"}]
    assert rep["publish"]["ran"] is True and rep["publish"]["skipped"] is False
    m = env.manifest(rep)
    assert CORE <= kinds(m)
    assert {f["format"] for f in m["files"]} == {"wav", "mp3"}
    assert all(f["path"] == f"pipeline/work/side-a/{f['kind']}.{f['format']}" for f in m["files"])
    assert env.separator.sides == ["side-a"]  # the Side id reaches the instruments call (seeds the draws)
    assert env.state("side-a")["confirmed"] is True
    assert not env.lock_path.exists()

    env.fresh()
    assert go(env) == 0
    again = env.report()
    assert again["processed"] == [] and again["publish"]["skipped"] is True
    assert env.separator.calls == [] and env.scorer.calls == []


def test_exit_1_when_publish_refuses_a_file_then_next_run_sends_the_side_again(env: Env) -> None:
    refused = PublishResult(refused=[RefusedFile("side-a", "band", "checksum-mismatch")], exit_code=1)
    assert go(env, publish=[refused]) == 1
    rep = env.report()
    assert rep["exitCode"] == 1
    assert rep["publish"]["refused"] == [{"side": "side-a", "kind": "band", "reason": "checksum-mismatch"}]
    assert {"side": "side-a", "error": "checksum-mismatch", "detail": "kind band"} in rep["failed"]
    assert env.state("side-a")["confirmed"] is False
    first = names(env.manifest(rep))

    env.fresh()
    assert go(env) == 0
    rep2 = env.report()
    assert rep2["sequence"] == 2 and names(env.manifest(rep2)) == first
    assert env.separator.calls == [] and env.scorer.calls == []
    assert env.state("side-a")["confirmed"] is True


def test_exit_1_when_the_whole_manifest_is_refused(env: Env) -> None:
    assert go(env, publish=[PublishResult(manifest_refused="bad-format", exit_code=1)]) == 1
    assert env.report()["publish"]["manifestRefused"] == "bad-format"
    assert env.state("side-a")["confirmed"] is False


@pytest.mark.parametrize("how", ["false", "raises"])
def test_exit_1_when_the_queue_fails(env: Env, how: str) -> None:
    class Boom(FakeCatalogRunner):
        def queue(self) -> bool:
            raise OSError("npm gone")

    runner = FakeCatalogRunner(queue_ok=False) if how == "false" else Boom()
    assert go(env, runner=runner) == 1
    rep = env.report()
    assert rep["exitCode"] == 1 and rep["stopped"]["error"] == "queue-failed"
    assert env.separator.calls == [] and rep["publish"]["ran"] is False
    assert not env.lock_path.exists()


@pytest.mark.parametrize(
    "text, code",
    [(None, "queue-missing"), ("{not json", "queue-invalid-json"),
     ('{"format": "other/1"}', "queue-unknown-format"),
     ('{"format": "gramophantom-queue/1", "separate": [{"side": "Bad Id"}], "transcripts": []}', "queue-invalid")],
)
def test_exit_1_when_the_queue_file_is_bad(env: Env, text: str | None, code: str) -> None:
    q = env.root / "queue.json"
    if text is None:
        q.unlink()
    else:
        q.write_text(text, encoding="utf-8")
    assert go(env) == 1
    rep = env.report()
    assert rep["stopped"]["error"] == code and rep["exitCode"] == 1
    assert env.separator.calls == []


def test_exit_2_with_a_live_lock_leaves_it_untouched_and_writes_no_report(env: Env) -> None:
    before = write_lock(env, 4242)
    env.probe.running.add(4242)
    loaded: list[str] = []
    code = go(env, settings=None, load_settings=lambda p: loaded.append("x") or env.settings)
    assert code == 2
    assert env.lock_path.read_bytes() == before
    assert not (env.root / "runs").exists()
    assert loaded == [] and env.runners == [] and env.decode_calls == []


def test_stale_lock_is_replaced_and_its_pid_is_in_the_report(env: Env) -> None:
    write_lock(env, 4242)  # the probe says 4242 is not running
    assert go(env) == 0
    rep = env.report()
    assert rep["staleLockReplaced"] is True and rep["replacedStalePid"] == 4242
    assert not env.lock_path.exists()
    env.fresh()
    go(env)
    clean = env.report()
    assert clean["staleLockReplaced"] is False and clean["replacedStalePid"] is None


def test_exit_3_for_gpu_failure(env: Env) -> None:
    assert go(env, gpu_available=lambda: False) == 3
    rep = env.report()
    assert rep["stopped"]["error"] == "gpu-unavailable" and rep["exitCode"] == 3
    assert env.runners == [] and env.separator.calls == [] and not env.lock_path.exists()

    def boom() -> bool:
        raise RuntimeError("no cuda")

    assert go(env, gpu_available=boom) == 3


def test_exit_3_for_bad_settings_names_the_key_not_the_value(env: Env, capsys) -> None:
    assert go(env, settings=None, settings_path=str(env.base / "missing-settings.json")) == 3
    rep = env.report()
    assert rep["stopped"]["error"] == "settings-invalid" and rep["exitCode"] == 3
    assert "missing-settings" not in json.dumps(rep)
    assert "settingsFile" in capsys.readouterr().err
    assert env.runners == [] and not env.lock_path.exists()

    def bad(path):
        raise settings_mod.SettingsError(("chunkSec",))

    assert go(env, settings=None, load_settings=bad) == 3
    assert env.report()["stopped"]["detail"] == "keys: chunkSec"


def test_exit_3_for_a_bad_catalog_file(env: Env) -> None:
    env.catalog_path.write_text("{}", encoding="utf-8")
    assert go(env) == 3
    assert env.report()["stopped"]["error"] == "catalog-file-invalid"
    assert not env.lock_path.exists()


@pytest.mark.parametrize("argv", [["--nope"], ["--settings"], ["--remote=1"], ["--rem"], ["extra"], ["--settings", "a", "b"]])
def test_main_exit_3_for_bad_arguments_before_the_lock(monkeypatch, capsys, argv) -> None:
    monkeypatch.setattr(night, "run", lambda **kw: pytest.fail("run must not start"))
    assert night.main(argv) == 3
    assert "usage" in capsys.readouterr().err


def test_remote_comes_only_from_the_flag(monkeypatch) -> None:
    seen: list[dict] = []
    monkeypatch.setattr(night, "run", lambda **kw: seen.append(kw) or 0)
    monkeypatch.setenv("GRAMOPHANTOM_REMOTE", "1")
    monkeypatch.setenv("REMOTE", "true")
    assert night.main([]) == 0 and night.main(["--remote", "--settings", "s.json"]) == 0
    assert [k["remote"] for k in seen] == [False, True]
    assert seen[1]["settings_path"] == "s.json" and seen[0]["settings_path"] is None
    assert not any("remote" in f.name for f in dataclasses.fields(settings_mod.Settings))


def test_remote_argument_reaches_the_runner_only_when_requested(env: Env, monkeypatch) -> None:
    monkeypatch.setenv("GRAMOPHANTOM_REMOTE", "1")
    assert go(env, remote=False) == 0
    assert env.runners[-1].calls and all("--remote" not in c for c in env.runners[-1].calls)
    assert env.report()["remote"] is False

    env2 = Env(env.base / "again")
    assert go(env2, remote=True) == 0
    calls = env2.runners[-1].calls
    assert len(calls) == 2 and all(c[-1] == "--remote" for c in calls)
    assert env2.report()["remote"] is True


# ------------------------------------------------------------------ the lock


@pytest.mark.parametrize("case", ["success", "settings", "gpu", "queue", "bad-queue", "internal", "crash"])
def test_lock_is_deleted_at_the_end_in_every_case(env: Env, case: str) -> None:
    kw: dict = {}
    if case == "settings":
        kw = dict(settings=None, settings_path=str(env.base / "nope.json"))
    elif case == "gpu":
        kw = dict(gpu_available=lambda: False)
    elif case == "queue":
        kw = dict(runner=FakeCatalogRunner(queue_ok=False))
    elif case == "bad-queue":
        (env.root / "queue.json").write_text("nope")
    elif case == "internal":
        def explode(path):
            raise RuntimeError("boom")
        kw = dict(read_catalog=explode)
    elif case == "crash":
        class Dies(FakeSeparator):
            def voice(self, gained, *, vocal):
                raise Crash()
        kw = dict(separator=Dies(env.record))
    if case == "crash":
        with pytest.raises(Crash):
            go(env, **kw)
    else:
        code = go(env, **kw)
        assert code == {"success": 0, "internal": 1, "queue": 1, "bad-queue": 1}.get(case, 3)
        if case == "internal":
            assert env.report()["stopped"] == {"error": "internal-error", "detail": "RuntimeError"}
    assert not env.lock_path.exists()


def test_lock_held_by_another_pid_is_not_deleted(env: Env) -> None:
    def steal(path, probe):
        taken = lock_mod.acquire(path, probe)
        write_lock(env, 987654)
        return taken

    assert go(env, acquire_lock=steal) == 0
    assert json.loads(env.lock_path.read_text())["pid"] == 987654


# ------------------------------------------------------------- empty and bad


def test_empty_queue_writes_an_empty_report_with_exit_0(env: Env) -> None:
    env.write_queue([], [])
    assert go(env) == 0
    rep = env.report()
    for key in ("processed", "withheld", "failed", "decisionProblems", "decisionsApplied"):
        assert rep[key] == [], key
    assert rep["exitCode"] == 0 and rep["stopped"] is None
    assert rep["publish"]["ran"] is False and rep["publish"]["skipped"] is True
    assert {"side": None, "note": "publish-skipped-no-files"} in rep["notes"]
    assert env.decode_calls == []


def test_a_failing_side_is_recorded_and_the_next_side_still_processes(tmp_path: Path) -> None:
    e = Env(tmp_path, ("side-a", "side-b"))
    e.decode_fail.add("side-a")
    assert go(e) == 0
    rep = e.report()
    assert [f["side"] for f in rep["failed"]] == ["side-a"]
    assert rep["failed"][0]["error"] == audio_io.DECODE_FAILED
    assert rep["processed"] == [{"side": "side-b", "work": "separate"}]
    assert {f["side"] for f in e.manifest(rep)["files"]} == {"side-b"}


def test_side_not_in_catalog(tmp_path: Path) -> None:
    e = Env(tmp_path, ("ghost", "side-a"), catalog_sides=("side-a",))
    assert go(e) == 0
    rep = e.report()
    assert rep["failed"] == [{"side": "ghost", "error": "side-not-in-catalog"}]
    assert not (e.root / "work" / "ghost").exists()
    assert {f["side"] for f in e.manifest(rep)["files"]} == {"side-a"}


@pytest.mark.parametrize(
    "problem, code",
    [("checksum", "original-checksum-mismatch"), ("missing", "original-missing"), ("not-listed", "original-not-listed")],
)
def test_original_problems_make_no_output_for_that_side(tmp_path: Path, problem: str, code: str) -> None:
    e = Env(tmp_path, ("bad-side", "side-a"))
    if problem == "checksum":
        e.original_path("bad-side").write_bytes(b"changed bytes")
    elif problem == "missing":
        e.original_path("bad-side").unlink()
    else:
        del e.entries["bad-side"]
    assert go(e) == 0
    rep = e.report()
    assert {"side": "bad-side", "error": code} in rep["failed"]
    assert not (e.root / "work" / "bad-side").exists() and not (e.root / "review" / "bad-side").exists()
    assert {f["side"] for f in e.manifest(rep)["files"]} == {"side-a"}
    assert "bad-side" not in e.decode_calls
    if problem == "checksum":
        assert e.original_path("bad-side").read_bytes() == b"changed bytes", "an Original is never edited"


def test_a_changed_original_is_separated_again(env: Env) -> None:
    assert go(env) == 0
    env.fresh()
    env.set_original("side-a", b"a different transfer")
    assert go(env) == 0
    assert env.separator.calls and env.report()["processed"] == [{"side": "side-a", "work": "separate"}]
    assert env.state("side-a")["original"]["sha256"] == env.entries["side-a"][0]["sha256"]


# ---------------------------------------------------------------- step order


def test_step_order(env: Env, monkeypatch) -> None:
    events: list[str] = []
    env.write_queue(["side-a"], ["side-a"])
    env.segments = [Segment(0.0, 1.0, TRANSCRIPT_TEXT)]

    class Tr(FakeTranscriber):
        def transcribe(self, audio):
            events.append("screen")
            return super().transcribe(audio)

    class Sep(FakeSeparator):
        def band(self, gained, voice):
            events.append("separation")
            return super().band(gained, voice)

    class Rn(FakeCatalogRunner):
        def queue(self):
            events.append("queue")
            return super().queue()

        def publish(self, path):
            events.append("publish")
            assert Path(path).is_file() and not env.report_files(), "manifest first, report last"
            return super().publish(path)

    real_read = night.decisions_mod.read
    monkeypatch.setattr(night.decisions_mod, "read", lambda p: events.append("decisions") or real_read(p))

    def acquire(path, probe):
        events.append("lock")
        return lock_mod.acquire(path, probe)

    def load(path):
        events.append("settings")
        return env.settings

    def gpu():
        events.append("gpu")
        return True

    code = go(
        env, settings=None, load_settings=load, acquire_lock=acquire, gpu_available=gpu,
        runner=Rn(), transcriber=Tr(env.segments), separator=Sep(env.record),
    )
    assert code == 0
    order = ["lock", "settings", "gpu", "queue", "screen", "separation", "decisions", "publish"]
    firsts = [events.index(x) for x in order]
    assert firsts == sorted(firsts) and len(set(firsts)) == len(order), events
    assert env.report_files(), "report written after publish"


# ------------------------------------------------------------- crash safety


CRASH_POINTS = {
    # point: (separator calls of the re-run, restore calls, scorer used again)
    "voice": (["voice", "band", "instruments"], 1, True),
    "band": (["band", "instruments"], 1, True),
    "instruments": (["instruments"], 1, True),
    "restore": ([], 1, True),
    "encode": ([], 0, True),
    "score": ([], 0, True),
    "tempo": ([], 0, False),
}


class CrashingSeparator(FakeSeparator):
    def __init__(self, record, crash_at: str) -> None:
        super().__init__(record)
        self.crash_at = crash_at

    def voice(self, gained, *, vocal):
        if self.crash_at == "voice":
            raise Crash()
        return super().voice(gained, vocal=vocal)

    def band(self, gained, voice):
        if self.crash_at == "band":
            raise Crash()
        return super().band(gained, voice)

    def instruments(self, band, kinds, settings):
        if self.crash_at == "instruments":
            raise Crash()
        return super().instruments(band, kinds, settings)


@pytest.mark.parametrize("point", list(CRASH_POINTS))
def test_crash_then_rerun_reuses_finished_steps_and_publishes_the_same_files(tmp_path: Path, point: str) -> None:
    base = Env(tmp_path / "base")
    assert go(base) == 0
    expected = names(base.manifest(base.report()))

    e = Env(tmp_path / "run")
    restore_calls: list[int] = []

    crashing = [True]

    def restore(gained):
        restore_calls.append(1)
        if point == "restore" and crashing[0]:
            raise Crash()
        return night.default_restore(gained)

    def make_encoder(ffmpeg):
        n = [0]

        def encode(wav, mp3, tags):
            n[0] += 1
            if point == "encode" and n[0] == 3:
                raise Crash()
            copy_encoder(wav, mp3, tags)

        return encode

    class CrashScorer(type(e.scorer)):
        def score(self, kind, stem=None):
            if point == "score":
                raise Crash()
            return super().score(kind, stem)

    def analyse(*args):
        raise Crash()

    kw: dict = dict(restore=restore, make_encoder=make_encoder, separator=CrashingSeparator(e.record, point))
    if point == "score":
        kw["scorer"] = CrashScorer(e.scripted)
    if point == "tempo":
        kw["analyse_tempo"] = analyse
    with pytest.raises(Crash):
        go(e, **kw)
    # nothing half published: no publish call, no manifest, no report, no lock
    assert all("catalog:publish" not in c for r in e.runners for call in r.calls for c in call)
    assert not list(e.runs.glob("manifest*.json")) if e.runs.is_dir() else True
    assert e.report_files() == [] and not e.lock_path.exists()

    decode_before = len(e.decode_calls)
    restore_calls.clear()
    crashing[0] = False
    e.fresh()
    assert go(e, restore=restore) == 0
    calls, restores, scored = CRASH_POINTS[point]
    assert e.separator.calls == calls
    assert len(restore_calls) == restores
    assert bool(e.scorer.calls) is scored
    assert len(e.decode_calls) == decode_before, "the decode step was reused"
    assert e.tmp_files() == [], "temporary files are cleaned up"
    rep = e.report()
    assert rep["failed"] == [] and names(e.manifest(rep)) == expected


def test_crash_after_publish_and_before_the_state_update_sends_the_same_sides_again(env: Env) -> None:
    class PublishThenDie(FakeCatalogRunner):
        def publish(self, path):
            super().publish(path)
            raise Crash()

    with pytest.raises(Crash):
        go(env, runner=PublishThenDie())
    assert env.state("side-a")["confirmed"] is False
    assert env.report_files() == [] and (env.runs / "manifest.json").is_file()
    first = json.loads((env.runs / "manifest.json").read_text())

    env.fresh()
    assert go(env) == 0
    assert env.separator.calls == []
    rep = env.report()
    assert rep["sequence"] == 2 and names(env.manifest(rep)) == names(first)
    assert env.state("side-a")["confirmed"] is True


def test_stray_temp_files_are_removed_at_the_start_of_a_run(env: Env) -> None:
    strays = [env.root / "work" / "x.json.tmp-123", env.root / "review" / "y.wav.tmp-9", env.root / "runs" / "z.json.tmp-1"]
    for p in strays:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"half")
    assert go(env) == 0
    assert not any(p.exists() for p in strays) and env.tmp_files() == []


def test_an_encoder_killed_mid_write_leaves_no_temp_file_after_the_rerun(env: Env) -> None:
    def make_encoder(ffmpeg):
        def encode(wav, mp3, tags):
            mp3.write_bytes(b"partial")
            raise Crash()
        return encode

    with pytest.raises(Crash):
        go(env, make_encoder=make_encoder)
    assert env.tmp_files(), "the killed encoder left temporary files"
    env.fresh()
    assert go(env) == 0 and env.tmp_files() == []


def test_a_missing_or_changed_output_redoes_only_its_step(env: Env) -> None:
    assert go(env, publish=[PublishResult(manifest_refused="later", exit_code=1)]) == 1
    work = env.root / "work" / "side-a"

    env.fresh()
    (work / "band.wav").unlink()
    assert go(env, publish=[PublishResult(manifest_refused="later", exit_code=1)]) == 1
    assert env.separator.calls == [] and env.scorer.calls, "export and later steps were redone"
    assert (work / "band.wav").is_file()

    env.fresh()
    (work / "dust.mp3").write_bytes(b"changed")
    assert go(env, publish=[PublishResult(manifest_refused="later", exit_code=1)]) == 1
    assert env.separator.calls == [] and env.scorer.calls

    env.fresh()
    (work / "_tmp" / "band.npy").unlink()
    assert go(env) == 0
    assert "band" in env.separator.calls and "voice" not in env.separator.calls
    assert env.report()["failed"] == []


def test_manifest_file_changed_removes_that_side_and_rewrites_the_manifest(tmp_path: Path, monkeypatch) -> None:
    e = Env(tmp_path, ("side-a", "side-b"))
    real = night.decisions_mod.finalize

    def tamper(outcome, root):
        (e.root / "work" / "side-a" / "band.mp3").write_bytes(b"changed after the manifest")
        return real(outcome, root)

    monkeypatch.setattr(night.decisions_mod, "finalize", tamper)
    published: list[dict] = []

    class Rn(FakeCatalogRunner):
        def publish(self, path):
            published.append(json.loads(Path(path).read_text()))
            return super().publish(path)

    assert go(e, runner=Rn()) == 0
    rep = e.report()
    assert {"side": "side-a", "error": "manifest-file-changed"} in rep["failed"]
    assert {f["side"] for f in published[0]["files"]} == {"side-b"}
    assert {f["side"] for f in e.manifest(rep)["files"]} == {"side-b"}
    assert not list(e.runs.glob("*.tmp-*"))
    assert e.state("side-a")["confirmed"] is False and e.state("side-b")["confirmed"] is True


def test_when_every_side_changed_no_manifest_is_left_and_nothing_is_published(env: Env, monkeypatch) -> None:
    real = night.decisions_mod.finalize

    def tamper(outcome, root):
        (env.root / "work" / "side-a" / "voice.wav").write_bytes(b"changed")
        return real(outcome, root)

    monkeypatch.setattr(night.decisions_mod, "finalize", tamper)
    assert go(env) == 0
    rep = env.report()
    assert rep["publish"]["ran"] is False and rep["publish"]["skipped"] is True
    assert not list(env.runs.glob("manifest*.json"))
    assert all("catalog:publish" not in c for call in env.runners[-1].calls for c in call)


# ------------------------------------------------------------------ Sam, etc


def test_sam_worker_failure_fails_only_the_instruments(env: Env) -> None:
    class SamDown(FakeSeparator):
        def instruments(self, band, kinds, settings):
            self.calls.append("instruments")
            raise SamWorkerError("exit 1: out of memory")

    assert go(env, separator=SamDown(env.record)) == 0
    rep = env.report()
    assert {"side": "side-a", "error": sam_client.SAM_WORKER_FAILED, "detail": "exit 1: out of memory"} in rep["failed"]
    m = env.manifest(rep)
    assert kinds(m) == CORE
    assert not any(k.startswith("instrument-") for k in kinds(m))
    assert rep["publish"]["ran"] is True
    # the instruments are recorded as withheld with no files, and the Side is not fully confirmed
    wanted = {f"instrument-{k}" for k in env.instrument_kinds}
    assert {w["stem"] for w in rep["withheld"]} == wanted
    assert all(w["reason"] == sam_client.SAM_WORKER_FAILED for w in rep["withheld"])
    st = env.state("side-a")
    for k in wanted:
        assert st["stems"][k]["status"] == "withheld" and st["stems"][k]["files"] == {}
        assert st["stems"][k]["reasons"] == [sam_client.SAM_WORKER_FAILED]
    assert "instruments" not in st["steps"]
    assert st["confirmed"] is False and all(st["stems"][k]["confirmed"] for k in CORE)


def test_sam_worker_failure_is_retried_next_night_with_only_the_instruments(env: Env) -> None:
    class SamDown(FakeSeparator):
        def instruments(self, band, kinds, settings, side=None):
            self.calls.append("instruments")
            raise SamWorkerError("timeout")

    assert go(env, separator=SamDown(env.record)) == 0
    core_names = names(env.manifest(env.report()))

    # second night: Sam works again; only the instruments step and what depends on it run
    env.fresh()
    assert go(env) == 0
    assert env.separator.calls == ["instruments"]
    rep = env.report()
    assert rep["failed"] == [] and rep["withheld"] == []
    assert rep["processed"] == [{"side": "side-a", "work": "separate"}]
    m = env.manifest(rep)
    assert kinds(m) == {f"instrument-{k}" for k in env.instrument_kinds}  # core stems are not sent again
    assert not set(names(m)) & set(core_names)
    assert not set(env.scorer.calls) & CORE  # core stems keep their earlier scores
    st = env.state("side-a")
    assert st["confirmed"] is True and st["steps"]["instruments"]["done"] is True
    for k in env.instrument_kinds:
        s = st["stems"][f"instrument-{k}"]
        assert s["status"] == "published" and set(s["files"]) == {"wav", "mp3"} and s["confirmed"] is True

    # third night: nothing to do
    env.fresh()
    assert go(env) == 0
    rep3 = env.report()
    assert rep3["processed"] == [] and rep3["publish"]["skipped"] is True
    assert env.separator.calls == [] and env.scorer.calls == []


def test_instrumental_side_without_personnel_sends_no_instrument_request(tmp_path: Path) -> None:
    e = Env(tmp_path, vocal=False, instruments=False)
    assert go(e) == 0
    assert "instruments" not in e.separator.calls
    assert kinds(e.manifest(e.report())) == {"band", "clean", "dust"}


def test_non_vocal_band_is_published_unscored_with_a_note_and_instruments_are_still_scored(tmp_path: Path) -> None:
    e = Env(tmp_path, vocal=False)
    inst = f"instrument-{e.instrument_kinds[0]}"
    e.scripted = {inst: LOW, "band": LOW}  # the band script must never matter
    e.fresh()
    assert go(e) == 0
    assert "band" not in e.scorer.calls and inst in e.scorer.calls
    stems = e.state("side-a")["stems"]
    assert stems["band"]["status"] == "published"
    assert stems["band"]["quality"] == {"scored": False} and stems["band"]["reasons"] == []
    assert stems[inst]["status"] == "withheld" and stems[inst]["quality"]["scored"] is True
    assert "band-is-clean-record" in e.state("side-a")["notes"]
    rep = e.report()
    assert {"side": "side-a", "note": "band-is-clean-record"} in rep["notes"]
    assert "band" in kinds(e.manifest(rep))


def test_vocal_band_below_threshold_is_still_withheld_and_has_no_clean_record_note(tmp_path: Path) -> None:
    e = Env(tmp_path, scripted={"band": LOW})
    assert go(e) == 0
    assert "band" in e.scorer.calls
    assert e.state("side-a")["stems"]["band"]["status"] == "withheld"
    assert "band-is-clean-record" not in e.state("side-a")["notes"]


# ------------------------------------------------------------ decisions order


def test_decisions_apply_then_manifest_then_finalize(tmp_path: Path, monkeypatch) -> None:
    e = Env(tmp_path, scripted={"band": LOW})
    assert go(e) == 0
    rep1 = e.report()
    assert {"side": "side-a", "stem": "band"}.items() <= rep1["withheld"][0].items()
    assert rep1["withheld"][0]["reason"]
    m1 = e.manifest(rep1)
    band = [f for f in m1["files"] if f["kind"] == "band"]
    assert band and all(f["status"] == "withheld" and f["path"].startswith("pipeline/review/side-a/") for f in band)
    review = e.root / "review" / "side-a"
    assert (review / "band.wav").is_file() and (review / "band.review.json").is_file()

    decisions = e.root / "review" / "decisions.json"
    decisions.write_text(json.dumps({
        "format": "gramophantom-decisions/1",
        "decisions": [{"side": "side-a", "stem": "band", "decision": "approve"}],
    }))
    seen: dict = {}
    real = night.decisions_mod.finalize

    def finalize(outcome, root):
        seen["manifest_written"] = (e.runs / "manifest_002.json").is_file()
        seen["review_present"] = (review / "band.wav").is_file()
        seen["state_published"] = e.state("side-a")["stems"]["band"]["status"] == "published"
        return real(outcome, root)

    monkeypatch.setattr(night.decisions_mod, "finalize", finalize)

    class Rn(FakeCatalogRunner):
        def publish(self, path):
            seen["review_gone_at_publish"] = not (review / "band.wav").exists()
            return super().publish(path)

    e.fresh()
    assert go(e, runner=Rn()) == 0
    assert seen == {
        "manifest_written": True, "review_present": True, "state_published": True,
        "review_gone_at_publish": True,
    }
    rep2 = e.report()
    assert rep2["decisionsApplied"] == [{"side": "side-a", "stem": "band", "decision": "approve"}]
    assert rep2["decisionProblems"] == []
    band2 = [f for f in e.manifest(rep2)["files"] if f["kind"] == "band"]
    assert band2 and all(f["status"] == "published" and f["path"].startswith("pipeline/work/side-a/") for f in band2)
    assert not (review / "band.wav").exists() and not (review / "band.review.json").exists()
    assert decisions.is_file(), "the decisions file is read, never changed"
    assert e.separator.calls == []


def test_a_bad_decisions_file_is_reported_and_changes_nothing(tmp_path: Path) -> None:
    e = Env(tmp_path, scripted={"band": LOW})
    (e.root / "review").mkdir()
    (e.root / "review" / "decisions.json").write_text("{nope")
    assert go(e) == 0
    rep = e.report()
    assert rep["decisionProblems"] == [{"side": None, "stem": None, "reason": "decisions-file-invalid"}]
    assert (e.root / "review" / "side-a" / "band.wav").is_file()


# --------------------------------------------------------------- content screen


def test_content_screen_writes_only_categories_and_is_not_repeated(tmp_path: Path) -> None:
    e = Env(tmp_path, segments=[Segment(0.04, 1.26, TRANSCRIPT_TEXT)])
    e.write_queue([], ["side-a"])
    assert go(e) == 0
    assert e.transcriber.calls == 2  # the isolated voice, then the whole record
    screen = e.root / "review" / "screen.json"
    text = screen.read_text(encoding="utf-8")
    doc = json.loads(text)
    assert doc["format"] == "gramophantom-screen/1" and len(doc["entries"]) == 1
    entry = doc["entries"][0]
    assert entry["side"] == "side-a" and {t["category"] for t in entry["terms"]} == {TERM_CATEGORY}
    for t in entry["terms"]:
        assert set(t) == {"category", "startSec", "endSec", "source"}
    for secret in (PLACEHOLDER_TERM, "hello", "world", TRANSCRIPT_TEXT):
        assert secret not in text
    rep = e.report()
    assert {"side": "side-a", "work": "screen"} in rep["processed"]
    assert PLACEHOLDER_TERM not in json.dumps(rep)

    calls = e.transcriber.calls
    assert go(e) == 0
    assert e.transcriber.calls == calls and screen.read_text(encoding="utf-8") == text
    assert {"side": "side-a", "work": "screen"} not in e.report()["processed"]


def test_content_screen_failures_are_recorded_per_side(tmp_path: Path) -> None:
    e = Env(tmp_path)
    e.write_queue([], ["side-a"])
    def missing_loader():  # a loader that cannot find the model (None would now build the real Whisper)
        raise screen_mod.WhisperModelMissing(screen_mod.ERR_WHISPER_MODEL_MISSING)

    assert go(e, transcriber=missing_loader) == 0
    assert {"side": "side-a", "error": "whisper-model-missing"} in e.report()["failed"]
    assert not (e.root / "review" / "screen.json").exists()

    e.terms_path.write_text("{}")
    assert go(e) == 0
    assert {"side": "side-a", "error": "term-list-invalid"} in e.report()["failed"]


# ---------------------------------------------------------------- the report


def test_report_lists_withheld_failed_and_notes_without_tempo_data(tmp_path: Path) -> None:
    e = Env(tmp_path, ("side-a", "ghost"), catalog_sides=("side-a",), scripted={"band": LOW})
    assert go(e) == 0
    rep = e.report()
    assert [w["stem"] for w in rep["withheld"]] == ["band"] and rep["withheld"][0]["side"] == "side-a"
    assert rep["failed"] == [{"side": "ghost", "error": "side-not-in-catalog"}]
    notes = [n["note"] for n in rep["notes"] if n["side"] == "side-a"]
    assert notes == ["no-tempo-map", "no-key"]
    assert all("tempoMap" not in f and "musicalKey" not in f for f in e.manifest(rep)["files"])


def test_report_notes_no_loop_points_and_no_key(tmp_path: Path) -> None:
    e = Env(tmp_path, duration=2.0)
    two_beats = night.TempoAnalysis(beats=[0.5, 1.0], key=None, strength=[1.0, 0.5])
    assert go(e, analyse_tempo=lambda *a: two_beats) == 0
    rep = e.report()
    notes = [n["note"] for n in rep["notes"] if n["side"] == "side-a"]
    assert notes == ["no-loop-points", "no-key"]
    assert all(f["tempoMap"]["medianBpm"] == 120.0 for f in e.manifest(rep)["files"])


def test_loops_and_key_are_chosen_when_the_analysis_gives_beats(tmp_path: Path) -> None:
    e = Env(tmp_path, duration=4.0)
    beats = [round(0.1 + 0.25 * i, 3) for i in range(15)]
    analysis = night.TempoAnalysis(
        beats=beats, key="A major +5c", strength=[1.0 if i % 4 == 0 else 0.2 for i in range(15)]
    )
    assert go(e, analyse_tempo=lambda *a: analysis) == 0
    rep = e.report()
    assert [n for n in rep["notes"] if n["side"] == "side-a"] == []
    files = e.manifest(rep)["files"]
    assert files and all(
        f["tempoMap"]["medianBpm"] == 240.0 and f["musicalKey"] == "A major +5c" and f["loopPoints"]
        for f in files
    )
    assert all(f["durationSec"] == pytest.approx(4.0) for f in files)


def test_files_under_runs_and_review_hold_no_settings_value(tmp_path: Path) -> None:
    e = Env(tmp_path, scripted={"band": LOW}, segments=[Segment(0.0, 1.0, TRANSCRIPT_TEXT)])
    e.write_queue(["side-a"], ["side-a"])
    assert go(e) == 0
    assert go(e, gpu_available=lambda: False) == 3
    found = 0
    for folder in (e.root / "runs", e.root / "review"):
        for p in folder.rglob("*.json"):
            found += 1
            text = p.read_text(encoding="utf-8")
            assert SENTINEL not in text and str(e.base) not in text, p.name
            assert PLACEHOLDER_TERM not in text, p.name
    assert found >= 4


def test_report_dates_and_names_follow_the_run_clock(env: Env) -> None:
    assert go(env) == 0
    assert (env.root / "runs" / RUNS_DATE / "report.json").is_file()
    assert env.report()["startedAt"] == "2026-01-02T03:04:05Z"
