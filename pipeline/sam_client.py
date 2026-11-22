"""Sam_Worker client (design section 8).

`SamClient` is the Protocol the Separator uses. `ProcessSamClient` is the real
one: it writes the band to a temporary WAV, starts `pipeline.sam_worker` in the
SAM interpreter (argument list, no shell), sends one JSON request, enforces the
timeout (killing the process tree) and reads one JSON reply. A Separator that
uses a client raises `SamWorkerError` from `instruments()`; `night.py` then
fails only the Instrument_Stems of that Side (`sam-worker-failed`).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Protocol, Sequence, runtime_checkable

import numpy as np
import soundfile as sf

from .separator import (
    SAMPLE_RATE,
    Audio,
    ChunkSettings,
    InstrumentRequest,
    InstrumentResult,
)

SAM_WORKER_FAILED = "sam-worker-failed"
REQUEST_FORMAT = "gramophantom-sam-request/1"
REPLY_FORMAT = "gramophantom-sam-reply/1"
REPO_ROOT = Path(__file__).resolve().parent.parent
_PATHISH = re.compile(r"[A-Za-z]:[\\/][^\s\"']*|(?:/[\w.\-]+){2,}")
_MAX_DETAIL = 200


class SamWorkerError(Exception):
    """The worker exited non-zero, timed out or sent a bad reply.

    `detail` is `exit <code>: <first error line>`, `timeout` or
    `exit <code>: bad-reply`. It never holds a path.
    """

    code = SAM_WORKER_FAILED

    def __init__(self, detail: str = "") -> None:
        super().__init__(detail)
        self.detail = detail


@runtime_checkable
class SamClient(Protocol):
    def generate(
        self,
        band: Audio,
        requests: list[InstrumentRequest],
        settings: ChunkSettings,
        side: str | None = None,
    ) -> list[InstrumentResult]:
        """One worker run for every request of one Side. Raises SamWorkerError."""
        ...


def _clean_line(text: str) -> str:
    return _PATHISH.sub("<path>", text).strip()[:_MAX_DETAIL]


_PROGRESS_PREFIX = "[sam_worker]"


def _first_error_line(stderr: str) -> str:
    """The most telling stderr line: a traceback's last line; else the last line that
    is not a `[sam_worker]` progress line; else the last progress line."""
    lines = [ln.strip() for ln in stderr.splitlines() if ln.strip()]
    if not lines:
        return ""
    if any(ln.startswith("Traceback") for ln in lines):
        # A traceback opens with a header that says nothing; its last line names the error.
        return _clean_line(lines[-1])
    others = [ln for ln in lines if not ln.startswith(_PROGRESS_PREFIX)]
    return _clean_line(others[-1] if others else lines[-1])


def _crash_name(code: int) -> str:
    """`crashed (0xC0000005)` for a Windows NTSTATUS exit code, else an empty string."""
    value = code & 0xFFFFFFFF
    if code < 0 and os.name == "nt":
        return f"crashed (0x{value:08X})"
    if value >= 0xC0000000:
        return f"crashed (0x{value:08X})"
    return ""


def kill_tree(proc: subprocess.Popen) -> None:
    """Kill the worker and everything it started."""
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                capture_output=True, check=False, timeout=30,
            )
        except (OSError, subprocess.SubprocessError):
            pass
    else:
        try:
            import signal

            os.killpg(proc.pid, signal.SIGKILL)
        except (OSError, ProcessLookupError):
            pass
    try:
        proc.kill()
    except OSError:
        pass


class ProcessSamClient:
    """Real client. `command` is the worker argument list; the default is
    `[sam_python, "-E", "-m", "pipeline.sam_worker"]` (the spec's `-P` would
    stop `-m` finding the package, so it is left out). Tests pass a fake script."""

    def __init__(
        self,
        sam_python: str | Path | None = None,
        weights_folder: str | Path = "",
        timeout_sec: float = 5400.0,
        *,
        command: Sequence[str] | None = None,
        cwd: str | Path = REPO_ROOT,
        temp_root: str | Path | None = None,
    ) -> None:
        if command is None:
            if sam_python is None:
                raise ValueError("sam_python or command is required")
            command = [str(sam_python), "-E", "-m", "pipeline.sam_worker"]
        self.command = [str(c) for c in command]
        self.weights_folder = str(weights_folder)
        self.timeout_sec = float(timeout_sec)
        self.cwd = str(cwd)
        self.temp_root = None if temp_root is None else str(temp_root)
        self.last_version: str | None = None  # `version` of the last good worker reply

    @classmethod
    def from_settings(cls, settings: Any) -> "ProcessSamClient":
        return cls(settings.sam_python, settings.weights_folder, settings.sam_timeout_sec)

    # ------------------------------------------------------------------
    def generate(
        self,
        band: Audio,
        requests: list[InstrumentRequest],
        settings: ChunkSettings,
        side: str | None = None,
    ) -> list[InstrumentResult]:
        if not requests:
            return []
        if not side:
            raise ValueError("side is required to seed the SAM draws")
        with tempfile.TemporaryDirectory(
            prefix="gramophantom-sam-", dir=self.temp_root, ignore_cleanup_errors=True
        ) as tmp:
            band_path = Path(tmp) / "band.f32.wav"
            sf.write(str(band_path), band.samples, SAMPLE_RATE, subtype="FLOAT")
            request = {
                "format": REQUEST_FORMAT,
                "side": side,
                "modelDir": self.weights_folder,
                "bandPath": str(band_path),
                "outDir": tmp,
                "chunkSec": settings.chunk_sec,
                "crossfadeSec": settings.crossfade_sec,
                "retryLimit": settings.retry_limit,
                "silenceFloorDb": settings.silence_floor_db,
                "activityFloorDb": settings.activity_floor_db,
                "instruments": [{"kind": r.kind, "prompt": r.prompt} for r in requests],
            }
            code, out, err = self._run(request)
            return self._parse(code, out, err, band.n_samples, requests, settings, tmp)

    def _run(self, request: dict) -> tuple[int, str, str]:
        kwargs: dict[str, Any] = {}
        if os.name != "nt":
            kwargs["start_new_session"] = True
        try:
            proc = subprocess.Popen(
                self.command, cwd=self.cwd, shell=False,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                **kwargs,
            )
        except OSError as e:
            raise SamWorkerError(f"exit -1: {_clean_line(type(e).__name__)}") from None
        try:
            out, err = proc.communicate(
                json.dumps(request).encode("utf-8"), timeout=self.timeout_sec
            )
        except subprocess.TimeoutExpired:
            kill_tree(proc)
            try:
                proc.communicate(timeout=30)
            except (subprocess.TimeoutExpired, OSError, ValueError):
                pass
            raise SamWorkerError("timeout") from None
        return proc.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace")

    def _parse(
        self, code: int, out: str, err: str, n_samples: int,
        requests: list[InstrumentRequest], settings: ChunkSettings, tmp: str,
    ) -> list[InstrumentResult]:
        bad = SamWorkerError(f"exit {code}: bad-reply")
        try:
            doc = json.loads(out)
        except ValueError:
            doc = None
        if code != 0:
            line = ""
            if isinstance(doc, dict) and doc.get("ok") is False and isinstance(doc.get("error"), str):
                line = _clean_line(doc["error"].splitlines()[0] if doc["error"] else "")
            if not line:
                line = _first_error_line(err)
                # A crash leaves only progress lines: name the crash instead.
                if _crash_name(code) and (not line or line.startswith(_PROGRESS_PREFIX)):
                    line = _crash_name(code)
            if not line:
                raise bad
            raise SamWorkerError(f"exit {code}: {line}")
        if not (isinstance(doc, dict) and doc.get("format") == REPLY_FORMAT
                and doc.get("ok") is True and isinstance(doc.get("results"), list)):
            raise bad
        rows = doc["results"]
        if len(rows) != len(requests):
            raise bad
        version = doc.get("version")
        self.last_version = version if isinstance(version, str) and version else None
        results: list[InstrumentResult] = []
        for row, req in zip(rows, requests):
            if not isinstance(row, dict) or row.get("kind") != req.kind:
                raise bad
            status, path, draws = row.get("status"), row.get("path"), row.get("draws")
            if status not in ("ok", "silent-chunk") or not isinstance(path, str):
                raise bad
            if not (isinstance(draws, list) and all(
                    isinstance(d, int) and not isinstance(d, bool)
                    and 1 <= d <= settings.retry_limit + 1 for d in draws)):
                raise bad
            try:
                data, rate = sf.read(path, dtype="float32", always_2d=False)
            except (OSError, RuntimeError, sf.LibsndfileError):
                raise bad from None
            if rate != SAMPLE_RATE or data.ndim != 1 or data.shape[0] != n_samples:
                raise bad
            results.append(InstrumentResult(
                req.kind, Audio(np.ascontiguousarray(data)), status, list(draws)))
        return results


__all__ = ["SAM_WORKER_FAILED", "SamClient", "SamWorkerError", "ProcessSamClient", "kill_tree"]
