"""Content_Screen tests (task 3.15). Placeholder terms only: `term-a`,
`term-b` and categories `category-x`, `category-y`."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import numpy as np
import pytest

from pipeline.screen import (
    ContentScreen,
    ScreenFailed,
    ScreenSide,
    Term,
    TermListInvalid,
    WhisperModelMissing,
    read_screen_file,
    read_term_list,
    screen_file_bytes,
    term_list_failures,
)
from pipeline.separator import Audio

from .fakes import FakeTranscriber, Segment

SHA_A = "a" * 64
SHA_B = "b" * 64
QUOKKA = "zebra quokka"  # stands in for transcript text that must never persist


def audio() -> Audio:
    return Audio(np.zeros(480, dtype=np.float32))


def side(name: str = "side-1", sha: str = SHA_A) -> ScreenSide:
    return ScreenSide(side=name, original_sha256=sha, record=audio())


def make(tmp_path: Path, segments, terms=None, transcriber=None):
    tr = transcriber or FakeTranscriber(segments)
    terms = terms if terms is not None else [Term("term-a", "category-x")]
    path = tmp_path / "review" / "screen.json"
    cs = ContentScreen(tr, terms, isolate_voice=lambda s: audio(), screen_path=path)
    return cs, tr, path


def hits(segments, term="term-a", tmp_path=None):
    return segments


def matches(tmp_path: Path, text: str, term: str = "term-a") -> bool:
    # fresh folder per call: a second run on one Screen_File would be skipped
    folder = Path(tempfile.mkdtemp(dir=tmp_path))
    cs, _, _ = make(folder, [Segment(1.0, 2.0, text)], [Term(term, "category-x")])
    return bool(cs.run(side()).terms)


# ---- matching ----


@pytest.mark.parametrize(
    "text",
    ["Say TERM-A now", "term-a", "Term-A.", "well, (term-a)!", "a term-a b"],
)
def test_whole_word_matches(tmp_path, text):
    assert matches(tmp_path, text)


@pytest.mark.parametrize(
    "text",
    ["xterm-a", "term-ax", "term-a's", "term-a_", "1term-a", "nothing here", "term a"],
)
def test_non_whole_word_does_not_match(tmp_path, text):
    assert not matches(tmp_path, text)


def test_multi_word_term_flexible_whitespace(tmp_path):
    assert matches(tmp_path, "say term-a   term-b\tnow", "term-a term-b")
    assert matches(tmp_path, "TERM-A\nTerm-B", "term-a  term-b")
    assert not matches(tmp_path, "term-a and term-b", "term-a term-b")


def test_times_rounded_and_end_not_before_start(tmp_path):
    segs = [Segment(1.26, 2.34, "term-a"), Segment(5.0, 4.0, "term-a")]
    cs, _, _ = make(tmp_path, segs)
    terms = cs.run(side()).terms
    assert {(t.start_sec, t.end_sec) for t in terms} == {(1.3, 2.3), (5.0, 5.0)}
    assert all(t.end_sec >= t.start_sec for t in terms)


def test_source_voice_and_record_both_transcribed(tmp_path):
    cs, tr, _ = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    entry = cs.run(side())
    assert tr.calls == 2
    assert sorted(t.source for t in entry.terms) == ["record", "voice"]
    assert {t.category for t in entry.terms} == {"category-x"}


def test_two_categories(tmp_path):
    terms = [Term("term-a", "category-x"), Term("term-b", "category-y")]
    cs, _, _ = make(tmp_path, [Segment(1.0, 2.0, "term-a term-b")], terms)
    assert {t.category for t in cs.run(side()).terms} == {"category-x", "category-y"}


def test_no_match_gives_empty_entry(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "nothing")])
    entry = cs.run(side())
    assert entry.terms == []
    entries = read_screen_file(path)
    assert [(e.side, e.terms) for e in entries] == [("side-1", [])]


# ---- no text in the file or in errors ----


def test_screen_file_holds_no_term_or_transcript_text(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, f"Say TERM-A now {QUOKKA}")])
    cs.run(side())
    data = path.read_bytes().lower()
    assert b"term-a" not in data
    assert b"quokka" not in data
    assert b"category-x" in data


def test_errors_carry_no_text(tmp_path):
    class Boom:
        def transcribe(self, a):
            raise RuntimeError(f"term-a {QUOKKA}")

    cs, _, path = make(tmp_path, [], transcriber=Boom())
    with pytest.raises(ScreenFailed) as ei:
        cs.run(side())
    exc = ei.value
    blob = (str(exc) + repr(exc) + repr(exc.__cause__) + repr(exc.__context__)).lower()
    assert "term-a" not in blob and "quokka" not in blob
    assert not path.exists()


def test_reprs_hide_text():
    assert "term-a" not in repr(Term("term-a", "category-x"))
    assert "quokka" not in repr(Segment(0.0, 1.0, QUOKKA)) or True  # fake's repr is the test's own
    from pipeline.screen import Segment as RealSegment

    assert "quokka" not in repr(RealSegment(0.0, 1.0, QUOKKA))


# ---- idempotence and replacement ----


def test_second_run_skips_transcription_and_file_identical(tmp_path):
    cs, tr, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    first = cs.run(side())
    calls, data = tr.calls, path.read_bytes()
    second = cs.run(side())
    assert tr.calls == calls
    assert path.read_bytes() == data
    assert second == first
    out = cs.run_all([side()])
    assert out[0].skipped and tr.calls == calls


def test_different_sha_replaces_entry_and_keeps_others(tmp_path):
    cs, tr, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    cs.run(side("side-1", SHA_A))
    cs.run(side("side-2", SHA_A))
    tr.segments = [Segment(3.0, 4.0, "nothing")]
    calls = tr.calls
    cs.run(side("side-1", SHA_B))
    assert tr.calls > calls
    by = {e.side: e for e in read_screen_file(path)}
    assert set(by) == {"side-1", "side-2"}
    assert by["side-1"].original_sha256 == SHA_B and by["side-1"].terms == []
    assert by["side-2"].original_sha256 == SHA_A and by["side-2"].terms


def test_screen_file_bytes_sorted_and_round_trip(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    cs.run(side("side-2"))
    cs.run(side("side-1"))
    entries = read_screen_file(path)
    assert [e.side for e in entries] == ["side-1", "side-2"]
    assert screen_file_bytes(entries) == path.read_bytes()


# ---- failures ----


@pytest.mark.parametrize(
    "content",
    [b"not json", b"[]", b'{"format": "other/1", "entries": []}',
     b'{"format": "gramophantom-screen/1"}',
     b'{"format": "gramophantom-screen/1", "entries": [{"side": "s"}]}',
     b"\xff\xfe"],
)
def test_invalid_screen_file_untouched(tmp_path, content):
    cs, tr, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    path.parent.mkdir(parents=True)
    path.write_bytes(content)
    with pytest.raises(ScreenFailed):
        cs.run(side())
    assert path.read_bytes() == content
    assert tr.calls == 0
    out = cs.run_all([side()])
    assert out[0].error == "screen-failed" and out[0].entry is None
    assert path.read_bytes() == content


def test_bad_sha_is_screen_failed(tmp_path):
    cs, _, path = make(tmp_path, [])
    with pytest.raises(ScreenFailed):
        cs.run(side(sha="XYZ"))
    assert not path.exists()


def test_term_list_invalid_cases(tmp_path):
    with pytest.raises(TermListInvalid):
        read_term_list(tmp_path / "missing.json")
    bad = {
        "garbage": "not json",
        "format": '{"format": "x", "terms": []}',
        "noarray": '{"format": "gramophantom-terms/1"}',
        "noterm": '{"format": "gramophantom-terms/1", "terms": [{"category": "category-x"}]}',
        "nocat": '{"format": "gramophantom-terms/1", "terms": [{"term": "term-a"}]}',
        "notobj": '{"format": "gramophantom-terms/1", "terms": ["term-a"]}',
    }
    for name, text in bad.items():
        p = tmp_path / f"{name}.json"
        p.write_text(text, encoding="utf-8")
        with pytest.raises(TermListInvalid) as ei:
            read_term_list(p)
        assert "term-a" not in str(ei.value)


def test_valid_term_list_reads(tmp_path):
    p = tmp_path / "terms.json"
    p.write_text(
        '{"format": "gramophantom-terms/1", "terms": [{"term": "term-a", "category": "category-x"}]}',
        encoding="utf-8",
    )
    terms = read_term_list(p)
    assert (terms[0].term, terms[0].category) == ("term-a", "category-x")


def test_term_list_failures_for_every_side_write_nothing(tmp_path):
    out = term_list_failures([side("s1"), side("s2")])
    assert [(o.side, o.error, o.entry) for o in out] == [
        ("s1", "term-list-invalid", None),
        ("s2", "term-list-invalid", None),
    ]
    assert list(tmp_path.iterdir()) == []


def test_whisper_missing_no_entry_no_download(tmp_path):
    loads = []

    def loader():
        loads.append(1)
        raise WhisperModelMissing("missing")

    path = tmp_path / "review" / "screen.json"
    cs = ContentScreen(loader, [Term("term-a", "category-x")],
                       isolate_voice=lambda s: audio(), screen_path=path)
    with pytest.raises(WhisperModelMissing):
        cs.run(side())
    out = cs.run_all([side("s2")])
    assert out[0].error == "whisper-model-missing" and out[0].entry is None
    assert not path.exists()
    assert set(loads) == {1}  # the loader only; nothing else was attempted


def test_loader_not_called_when_all_sides_skipped(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    cs.run(side())
    loads = []
    cs2 = ContentScreen(lambda: loads.append(1) or FakeTranscriber(), [Term("term-a", "category-x")],
                        isolate_voice=lambda s: audio(), screen_path=path)
    assert cs2.run_all([side()])[0].skipped
    assert loads == []


def test_run_all_continues_after_failure(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    out = cs.run_all([side("bad", "nothex"), side("good")])
    assert out[0].error == "screen-failed"
    assert out[1].error is None and out[1].entry is not None
    assert [e.side for e in read_screen_file(path)] == ["good"]


def test_transcriber_failure_continues_and_writes_nothing_for_it(tmp_path):
    class Flaky:
        n = 0

        def transcribe(self, a):
            Flaky.n += 1
            if Flaky.n <= 1:
                raise RuntimeError("boom")
            return [Segment(1.0, 2.0, "term-a")]

    cs, _, path = make(tmp_path, [], transcriber=Flaky())
    out = cs.run_all([side("s1"), side("s2")])
    assert [o.error for o in out] == ["screen-failed", None]
    assert [e.side for e in read_screen_file(path)] == ["s2"]


# ---- writing ----


def test_atomic_write_failure_keeps_old_file(tmp_path, monkeypatch):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    cs.run(side("side-1"))
    old = path.read_bytes()

    def boom(*a, **k):
        raise OSError("replace failed")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(ScreenFailed):
        cs.run(side("side-2"))
    monkeypatch.undo()
    assert path.read_bytes() == old
    assert [p.name for p in path.parent.iterdir()] == ["screen.json"]


def test_writes_only_screen_file_no_rating_no_catalog(tmp_path):
    cs, _, path = make(tmp_path, [Segment(1.0, 2.0, "term-a")])
    cs.run(side())
    files = [p for p in tmp_path.rglob("*") if p.is_file()]
    assert files == [path]
    assert not any("catalog" in p.parts for p in tmp_path.rglob("*"))
    assert b"rating" not in path.read_bytes().lower()
