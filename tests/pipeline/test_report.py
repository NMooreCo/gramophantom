"""Report_File tests (Requirement 14)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone

import pytest

from pipeline import report as rp
from pipeline import store

START = "2026-01-02T01:00:00Z"
END = "2026-01-02T03:30:00Z"
FAKE_PATH = "C:\\Users\\placeholder-user\\secret-folder\\audio.wav"
LIST_KEYS = ("processed", "withheld", "failed", "notes", "decisionProblems", "decisionsApplied")


def make(**kw) -> rp.Report:
    return rp.Report(started_at=kw.pop("started_at", START), ended_at=kw.pop("ended_at", END), **kw)


def touch(folder, name):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text("{}", encoding="utf-8")


# --- shape ------------------------------------------------------------------


def test_every_list_present_when_empty():
    doc = rp.to_dict(make())
    for key in LIST_KEYS:
        assert doc[key] == []
    assert doc["publish"]["refused"] == []
    assert doc["format"] == rp.REPORT_FORMAT
    assert doc["stopped"] is None


def test_timestamps_iso_utc_and_end_not_before_start():
    assert rp.utc_iso(datetime(2026, 1, 1, 5, 0, 0, tzinfo=timezone(timedelta(hours=2)))) == "2026-01-01T03:00:00Z"
    assert rp.utc_iso(datetime(2026, 1, 1, 5, 0, 0)) == "2026-01-01T05:00:00Z"
    assert rp.utc_iso().endswith("Z")
    assert rp.parse_utc("2026-01-01T03:00:00Z").utcoffset() == timedelta(0)
    make(ended_at=START).validate()  # equal is allowed
    with pytest.raises(rp.ReportInvalid):
        rp.to_dict(make(started_at=END, ended_at=START))
    with pytest.raises(rp.ReportInvalid):
        rp.parse_utc("2026-01-01T03:00:00")  # no offset
    with pytest.raises(rp.ReportInvalid):
        rp.parse_utc("yesterday")
    with pytest.raises(rp.ReportInvalid):
        rp.parse_utc(5)  # type: ignore[arg-type]


def test_validate_rejects_bad_fields():
    with pytest.raises(rp.ReportInvalid):
        make(exit_code=2).validate()
    with pytest.raises(rp.ReportInvalid):
        make(sequence=0).validate()
    with pytest.raises(rp.ReportInvalid):
        make(processed=[{"side": "a", "work": "bake"}]).validate()


def test_stopped_error_codes_validated():
    for code in rp.STOPPED_ERRORS:
        make(exit_code=3, stopped={"error": code, "detail": "x"}).validate()
    with pytest.raises(rp.ReportInvalid):
        make(stopped={"error": "made-up", "detail": ""}).validate()


def test_stale_lock_fields():
    doc = rp.to_dict(make(replaced_stale_pid=4242, stale_lock_replaced=True))
    assert doc["replacedStalePid"] == 4242 and doc["staleLockReplaced"] is True
    doc = rp.to_dict(make())
    assert doc["replacedStalePid"] is None and doc["staleLockReplaced"] is False


def test_publish_refused_and_accepted_fields():
    pub = rp.Publish(
        ran=True,
        exit_code=1,
        accepted=3,
        refused=[{"side": "s1", "kind": "voice", "reason": "not-cleared", "extra": "dropped"}],
        manifest_refused="bad-manifest",
        manifest="pipeline/runs/2026-01-02/manifest.json",
    )
    doc = rp.to_dict(make(publish=pub))["publish"]
    assert doc == {
        "ran": True,
        "skipped": False,
        "exitCode": 1,
        "accepted": 3,
        "refused": [{"side": "s1", "kind": "voice", "reason": "not-cleared"}],
        "manifestRefused": "bad-manifest",
        "manifest": "pipeline/runs/2026-01-02/manifest.json",
    }
    assert rp.to_dict(make())["publish"]["ran"] is False


def full_report() -> rp.Report:
    return make(
        sequence=4,
        remote=True,
        exit_code=1,
        replaced_stale_pid=77,
        stale_lock_replaced=True,
        stopped={"error": "gpu-unavailable", "detail": "no gpu"},
        processed=[{"side": "s1", "work": "separate"}, {"side": "s2", "work": "screen"}],
        withheld=[{"side": "s1", "stem": "voice", "reason": "below-threshold"}],
        failed=[{"side": "s2", "error": "oops", "detail": "boom"}, {"side": "s3", "error": "oops2"}],
        notes=[{"side": None, "note": "no-key"}, {"side": "s1", "note": "no-tempo-map"}],
        decision_problems=[{"side": "s1", "stem": None, "reason": "unknown-side"}],
        decisions_applied=[{"side": "s1", "stem": "band", "decision": "publish"}],
        publish=rp.Publish(ran=True, exit_code=0, accepted=1, refused=[{"side": "s1", "kind": "k", "reason": "r"}]),
    )


def test_round_trip_to_dict_from_dict():
    original = full_report()
    doc = rp.to_dict(original)
    back = rp.from_dict(json.loads(json.dumps(doc)))
    assert rp.to_dict(back) == doc
    assert back.sequence == 4 and back.publish.accepted == 1


def test_from_dict_rejects_malformed():
    good = rp.to_dict(make())
    for bad in (None, [], {**good, "format": "other/1"}):
        with pytest.raises(rp.ReportInvalid):
            rp.from_dict(bad)
    missing = dict(good)
    del missing["processed"]
    with pytest.raises(rp.ReportInvalid):
        rp.from_dict(missing)
    with pytest.raises(rp.ReportInvalid):
        rp.from_dict({**good, "withheld": "nope"})
    with pytest.raises(rp.ReportInvalid):
        rp.from_dict({**good, "stopped": {"detail": "no error key"}})
    with pytest.raises(rp.ReportInvalid):
        rp.from_dict({**good, "startedAt": END, "endedAt": START})
    with pytest.raises(rp.ReportInvalid):
        rp.from_dict({**good, "publish": "x"})


# --- naming -----------------------------------------------------------------


def test_names_and_sequence_of():
    assert rp.name_for(1) == "report.json"
    assert rp.name_for(2) == "report_002.json"
    assert rp.name_for(1000) == "report_1000.json"
    assert rp.name_for(3, "manifest") == "manifest_003.json"
    with pytest.raises(ValueError):
        rp.name_for(0)
    assert rp.sequence_of("report.json") == 1
    assert rp.sequence_of("report_002.json") == 2
    assert rp.sequence_of("report_1000.json") == 1000
    for other in ("manifest.json", "report_2.json", "report.json.tmp", "xreport.json", "report_002.txt"):
        assert rp.sequence_of(other) is None


def test_names_sort_in_creation_order_up_to_999():
    names = [rp.name_for(n) for n in range(1, 1000)]
    assert sorted(names[1:]) == names[1:]
    assert all(rp.sequence_of(n) == i + 1 for i, n in enumerate(names))


def test_next_path_sequence_and_never_overwrites(tmp_path):
    folder = tmp_path / "2026-01-02"
    assert rp.next_sequence(folder) == 1  # missing folder
    assert rp.next_path(folder) == folder / "report.json"
    seen = set()
    for expected in ("report.json", "report_002.json", "report_003.json"):
        p = rp.next_path(folder)
        assert p.name == expected and not p.exists()
        touch(folder, p.name)
        seen.add(p.name)
    assert len(seen) == 3


def test_next_sequence_fills_first_unused_and_shares_manifest_names(tmp_path):
    touch(tmp_path, "report.json")
    touch(tmp_path, "manifest_002.json")  # manifest alone holds sequence 2
    assert rp.next_sequence(tmp_path) == 3
    touch(tmp_path, "manifest.json")
    touch(tmp_path, "report_003.json")
    assert rp.next_path(tmp_path).name == "report_004.json"


def test_manifest_path_for_shares_sequence(tmp_path):
    assert rp.manifest_path_for(tmp_path / "report.json") == tmp_path / "manifest.json"
    assert rp.manifest_path_for(tmp_path / "report_007.json") == tmp_path / "manifest_007.json"
    with pytest.raises(ValueError):
        rp.manifest_path_for(tmp_path / "other.json")


def test_find_latest(tmp_path):
    assert rp.find_latest(tmp_path / "nope") is None
    assert rp.find_latest(tmp_path) is None
    touch(tmp_path / "2026-01-01", "report_005.json")
    touch(tmp_path / "2026-01-03", "manifest.json")  # no report: skipped
    (tmp_path / "scratch").mkdir()
    touch(tmp_path / "scratch", "report_009.json")  # not a date folder
    assert rp.find_latest(tmp_path) == tmp_path / "2026-01-01" / "report_005.json"
    touch(tmp_path / "2026-01-02", "report.json")
    touch(tmp_path / "2026-01-02", "report_002.json")
    assert rp.find_latest(tmp_path) == tmp_path / "2026-01-02" / "report_002.json"


def test_find_latest_compares_numerically_past_999(tmp_path):
    day = tmp_path / "2026-01-02"
    for n in (1, 2, 999, 1000, 1001):
        touch(day, rp.name_for(n))
    assert rp.find_latest(tmp_path) == day / "report_1001.json"
    touch(day, rp.name_for(1002))
    assert rp.find_latest(tmp_path).name == "report_1002.json"


# --- writing ----------------------------------------------------------------


def test_write_and_load(tmp_path):
    folder = tmp_path / "runs" / "2026-01-02"
    r1 = make()
    p1 = rp.write(r1, folder)
    assert p1.name == "report.json" and r1.sequence == 1
    r2 = full_report()
    p2 = rp.write(r2, folder)
    assert p2.name == "report_002.json" and r2.sequence == 2
    assert json.loads(p1.read_text("utf-8"))["sequence"] == 1
    assert rp.load(p2).sequence == 2
    assert rp.find_latest(tmp_path / "runs") == p2
    assert list(folder.glob("*.tmp*")) == []


def test_write_invalid_report_leaves_nothing(tmp_path):
    with pytest.raises(rp.ReportInvalid):
        rp.write(make(started_at=END, ended_at=START), tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_load_errors(tmp_path):
    with pytest.raises(rp.ReportInvalid):
        rp.load(tmp_path / "missing.json")
    bad = tmp_path / "report.json"
    bad.write_text("{not json", encoding="utf-8")
    with pytest.raises(rp.ReportInvalid):
        rp.load(bad)


def _fail_replace(*_a, **_k):
    raise OSError("disk says no")


def test_atomic_write_failure_leaves_no_final_name(tmp_path, monkeypatch):
    monkeypatch.setattr(os, "replace", _fail_replace)
    with pytest.raises(store.FileWriteFailed):
        rp.write(make(), tmp_path)
    assert not (tmp_path / "report.json").exists()
    assert list(tmp_path.iterdir()) == []  # temp file cleaned up too


def test_atomic_failure_keeps_existing_report(tmp_path, monkeypatch):
    rp.write(make(), tmp_path)
    before = (tmp_path / "report.json").read_bytes()
    monkeypatch.setattr(os, "replace", _fail_replace)
    with pytest.raises(store.FileWriteFailed):
        rp.write(make(), tmp_path)
    assert (tmp_path / "report.json").read_bytes() == before
    assert not (tmp_path / "report_002.json").exists()


def test_write_or_degrade_success_keeps_code(tmp_path, capsys):
    for code in (0, 1, 3):
        assert rp.write_or_degrade(make(), tmp_path, code) == code
    assert capsys.readouterr().err == ""


def test_write_or_degrade_failure_maps_zero_to_one(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(os, "replace", _fail_replace)
    assert rp.write_or_degrade(make(), tmp_path, 0) == 1
    err = capsys.readouterr().err
    assert "report not written" in err
    assert rp.write_or_degrade(make(), tmp_path, 1) == 1
    assert rp.write_or_degrade(make(), tmp_path, 3) == 3
    assert list(tmp_path.iterdir()) == []


def test_write_or_degrade_invalid_report(tmp_path, capsys):
    bad = make(started_at=END, ended_at=START)
    assert rp.write_or_degrade(bad, tmp_path, 0) == 1
    assert "report not written" in capsys.readouterr().err


# --- no leaks ---------------------------------------------------------------


def test_clean_detail_strips_paths_and_truncates():
    out = rp.clean_detail(f"cannot open {FAKE_PATH} now")
    assert "placeholder-user" not in out and "C:" not in out and "<path>" in out
    assert "<path>" in rp.clean_detail("see /home/someone/file.wav please")
    assert "someone" not in rp.clean_detail("see /home/someone/file.wav please")
    assert "server" not in rp.clean_detail("\\\\server\\share\\x.wav")
    assert rp.clean_detail("a\n  b\t c") == "a b c"
    assert len(rp.clean_detail("x" * 1000)) == rp.DETAIL_MAX
    assert rp.clean_detail("ratio 3/4 ok") == "ratio 3/4 ok"


def test_dumped_json_has_no_path_or_secret_values(tmp_path):
    r = make(
        exit_code=3,
        stopped={"error": "settings-invalid", "detail": f"bad value term-a in {FAKE_PATH}"},
        failed=[{"side": "s1", "error": "step-failed", "detail": f"read {FAKE_PATH}\nfailed"}],
    )
    # Values the report must never carry are only ever reachable through details.
    path = rp.write(r, tmp_path)
    text = path.read_text("utf-8")
    assert "placeholder-user" not in text and "secret-folder" not in text
    assert "C:\\\\" not in text and "C:/" not in text
    doc = json.loads(text)
    assert "<path>" in doc["stopped"]["detail"]
    assert "<path>" in doc["failed"][0]["detail"]
    assert "\n" not in doc["failed"][0]["detail"]
    # Only the documented keys exist: no settings, transcript or term fields.
    assert set(doc) == {
        "format", "sequence", "startedAt", "endedAt", "remote", "exitCode", "replacedStalePid",
        "staleLockReplaced", "stopped", "processed", "withheld", "failed", "notes",
        "decisionProblems", "decisionsApplied", "publish",
    }


def test_extra_input_keys_are_not_dumped():
    r = make(
        processed=[{"side": "s1", "work": "screen", "transcript": "line-one-text", "term": "term-a"}],
        withheld=[{"side": "s1", "stem": "voice", "reason": "r", "term": "term-a"}],
        notes=[{"side": "s1", "note": "no-key", "transcript": "line-one-text"}],
        decisions_applied=[{"side": "s1", "stem": "v", "decision": "publish", "term": "term-a"}],
    )
    text = json.dumps(rp.to_dict(r))
    assert "term-a" not in text and "line-one-text" not in text


def test_to_dict_copies_lists():
    r = make(processed=[{"side": "s1", "work": "separate"}])
    doc = rp.to_dict(r)
    doc["processed"].append({"side": "x", "work": "screen"})
    assert len(r.processed) == 1
