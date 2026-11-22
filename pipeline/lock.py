"""Run lock: ``pipeline/run.lock`` holds ``{"pid", "started"}``.

Creation uses ``os.link`` from a complete temp file, so ``run.lock`` never
exists with partial content and two simultaneous runs cannot both win.
A stale lock is replaced by renaming it away first, so only one process wins.
No signal is ever sent to test a pid (``os.kill(pid, 0)`` ends a process on
Windows).
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional, TypeVar, Union

__all__ = [
    "Taken",
    "Blocked",
    "LockResult",
    "LockIOError",
    "acquire",
    "release",
    "default_pid_running",
]

_MAX_ATTEMPTS = 20
_READ_RETRIES = 20


class LockIOError(OSError):
    """A filesystem error other than the exclusive-create conflict (exit 3)."""


@dataclass(frozen=True)
class Taken:
    """The lock is now ours. ``replaced`` is True when a stale lock was removed;
    ``replaced_pid`` is that lock's pid, or None if it held no usable pid."""

    replaced_pid: Optional[int] = None
    replaced: bool = False


@dataclass(frozen=True)
class Blocked:
    """A live process holds the lock (exit 2). ``pid`` is that process."""

    pid: int


LockResult = Union[Taken, Blocked]


# --- pid probe -------------------------------------------------------------

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_STILL_ACTIVE = 259
_ERROR_ACCESS_DENIED = 5


def default_pid_running(pid: int) -> bool:
    """Return whether ``pid`` is a running process, without signalling it."""
    if sys.platform != "win32":
        return Path(f"/proc/{pid}").exists()

    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    kernel32.GetExitCodeProcess.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL

    handle = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        # Access denied means the process exists; anything else means it does not.
        return ctypes.get_last_error() == _ERROR_ACCESS_DENIED
    try:
        code = wintypes.DWORD()
        if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
            return True  # cannot tell: treat as live (safe)
        return code.value == _STILL_ACTIVE
    finally:
        kernel32.CloseHandle(handle)


# --- helpers ---------------------------------------------------------------


def _parse_pid(text: str) -> Optional[int]:
    """The positive integer pid in lock content, else None (empty, bad JSON, no pid)."""
    try:
        data = json.loads(text)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    pid = data.get("pid")
    if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 0:
        return None
    return pid


_T = TypeVar("_T")


def _retrying(fn: Callable[[], _T]) -> _T:
    """Run ``fn``, retrying a PermissionError a few times.

    On Windows the lock is a hard link of its creator's temp file. Opening,
    renaming or deleting it while another process is deleting that temp name
    gives a brief sharing violation (PermissionError). A lasting one is raised.
    """
    for attempt in range(_READ_RETRIES):
        try:
            return fn()
        except PermissionError:
            if attempt == _READ_RETRIES - 1:
                raise
            time.sleep(0.01)
    raise AssertionError("unreachable")


def _read_pid(path: Path) -> Optional[int]:
    """Read a lock's pid. Raises FileNotFoundError if missing; other errors are
    wrapped by the caller."""
    def read() -> bytes:
        with open(path, "rb") as handle:
            return handle.read()

    raw = _retrying(read)
    try:
        return _parse_pid(raw.decode("utf-8"))
    except UnicodeDecodeError:
        return None


def _create(path: Path, own_pid: int) -> None:
    """Write a complete temp file, then link it to ``path``.

    Raises FileExistsError if ``path`` exists; LockIOError for anything else.
    """
    tmp = path.with_name(f"{path.name}.tmp-{own_pid}-{threading.get_ident()}")
    started = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    content = json.dumps({"pid": own_pid, "started": started}) + "\n"
    try:
        with open(tmp, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        try:
            os.link(tmp, path)
        except FileExistsError:
            raise
        except OSError as exc:
            raise LockIOError(f"cannot create lock file {path}: {exc}") from exc
    except FileExistsError:
        raise
    except LockIOError:
        raise
    except OSError as exc:
        raise LockIOError(f"cannot write lock file {tmp}: {exc}") from exc
    finally:
        try:
            _retrying(lambda: os.unlink(tmp))
        except FileNotFoundError:
            pass
        except OSError:
            pass


# --- public API ------------------------------------------------------------


def acquire(
    path: Union[str, "os.PathLike[str]"],
    pid_running: Callable[[int], bool] = default_pid_running,
) -> LockResult:
    """Take the lock at ``path`` for this process.

    Returns ``Taken(replaced_pid, replaced)`` or ``Blocked(pid)``.
    Raises ``LockIOError`` on any filesystem error other than the create conflict.
    """
    lock_path = Path(path)
    own_pid = os.getpid()
    replaced = False
    replaced_pid: Optional[int] = None

    for _ in range(_MAX_ATTEMPTS):
        try:
            _create(lock_path, own_pid)
            return Taken(replaced_pid=replaced_pid, replaced=replaced)
        except FileExistsError:
            pass

        # A lock exists. Is it live?
        try:
            pid = _read_pid(lock_path)
        except FileNotFoundError:
            continue  # vanished between create and read: try again
        except OSError as exc:
            raise LockIOError(f"cannot read lock file {lock_path}: {exc}") from exc

        if pid is not None and pid_running(pid):
            return Blocked(pid=pid)

        # Stale: move it aside; only one process can win this rename.
        stale_path = lock_path.with_name(f"{lock_path.name}.stale-{own_pid}-{threading.get_ident()}")
        try:
            _retrying(lambda: os.replace(lock_path, stale_path))
        except FileNotFoundError:
            continue  # someone else won the move; retry the create
        except OSError as exc:
            raise LockIOError(f"cannot replace stale lock {lock_path}: {exc}") from exc

        try:
            moved_pid = _read_pid(stale_path)
        except FileNotFoundError:
            # On Windows two simultaneous renames of one file can both report
            # success while only one file ends up at its destination.
            continue
        except OSError as exc:
            raise LockIOError(f"cannot read moved lock {stale_path}: {exc}") from exc

        if moved_pid is not None and pid_running(moved_pid):
            # A live lock replaced the stale one between our read and our move.
            # Put it back; if that fails someone already took the name.
            try:
                _retrying(lambda: os.link(stale_path, lock_path))
            except FileExistsError:
                pass
            except OSError as exc:
                raise LockIOError(f"cannot restore live lock {lock_path}: {exc}") from exc
            try:
                os.unlink(stale_path)
            except OSError:
                pass
            return Blocked(pid=moved_pid)

        try:
            _retrying(lambda: os.unlink(stale_path))
        except FileNotFoundError:
            pass
        except OSError as exc:
            raise LockIOError(f"cannot delete stale lock {stale_path}: {exc}") from exc

        replaced = True
        replaced_pid = moved_pid

    raise LockIOError(f"could not take lock file {lock_path}: too many conflicting attempts")


def release(path: Union[str, "os.PathLike[str]"], pid: int) -> None:
    """Delete the lock at ``path`` only if it holds ``pid``.

    A missing file, or one held by another pid, is left alone.
    Raises ``LockIOError`` on a filesystem error.
    """
    lock_path = Path(path)
    try:
        held = _read_pid(lock_path)
    except FileNotFoundError:
        return
    except OSError as exc:
        raise LockIOError(f"cannot read lock file {lock_path}: {exc}") from exc
    if held != pid:
        return
    try:
        os.unlink(lock_path)
    except FileNotFoundError:
        return
    except OSError as exc:
        raise LockIOError(f"cannot delete lock file {lock_path}: {exc}") from exc
