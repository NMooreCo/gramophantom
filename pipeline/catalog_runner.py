"""Catalog_Runner: runs the catalog's own npm scripts and parses the
Publisher's output.

Argument lists are built here and never go through a shell. `--remote` is
added only when the constructor is given `remote=True`, which the caller
takes from the command line and from nowhere else.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, NamedTuple, Sequence

REPO_ROOT = Path(__file__).resolve().parent.parent

UNPARSED_OUTPUT = "unparsed-output"

_SUMMARY = re.compile(r"^Published (\d+) file\(s\), refused (\d+)\.$")
_REFUSED_FILE = re.compile(r"^refused (\S+) (\S+): (\S+)$")
_MANIFEST_REFUSED = re.compile(r"^manifest refused: (\S+)$")


class ProcessResult(NamedTuple):
    """What a `run_process` callable returns. Output is decoded UTF-8 text."""

    returncode: int
    stdout: str
    stderr: str


RunProcess = Callable[[Sequence[str], "str | os.PathLike[str]", "float | None"], ProcessResult]


class RefusedFile(NamedTuple):
    side: str
    kind: str
    reason: str


@dataclass
class PublishResult:
    """Outcome of one `catalog:publish` run."""

    accepted: int = 0
    refused: list[RefusedFile] = field(default_factory=list)
    manifest_refused: str | None = None
    exit_code: int = 0


def default_run_process(
    args: Sequence[str],
    cwd: "str | os.PathLike[str]",
    timeout: float | None,
) -> ProcessResult:
    """Run `args` as an argument list (never a shell) in `cwd`.

    On timeout the child and its process tree are killed and
    `subprocess.TimeoutExpired` is raised. An npm path that cannot be
    started raises `OSError`.
    """
    proc = subprocess.Popen(
        list(args),
        cwd=os.fspath(cwd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        shell=False,
    )
    try:
        out, err = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill_tree(proc)
        proc.communicate()
        raise
    return ProcessResult(proc.returncode, out or "", err or "")


def _kill_tree(proc: subprocess.Popen) -> None:
    # npm.cmd starts node as a grandchild; Popen.kill() alone would leave it.
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                shell=False,
                check=False,
            )
        except OSError:
            pass
    try:
        proc.kill()
    except OSError:
        pass


def parse_publisher_output(
    text: str, exit_code: int, manifest_file_count: int = 0
) -> PublishResult:
    """Apply the three Publisher patterns line by line to `text`."""
    accepted: int | None = None
    refused: list[RefusedFile] = []
    manifest_refused: str | None = None
    matched = False
    for raw in text.splitlines():
        line = raw.strip()
        m = _SUMMARY.match(line)
        if m:
            accepted = int(m.group(1))
            matched = True
            continue
        m = _REFUSED_FILE.match(line)
        if m:
            refused.append(RefusedFile(m.group(1), m.group(2), m.group(3)))
            matched = True
            continue
        m = _MANIFEST_REFUSED.match(line)
        if m:
            manifest_refused = m.group(1)
            matched = True
    if accepted is None:
        accepted = manifest_file_count if exit_code == 0 else 0
    if exit_code != 0 and not matched:
        manifest_refused = UNPARSED_OUTPUT
        refused = []
    return PublishResult(
        accepted=accepted,
        refused=refused,
        manifest_refused=manifest_refused,
        exit_code=exit_code,
    )


def _count_manifest_files(manifest_path: str) -> int:
    try:
        with open(manifest_path, "r", encoding="utf-8") as fh:
            files = json.load(fh).get("files")
        return len(files) if isinstance(files, list) else 0
    except (OSError, ValueError, AttributeError):
        return 0


class Runner:
    """Runs `catalog:queue` and `catalog:publish` through `run_process`."""

    def __init__(
        self,
        npm: str,
        *,
        remote: bool = False,
        queue_timeout: float | None = 600,
        publish_timeout: float | None = None,
        cwd: "str | os.PathLike[str] | None" = None,
        run_process: RunProcess | None = None,
    ) -> None:
        self.npm = npm
        self.remote = bool(remote)
        self.queue_timeout = queue_timeout
        self.publish_timeout = publish_timeout
        self.cwd = Path(cwd) if cwd is not None else REPO_ROOT
        self.run_process: RunProcess = run_process or default_run_process

    def queue_args(self) -> list[str]:
        args = [self.npm, "run", "catalog:queue"]
        if self.remote:
            args += ["--", "--remote"]
        return args

    def publish_args(self, manifest_path: str) -> list[str]:
        args = [self.npm, "run", "catalog:publish", "--", str(manifest_path)]
        if self.remote:
            args.append("--remote")
        return args

    def queue(self) -> bool:
        """True when `catalog:queue` exited 0. A non-zero exit, a timeout
        (the child is killed) and an npm that cannot start are all False."""
        try:
            result = self.run_process(self.queue_args(), self.cwd, self.queue_timeout)
        except (subprocess.TimeoutExpired, TimeoutError, OSError):
            return False
        return result.returncode == 0

    def publish(self, manifest_path: str) -> PublishResult:
        """Run `catalog:publish` for the manifest and parse its output."""
        try:
            result = self.run_process(
                self.publish_args(str(manifest_path)), self.cwd, self.publish_timeout
            )
        except (subprocess.TimeoutExpired, TimeoutError, OSError):
            return PublishResult(
                accepted=0,
                refused=[],
                manifest_refused=UNPARSED_OUTPUT,
                exit_code=-1,
            )
        text = f"{result.stdout}\n{result.stderr}"
        return parse_publisher_output(
            text, result.returncode, _count_manifest_files(str(manifest_path))
        )
