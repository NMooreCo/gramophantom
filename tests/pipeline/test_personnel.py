"""Personnel strings to instrument requests (task 3.13)."""

from __future__ import annotations

from pipeline.personnel import instrument_requests, stem_kind
from pipeline.separator import InstrumentRequest


def test_basic_form_gives_slug_and_lowercase_prompt() -> None:
    out = instrument_requests(["Coleman Hawkins (instrumentalist : Tenor Saxophone)"])
    assert out == [InstrumentRequest(kind="tenor-saxophone", prompt="tenor saxophone")]


def test_text_after_the_bracket_is_ignored() -> None:
    out = instrument_requests(["(instrumentalist : cornet) and others, 1925"])
    assert [r.kind for r in out] == ["cornet"]


def test_duplicates_merged_and_first_seen_order() -> None:
    out = instrument_requests([
        "A (instrumentalist : banjo)",
        "B (instrumentalist : Cornet)",
        "C (instrumentalist : BANJO)",
        "D (instrumentalist : clarinet)",
        "E (instrumentalist : cornet)",
    ])
    assert [r.kind for r in out] == ["banjo", "cornet", "clarinet"]


def test_vocal_only_and_plain_entries_ignored() -> None:
    out = instrument_requests([
        "Bessie Smith (vocalist)",
        "Someone (vocalist : contralto)",
        "Just A Name",
        "",
    ])
    assert out == []


def test_name_length_limit_is_40() -> None:
    ok = "a" * 40
    too_long = "b" * 41
    out = instrument_requests([
        f"X (instrumentalist : {too_long})",
        f"Y (instrumentalist : {ok})",
    ])
    assert [r.kind for r in out] == [ok]


def test_punctuation_and_hyphens_slugged() -> None:
    out = instrument_requests([
        "X (instrumentalist : E-flat   clarinet!)",
        "Y (instrumentalist : slide--whistle, toy)",
    ])
    assert [r.kind for r in out] == ["e-flat-clarinet", "slide-whistle-toy"]
    assert [r.prompt for r in out] == ["e flat clarinet", "slide whistle toy"]


def test_name_with_no_alphanumerics_skipped() -> None:
    assert instrument_requests(["X (instrumentalist : ---)"]) == []


def test_stem_kind_prefix() -> None:
    assert stem_kind(InstrumentRequest(kind="tenor-saxophone", prompt="tenor saxophone")) == (
        "instrument-tenor-saxophone"
    )
