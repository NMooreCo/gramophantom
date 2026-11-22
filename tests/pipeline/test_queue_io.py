"""Queue_File reader cases (gramophantom-queue/1)."""

from __future__ import annotations

import json

import pytest

from pipeline import queue_io
from pipeline.queue_io import QueueError, read


def _write(tmp_path, obj, raw=None):
    p = tmp_path / "queue.json"
    p.write_text(raw if raw is not None else json.dumps(obj), encoding="utf-8")
    return p


def _q(**kw):
    return {"format": queue_io.QUEUE_FORMAT, "separate": [], "transcripts": [], **kw}


def _code(p):
    with pytest.raises(QueueError) as e:
        read(p)
    return e.value.code


def test_valid_queue(tmp_path):
    q = read(_write(tmp_path, _q(separate=[{"side": "side-a", "sourceUrl": "https://example.test/a"}],
                                 transcripts=[{"side": "side-b"}])))
    assert [e.side for e in q.separate] == ["side-a"]
    assert q.separate[0].source_url == "https://example.test/a"
    assert [e.side for e in q.transcripts] == ["side-b"]
    assert q.transcripts[0].source_url is None


def test_missing_file(tmp_path):
    assert _code(tmp_path / "nope.json") == "queue-missing"


def test_invalid_json(tmp_path):
    assert _code(_write(tmp_path, None, raw="{not json")) == "queue-invalid-json"


@pytest.mark.parametrize("obj", [{"format": "other/9", "separate": [], "transcripts": []},
                                 {"separate": [], "transcripts": []}, [], "text"])
def test_unknown_format(tmp_path, obj):
    assert _code(_write(tmp_path, obj)) == "queue-unknown-format"


@pytest.mark.parametrize("key", ["separate", "transcripts"])
@pytest.mark.parametrize("bad", ["missing", {"side": "a"}, "side-a", None, 3])
def test_list_missing_or_not_array(tmp_path, key, bad):
    obj = _q()
    if bad == "missing":
        del obj[key]
    else:
        obj[key] = bad
    assert _code(_write(tmp_path, obj)) == "queue-invalid"


@pytest.mark.parametrize("entry", [{}, {"side": 5}, {"side": ""}, {"side": "Bad Side"},
                                   {"side": "-lead"}, {"side": "x" * 101}, "side-a", None, 7])
def test_entry_without_valid_side(tmp_path, entry):
    assert _code(_write(tmp_path, _q(separate=[{"side": "ok"}, entry]))) == "queue-invalid"


def test_duplicate_side_processed_once(tmp_path):
    q = read(_write(tmp_path, _q(separate=[{"side": "a1", "sourceUrl": "u1"}, {"side": "b1"},
                                           {"side": "a1", "sourceUrl": "u2"}],
                                 transcripts=[{"side": "a1"}])))
    assert [e.side for e in q.separate] == ["a1", "b1"]
    assert q.separate[0].source_url == "u1"
    assert [e.side for e in q.transcripts] == ["a1"]  # lists are independent


def test_extra_keys_ignored(tmp_path):
    q = read(_write(tmp_path, _q(extra=1, separate=[{"side": "a1", "note": "x", "sourceUrl": 5}])))
    assert q.separate[0].side == "a1"
    assert q.separate[0].source_url is None
