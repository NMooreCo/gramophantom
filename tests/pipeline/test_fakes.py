"""Tests for the synthetic generator and the fakes (task 1.3; R17.2, R17.3)."""

import numpy as np
from hypothesis import given, settings

from pipeline.separator import (
    Audio,
    ChunkSettings,
    InstrumentRequest,
    Separator,
)

from .fakes import (
    FakeCatalogRunner,
    FakePidProbe,
    FakeScorer,
    FakeSeparator,
    FakeTranscriber,
    Segment,
)
from .synthetic import make_record, records


@settings(max_examples=100)
@given(records(max_sec=3.0))
def test_record_parts_add_up_to_the_mix(rec):
    """R17.2: the mix is voice + band + noise, parts are known."""
    total = rec.band + rec.noise
    if rec.voice is not None:
        total = total + rec.voice
    assert np.allclose(rec.mix, total, atol=1e-6)
    assert 1 <= len(rec.parts) <= 4
    assert rec.mix.dtype == np.float32


def test_personnel_uses_catalog_form():
    rec = make_record(1, n_parts=2)
    assert rec.personnel.startswith("Player A (instrumentalist : ")


def test_fake_separator_returns_known_parts():
    rec = make_record(2, duration_sec=1.0, n_parts=3, with_voice=True, rate=48000)
    fake = FakeSeparator(rec)
    assert isinstance(fake, Separator)
    gained = Audio(rec.mix)
    voice = fake.voice(gained, vocal=True)
    assert voice is not None and np.array_equal(voice.samples, rec.voice)
    assert fake.voice(gained, vocal=False) is None
    choice = fake.band(gained, voice)
    assert np.array_equal(choice.audio.samples, rec.band)
    res = fake.instruments(choice.audio, [InstrumentRequest("banjo", "banjo")], ChunkSettings())
    assert res[0].status == "ok" and res[0].audio.n_samples == gained.n_samples


def test_fake_separator_near_silent_on_request():
    rec = make_record(3, n_parts=1, with_voice=True)
    fake = FakeSeparator(rec, silent_voice=True, silent_instruments=True)
    voice = fake.voice(Audio(rec.mix), vocal=True)
    assert voice is not None and np.max(np.abs(voice.samples)) < 1e-5
    res = fake.instruments(Audio(rec.band), [InstrumentRequest("banjo", "banjo")], ChunkSettings())
    assert res[0].status == "silent-chunk"


def test_fake_runner_records_args_and_never_starts_npm():
    runner = FakeCatalogRunner(remote=False)
    assert runner.queue() is True
    runner.publish("m.json")
    assert runner.calls == [
        ["npm", "run", "catalog:queue"],
        ["npm", "run", "catalog:publish", "--", "m.json"],
    ]
    remote = FakeCatalogRunner(remote=True)
    remote.queue()
    assert remote.calls[0][-2:] == ["--", "--remote"]


def test_fake_transcriber_scorer_and_pid_probe():
    t = FakeTranscriber([Segment(0.0, 1.0, "term-a here")])
    assert t.transcribe(Audio(np.zeros(4, np.float32)))[0].text == "term-a here"
    assert t.calls == 1
    s = FakeScorer()
    assert s.score("clean") is None and s.score("voice").leak_db == 60.0
    p = FakePidProbe({10})
    assert p(10) and not p(11) and p.asked == [10, 11]
