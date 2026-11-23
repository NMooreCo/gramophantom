# Feature: ear review, property R1 to R6: what `--require-review` publishes
"""The rule of `review_gate.select_for_publish` and the decisions file.

R1  with the review required, a stem is selected exactly when it is approved (and the chosen version exists)
R2  rejected and undecided stems are never selected, whatever the scorer said
R3  a selected stem carries the version the owner chose
R4  an approved stem the scorer withheld is selected, and is marked as an override
R5  an approved stem whose chosen version has no files is not selected and is listed as a problem
R6  with the review not required, decisions change nothing: the scorer's published stems, default version
The decisions file round-trips, is written atomically and refuses damage.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from hypothesis import given, settings, strategies as st

from pipeline import review_gate as rg

SIDES = ["side-a", "side-b", "side-c"]
KINDS = ["voice", "band", "clean", "dust", "instrument-cornet", "instrument-piano"]
STATUSES = ["published", "withheld", "rejected", "failed"]
VERSION_SETS = [
    frozenset({"raw"}),
    frozenset({"raw", "restored"}),
    frozenset({"restored"}),
    frozenset(),
]


@st.composite
def worlds(draw):
    stems = []
    decisions = {}
    for side in SIDES:
        for kind in KINDS:
            if not draw(st.booleans()):
                continue
            stems.append(rg.StemCandidate(side, kind, draw(st.sampled_from(STATUSES)), draw(st.sampled_from(VERSION_SETS))))
            verdict = draw(st.sampled_from([None, "approve", "reject"]))
            if verdict is not None:
                decisions[(side, kind)] = rg.ReviewDecision(
                    side, kind, verdict, draw(st.sampled_from(rg.VERSIONS)), draw(st.text(max_size=20)), "2026-11-22T10:00:00Z"
                )
    return stems, decisions


def key(sel):
    return (sel.side, sel.kind)


@settings(max_examples=200, deadline=None)
@given(world=worlds())
def test_R1_R2_R3_R4_R5_approved_stems_only_in_the_chosen_version(world) -> None:
    stems, decisions = world
    chosen, problems = rg.select_for_publish(stems, decisions, True)
    by_key = {(s.side, s.kind): s for s in stems}
    expected = {
        k for k, d in decisions.items()
        if k in by_key and d.decision == "approve" and d.version in by_key[k].versions
    }
    assert {key(s) for s in chosen} == expected  # R1
    for s in chosen:
        d = decisions[key(s)]
        assert d.decision == "approve"  # R2: nothing rejected or undecided gets through
        assert s.version == d.version  # R3
        assert s.override == (by_key[key(s)].status != "published")  # R4
    missing = {
        k for k, d in decisions.items()
        if k in by_key and d.decision == "approve" and d.version not in by_key[k].versions
    }
    assert {(p.side, p.kind) for p in problems} == missing  # R5
    assert not ({key(s) for s in chosen} & {(p.side, p.kind) for p in problems})


@settings(max_examples=100, deadline=None)
@given(world=worlds())
def test_R2_rejected_and_undecided_never_publish_even_when_the_scorer_published_them(world) -> None:
    stems, decisions = world
    chosen, _ = rg.select_for_publish(stems, decisions, True)
    for s in stems:
        d = decisions.get((s.side, s.kind))
        if d is None or d.decision == "reject":
            assert (s.side, s.kind) not in {key(c) for c in chosen}


@settings(max_examples=100, deadline=None)
@given(world=worlds())
def test_R6_without_the_review_the_decisions_change_nothing(world) -> None:
    stems, decisions = world
    with_d, _ = rg.select_for_publish(stems, decisions, False)
    without_d, _ = rg.select_for_publish(stems, {}, False)
    assert with_d == without_d
    assert {key(s) for s in with_d} == {
        (s.side, s.kind) for s in stems if s.status == "published" and rg.DEFAULT_VERSION in s.versions
    }
    assert all(s.version == rg.DEFAULT_VERSION and not s.override for s in with_d)


@settings(max_examples=50, deadline=None)
@given(world=worlds(), seed=st.randoms())
def test_the_selection_does_not_depend_on_the_order_of_the_stems(world, seed) -> None:
    stems, decisions = world
    shuffled = list(stems)
    seed.shuffle(shuffled)
    assert rg.select_for_publish(stems, decisions, True) == rg.select_for_publish(shuffled, decisions, True)


def test_an_approved_withheld_stem_is_the_owners_override() -> None:
    stems = [rg.StemCandidate("side-a", "band", "withheld", frozenset({"raw"}))]
    d = {("side-a", "band"): rg.ReviewDecision("side-a", "band", "approve", "raw")}
    chosen, problems = rg.select_for_publish(stems, d, True)
    assert chosen == [rg.Selection("side-a", "band", "raw", True)] and problems == []


# ---- the file ----


def test_decisions_round_trip_and_leave_no_temp_file(tmp_path: Path) -> None:
    path = tmp_path / "review" / "decisions.json"
    rg.record_decision(path, rg.ReviewDecision("side-b", "voice", "approve", "restored", "warm", ""))
    rg.record_decision(path, rg.ReviewDecision("side-a", "band", "reject", "raw", "thin"))
    got = rg.read_decisions(path)
    assert set(got) == {("side-a", "band"), ("side-b", "voice")}
    assert got[("side-b", "voice")].version == "restored" and got[("side-b", "voice")].at.endswith("Z")
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert doc["format"] == "gramophantom-decisions/1"
    assert [d["side"] for d in doc["decisions"]] == ["side-a", "side-b"]
    assert {"side", "stem", "decision", "version", "note", "at"} <= set(doc["decisions"][0])
    assert list(path.parent.glob("*.tmp-*")) == []


def test_a_new_decision_replaces_the_old_one_and_clear_removes_it(tmp_path: Path) -> None:
    path = tmp_path / "decisions.json"
    rg.record_decision(path, rg.ReviewDecision("s", "voice", "reject", "raw"))
    rg.record_decision(path, rg.ReviewDecision("s", "voice", "approve", "raw"))
    assert rg.read_decisions(path)[("s", "voice")].decision == "approve"
    rg.clear_decision(path, "s", "voice")
    assert rg.read_decisions(path) == {}


def test_the_file_is_readable_by_the_old_decisions_reader(tmp_path: Path) -> None:
    from pipeline import decisions

    path = tmp_path / "decisions.json"
    rg.record_decision(path, rg.ReviewDecision("s", "band", "approve", "restored", "ok"))
    read = decisions.read(path)
    assert read.problem is None and read.entries == (decisions.Decision("s", "band", "approve"),)


@pytest.mark.parametrize("text", ["not json", "[]", '{"format": "other", "decisions": []}',
                                  '{"format": "gramophantom-decisions/1", "decisions": [{"side": "a"}]}',
                                  '{"format": "gramophantom-decisions/1", "decisions": [{"side":"a","stem":"b","decision":"maybe"}]}'])
def test_a_damaged_file_raises_and_is_not_read_as_nothing_approved(tmp_path: Path, text: str) -> None:
    path = tmp_path / "decisions.json"
    path.write_text(text, encoding="utf-8")
    with pytest.raises(rg.DecisionsFileInvalid):
        rg.read_decisions(path)
    with pytest.raises(rg.DecisionsFileInvalid):
        rg.record_decision(path, rg.ReviewDecision("s", "voice", "approve", "raw"))
    assert path.read_text(encoding="utf-8") == text, "a damaged file is never overwritten"


def test_a_missing_file_is_no_decisions(tmp_path: Path) -> None:
    assert rg.read_decisions(tmp_path / "nope.json") == {}
