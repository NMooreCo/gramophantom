"""Whisper loader and transcriber (task 5.10): fake pipeline, no model, no network."""

from __future__ import annotations

import socket

import numpy as np
import pytest

from pipeline import screen
from pipeline.screen import (
    ScreenFailed,
    WhisperModelMissing,
    WhisperTranscriber,
    find_whisper_snapshot,
    load_whisper,
)
from pipeline.separator import Audio


def _no_network(*a, **k):
    raise AssertionError("network attempted")


def test_missing_cache_raises_without_network(tmp_path, monkeypatch):
    monkeypatch.setenv("HF_HUB_CACHE", str(tmp_path))
    monkeypatch.setattr(socket, "socket", _no_network)
    monkeypatch.setattr(socket, "create_connection", _no_network)
    monkeypatch.setattr(screen, "_whisper_cache", None)
    with pytest.raises(WhisperModelMissing) as ei:
        load_whisper()
    assert ei.value.code == "whisper-model-missing"
    with pytest.raises(WhisperModelMissing):
        find_whisper_snapshot()


def test_incomplete_snapshot_is_missing(tmp_path):
    snap = tmp_path / "models--openai--whisper-large-v3" / "snapshots" / "abc"
    snap.mkdir(parents=True)
    (snap / "config.json").write_text("{}")
    with pytest.raises(WhisperModelMissing):
        find_whisper_snapshot(tmp_path)


def test_complete_snapshot_found_via_ref(tmp_path):
    repo = tmp_path / "models--openai--whisper-large-v3"
    snap = repo / "snapshots" / "abc"
    snap.mkdir(parents=True)
    (repo / "refs").mkdir()
    (repo / "refs" / "main").write_text("abc")
    for n in ("config.json", "model.safetensors", "tokenizer.json", "preprocessor_config.json"):
        (snap / n).write_text("x")
    assert find_whisper_snapshot(tmp_path) == snap


def _audio(sec: float) -> Audio:
    return Audio(np.zeros(int(48000 * sec), dtype=np.float32))


def test_transcribe_maps_chunks_and_resamples():
    seen = {}

    def pipe(inp, **kw):
        seen["n"] = len(inp["raw"])
        seen["rate"] = inp["sampling_rate"]
        seen["kw"] = kw
        return {"chunks": [{"timestamp": (0.0, 1.5), "text": " a"}, {"timestamp": (2.0, None), "text": "b"}]}

    segs = WhisperTranscriber(pipe).transcribe(_audio(3.0))
    assert seen["rate"] == 16000 and abs(seen["n"] - 48000) <= 2
    g = seen["kw"]["generate_kwargs"]
    assert g["language"] == "en" and g["no_speech_threshold"] == 0.6 and len(g["temperature"]) > 1
    assert seen["kw"]["return_timestamps"] is True and "chunk_length_s" not in seen["kw"]
    assert g["compression_ratio_threshold"] == 2.4 and g["logprob_threshold"] == -1.0
    assert [(s.start, s.end) for s in segs] == [(0.0, 1.5), (2.0, 3.0)]
    assert segs[0].text == " a"


def test_long_clip_is_one_call_without_chunking():
    calls = []

    def pipe(inp, **kw):
        calls.append((len(inp["raw"]), kw))
        return {"chunks": [{"timestamp": (0.0, 40.0), "text": "a"}, {"timestamp": (40.0, 75.0), "text": "b"}]}

    segs = WhisperTranscriber(pipe).transcribe(_audio(75.0))
    assert len(calls) == 1 and abs(calls[0][0] - 75 * 16000) <= 2
    assert "chunk_length_s" not in calls[0][1] and "stride_length_s" not in calls[0][1]
    assert [(s.start, s.end) for s in segs] == [(0.0, 40.0), (40.0, 75.0)]


def test_segment_times_clamped_to_clip():
    def pipe(inp, **kw):
        return {"chunks": [{"timestamp": (60.0, 89.98), "text": "a"}, {"timestamp": (80.0, 90.0), "text": "b"}]}

    segs = WhisperTranscriber(pipe).transcribe(_audio(75.0))
    assert [(s.start, s.end) for s in segs] == [(60.0, 75.0), (75.0, 75.0)]


def test_failure_message_holds_no_text():
    def pipe(inp, **kw):
        raise RuntimeError("secret transcript words")

    with pytest.raises(ScreenFailed) as ei:
        WhisperTranscriber(pipe).transcribe(_audio(1.0))
    assert "secret" not in str(ei.value) and ei.value.__cause__ is None


def test_empty_audio_is_empty_list():
    assert WhisperTranscriber(lambda *a, **k: 1 / 0).transcribe(_audio(0.0)) == []
