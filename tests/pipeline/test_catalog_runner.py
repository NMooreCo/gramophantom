"""Tests for pipeline/catalog_runner.py. Only fake process runners are used,
except default_run_process, which is exercised with a harmless Python child.
npm is never started."""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import pytest

from pipeline import catalog_runner
from pipeline.catalog_runner import (
    UNPARSED_OUTPUT,
    ProcessResult,
    PublishResult,
    RefusedFile,
    Runner,
    default_run_process,
    parse_publisher_output,
)

REPO_ROOT = Path(catalog_runner.__file__).resolve().parent.parent


class Fake:
    """Records calls and returns or raises a canned outcome."""

    def __init__(self, outcome=ProcessResult(0, "", "")):
        self.outcome = outcome
        self.calls: list[tuple] = []

    def __call__(self, args, cwd, timeout):
        self.calls.append((list(args), cwd, timeout))
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


# ---- argument lists -------------------------------------------------------


def test_queue_args_without_remote():
    assert Runner("npm", run_process=Fake()).queue_args() == ["npm", "run", "catalog:queue"]


def test_queue_args_with_remote_puts_dashdash_before_flag():
    r = Runner("npm", remote=True, run_process=Fake())
    assert r.queue_args() == ["npm", "run", "catalog:queue", "--", "--remote"]


def test_publish_args_without_remote():
    r = Runner("npm", run_process=Fake())
    assert r.publish_args("m.json") == ["npm", "run", "catalog:publish", "--", "m.json"]


def test_publish_args_with_remote_appends_flag_last():
    r = Runner("npm", remote=True, run_process=Fake())
    assert r.publish_args("m.json") == [
        "npm", "run", "catalog:publish", "--", "m.json", "--remote",
    ]


def test_no_remote_anywhere_when_remote_false():
    r = Runner("npm.cmd", remote=False, run_process=Fake())
    assert "--remote" not in r.queue_args()
    assert "--remote" not in r.publish_args("a/--remote.json".replace("--remote", "x"))


def test_remote_ignores_environment(monkeypatch):
    for name in ("REMOTE", "GRAMOPHANTOM_REMOTE", "PIPELINE_REMOTE", "CATALOG_REMOTE"):
        monkeypatch.setenv(name, "1")
    r = Runner("npm", run_process=Fake())
    assert r.remote is False
    assert "--remote" not in r.queue_args()
    assert "--remote" not in r.publish_args("m.json")


def test_runner_source_reads_no_env_or_settings():
    src = Path(catalog_runner.__file__).read_text(encoding="utf-8")
    for needle in ("environ", "getenv", "settings"):
        assert needle not in src.replace("Settings", "")


def test_remote_is_coerced_to_bool():
    assert Runner("npm", remote=1, run_process=Fake()).remote is True  # type: ignore[arg-type]


# ---- cwd and timeout ------------------------------------------------------


def test_default_cwd_is_repo_root():
    assert Runner("npm", run_process=Fake()).cwd == REPO_ROOT


def test_queue_passes_cwd_and_timeout(tmp_path):
    fake = Fake()
    Runner("npm", queue_timeout=12.5, publish_timeout=99, cwd=tmp_path, run_process=fake).queue()
    args, cwd, timeout = fake.calls[0]
    assert args == ["npm", "run", "catalog:queue"]
    assert Path(cwd) == tmp_path
    assert timeout == 12.5


def test_publish_passes_cwd_and_timeout(tmp_path):
    fake = Fake(ProcessResult(0, "", ""))
    Runner("npm", queue_timeout=1, publish_timeout=99, cwd=tmp_path, run_process=fake).publish(
        str(tmp_path / "m.json")
    )
    args, cwd, timeout = fake.calls[0]
    assert Path(cwd) == tmp_path
    assert timeout == 99
    assert args[:5] == ["npm", "run", "catalog:publish", "--", str(tmp_path / "m.json")]


# ---- queue outcomes -------------------------------------------------------


def test_queue_true_on_exit_zero():
    assert Runner("npm", run_process=Fake(ProcessResult(0, "ok", ""))).queue() is True


def test_queue_false_on_nonzero_exit():
    assert Runner("npm", run_process=Fake(ProcessResult(1, "", "boom"))).queue() is False


def test_queue_false_on_timeout():
    fake = Fake(subprocess.TimeoutExpired(["npm"], 1))
    assert Runner("npm", run_process=fake).queue() is False


