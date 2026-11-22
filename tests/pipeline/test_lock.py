"""Run lock tests (R3.1 to R3.8). The fake pid probe is used throughout and
os.kill is rigged to fail the test, because a signal can end a process."""

from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime, timezone

import pytest

from pipeline import lock as lock_mod
from pipeline.lock import (
    Blocked,
    LockIOError,
    Taken,
    acquire,
    default_pid_running,
    release,
)

from .fakes import FakePidProbe

DEAD = 4_000_001
LIVE = 4_000_002


@pytest.fixture(autouse=True)
def no_signals(monkeypatch):
    def boom(*args, **kwargs):
        pytest.fail("os.kill was called: the lock must never send a signal")

    monkeypatch.setattr(os, "kill", boom)


@pytest.fixture
def lock_path(tmp_path):
    return tmp_path / "run.lock"


def snapshot(folder):
    return {p.name: (p.read_bytes(), p.stat().st_mtime_ns) for p in folder.iterdir()}


# ---- exclusive create and content (R3.1, R3.2) ---------------------------


def test_absent_lock_is_taken_with_pid_and_utc_start(lock_path, tmp_path):
    probe = FakePidProbe()
    result = acquire(lock_path, probe)
    assert result == Taken(replaced_pid=None, replaced=False)
    assert probe.asked == []
    assert [p.name for p in tmp_path.iterdir()] == ["run.lock"]
    data = json.loads(lock_path.read_text(encoding="utf-8"))
    assert set(data) == {"pid", "started"}
    assert data["pid"] == os.getpid()
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", data["started"])
    started = datetime.strptime(data["started"], "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=timezone.utc
    )
    assert abs((datetime.now(timezone.utc) - started).total_seconds()) < 60


# ---- live lock (R3.3) -----------------------------------------------------


def test_live_pid_blocks_and_changes_nothing(lock_path, tmp_path):
    lock_path.write_text(json.dumps({"pid": LIVE, "started": "2020-01-01T00:00:00Z"}))
    (tmp_path / "other.txt").write_text("keep")
    before = snapshot(tmp_path)
    probe = FakePidProbe({LIVE})
    assert acquire(lock_path, probe) == Blocked(pid=LIVE)
    assert probe.asked and set(probe.asked) == {LIVE}
    assert snapshot(tmp_path) == before


# ---- stale forms (R3.4 to R3.6) -------------------------------------------


@pytest.mark.parametrize(
    "content, replaced_pid",
    [
        (json.dumps({"pid": DEAD, "started": "x"}), DEAD),
        ("", None),
        ("{not json", None),
        (json.dumps({"started": "2020-01-01T00:00:00Z"}), None),
        (json.dumps({"pid": 0}), None),
        (json.dumps({"pid": -5}), None),
        (json.dumps({"pid": True}), None),
        (json.dumps([1, 2]), None),
        (json.dumps({"pid": "12"}), None),
    ],
    ids=[
        "dead-pid", "empty", "bad-json", "no-pid", "pid-0", "negative-pid",
        "bool-pid", "not-an-object", "string-pid",
    ],
)
def test_stale_forms_are_replaced(lock_path, tmp_path, content, replaced_pid):
    lock_path.write_text(content)
    probe = FakePidProbe()  # nothing is running
    result = acquire(lock_path, probe)
    assert result == Taken(replaced_pid=replaced_pid, replaced=True)
    assert json.loads(lock_path.read_text())["pid"] == os.getpid()
    assert [p.name for p in tmp_path.iterdir()] == ["run.lock"]
    if replaced_pid is None:
        assert probe.asked == []
    else:
        assert replaced_pid in probe.asked


def test_unreadable_bytes_count_as_stale(lock_path):
    lock_path.write_bytes(b"\xff\xfe\x00garbage")
    assert acquire(lock_path, FakePidProbe()) == Taken(replaced_pid=None, replaced=True)


# ---- simultaneous acquires (R3.2) -----------------------------------------


@pytest.mark.parametrize("stale", [False, True], ids=["absent", "stale"])
def test_two_threads_give_one_winner(lock_path, stale):
    for _ in range(30):
        if lock_path.exists():
            lock_path.unlink()
        if stale:
            lock_path.write_text(json.dumps({"pid": DEAD}))
        probe = FakePidProbe({os.getpid()})  # the winner is this live process
        barrier = threading.Barrier(2)
        results: list = []
        errors: list = []

        def worker():
            try:
                barrier.wait()
                results.append(acquire(lock_path, probe))
            except BaseException as exc:  # noqa: BLE001
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert not errors, errors
        assert sum(isinstance(r, Taken) for r in results) == 1, results
        assert sum(isinstance(r, Blocked) for r in results) == 1, results


# ---- default probe (R3.7) -------------------------------------------------


def test_default_probe_sees_current_pid():
    assert default_pid_running(os.getpid()) is True


def test_default_probe_rejects_unused_pid():
    assert default_pid_running(2_000_000_000) is False


# ---- release (R3.8) -------------------------------------------------------


def test_release_deletes_own_lock(lock_path):
    acquire(lock_path, FakePidProbe())
    release(lock_path, os.getpid())
    assert not lock_path.exists()


def test_release_leaves_other_pid_lock(lock_path):
    lock_path.write_text(json.dumps({"pid": LIVE}))
    before = lock_path.read_bytes()
    release(lock_path, os.getpid())
    assert lock_path.read_bytes() == before


def test_release_missing_file_is_a_no_op(lock_path):
    release(lock_path, os.getpid())
    assert not lock_path.exists()


# ---- filesystem errors (R3.8) ---------------------------------------------


def test_link_error_raises_lock_io_error(lock_path, tmp_path, monkeypatch):
    def deny(*a, **k):
        raise PermissionError("denied")

    monkeypatch.setattr(lock_mod.os, "link", deny)
    with pytest.raises(LockIOError):
        acquire(lock_path, FakePidProbe())
    assert list(tmp_path.iterdir()) == []


def test_open_error_raises_lock_io_error(lock_path, monkeypatch):
    def deny(*a, **k):
        raise OSError("disk full")

    monkeypatch.setattr(lock_mod, "open", deny, raising=False)
    with pytest.raises(LockIOError):
        acquire(lock_path, FakePidProbe())


def test_read_error_on_existing_lock_raises_lock_io_error(lock_path, monkeypatch):
    lock_path.write_text(json.dumps({"pid": LIVE}))

    def deny(*a, **k):
        raise PermissionError("denied")

    monkeypatch.setattr(lock_mod, "open", deny, raising=False)
    with pytest.raises(LockIOError):
        acquire(lock_path, FakePidProbe({LIVE}))
    with pytest.raises(LockIOError):
        release(lock_path, LIVE)


def test_release_unlink_error_raises_lock_io_error(lock_path, monkeypatch):
    lock_path.write_text(json.dumps({"pid": os.getpid()}))

    def deny(*a, **k):
        raise PermissionError("denied")

    monkeypatch.setattr(lock_mod.os, "unlink", deny)
    with pytest.raises(LockIOError):
        release(lock_path, os.getpid())