def test_queue_false_when_npm_cannot_start():
    fake = Fake(FileNotFoundError("npm"))
    assert Runner("npm", run_process=fake).queue() is False
    assert Runner("npm", run_process=Fake(OSError("nope"))).queue() is False


# ---- parser ---------------------------------------------------------------

SAMPLE = """\
> gramophantom@0.0.0 catalog:publish
refused abc123-a stem: bad-hash
refused abc123-b manifest-file: missing-original
Published 7 file(s), refused 2.
"""


def test_parse_summary_and_refused_lines():
    res = parse_publisher_output(SAMPLE, 0, manifest_file_count=99)
    assert res.accepted == 7
    assert res.refused == [
        RefusedFile("abc123-a", "stem", "bad-hash"),
        RefusedFile("abc123-b", "manifest-file", "missing-original"),
    ]
    assert res.manifest_refused is None
    assert res.exit_code == 0


def test_parse_manifest_refused():
    res = parse_publisher_output("manifest refused: schema-mismatch\n", 1)
    assert res.manifest_refused == "schema-mismatch"
    assert res.accepted == 0
    assert res.exit_code == 1


def test_parse_exit_zero_without_summary_uses_manifest_count():
    res = parse_publisher_output("nothing useful\n", 0, manifest_file_count=5)
    assert res.accepted == 5
    assert res.manifest_refused is None
    assert res.refused == []


def test_parse_nonzero_unparsed_output():
    res = parse_publisher_output("Error: something exploded\n", 2, manifest_file_count=5)
    assert res.manifest_refused == UNPARSED_OUTPUT == "unparsed-output"
    assert res.refused == []
    assert res.accepted == 0
    assert res.exit_code == 2


def test_parse_nonzero_with_summary_keeps_parsed_values():
    res = parse_publisher_output("refused s1 stem: why\nPublished 0 file(s), refused 1.\n", 1)
    assert res.manifest_refused is None
    assert res.refused == [RefusedFile("s1", "stem", "why")]


# ---- publish through the runner ------------------------------------------


def test_publish_counts_manifest_files_when_no_summary(tmp_path):
    manifest = tmp_path / "m.json"
    manifest.write_text(json.dumps({"files": [1, 2, 3]}), encoding="utf-8")
    res = Runner("npm", run_process=Fake(ProcessResult(0, "quiet", ""))).publish(str(manifest))
    assert isinstance(res, PublishResult)
    assert res.accepted == 3


def test_publish_reads_stderr_too(tmp_path):
    fake = Fake(ProcessResult(1, "", "manifest refused: bad-json\n"))
    res = Runner("npm", run_process=fake).publish(str(tmp_path / "missing.json"))
    assert res.manifest_refused == "bad-json"


def test_publish_unreadable_manifest_counts_zero(tmp_path):
    res = Runner("npm", run_process=Fake()).publish(str(tmp_path / "missing.json"))
    assert res.accepted == 0


@pytest.mark.parametrize("exc", [subprocess.TimeoutExpired(["npm"], 1), OSError("no npm")])
def test_publish_failure_to_run_is_unparsed_output(exc, tmp_path):
    res = Runner("npm", run_process=Fake(exc)).publish(str(tmp_path / "m.json"))
    assert res.manifest_refused == UNPARSED_OUTPUT
    assert res.accepted == 0
    assert res.refused == []


# ---- default_run_process (harmless Python child only) ---------------------


def test_default_run_process_runs_argument_list_without_shell(tmp_path):
    res = default_run_process(
        [sys.executable, "-c", "import sys; print(sys.argv[1]); print('e', file=sys.stderr)",
         "a && b"],
        tmp_path,
        30,
    )
    assert res.returncode == 0
    assert res.stdout.strip() == "a && b"
    assert res.stderr.strip() == "e"


def test_default_run_process_returns_nonzero_exit(tmp_path):
    res = default_run_process([sys.executable, "-c", "raise SystemExit(3)"], tmp_path, 30)
    assert res.returncode == 3


def test_default_run_process_kills_child_on_timeout(tmp_path):
    marker = tmp_path / "survived.txt"
    code = f"import time; time.sleep(4); open({str(marker)!r}, 'w').write('x')"
    start = time.monotonic()
    with pytest.raises(subprocess.TimeoutExpired):
        default_run_process([sys.executable, "-c", code], tmp_path, 0.5)
    assert time.monotonic() - start < 4
    time.sleep(4.5)
    assert not marker.exists()


def test_default_run_process_unstartable_raises_oserror(tmp_path):
    with pytest.raises(OSError):
        default_run_process([str(tmp_path / "no-such-program.exe")], tmp_path, 5)
