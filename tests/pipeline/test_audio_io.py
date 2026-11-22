"""ffmpeg decode, MP3 encode and duration check (task 3.13). Synthetic audio only."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from pipeline.audio_io import (
    DECODE_FAILED,
    MP3_ENCODE_FAILED,
    AudioIOError,
    decode_to_mono48k,
    durations_match,
    make_mp3_encoder,
    mp3_duration_s,
    wav_duration_s,
)
from pipeline.mixes import FileWriteFailed, Tags, write_stems

SR = 48000
TAGS = Tags(
    artist="Test Artist",
    title="Test Title",
    date="1925",
    credit="Transfer: UCSB Library DAHR",
)


@pytest.fixture(scope="module")
def ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if path is None:
        pytest.skip("ffmpeg not found on PATH")
    return path


def tone(seconds: float, rate: int = SR, freq: float = 440.0) -> np.ndarray:
    t = np.arange(int(round(seconds * rate))) / rate
    return (0.5 * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def test_wav_duration_s(tmp_path: Path) -> None:
    p = tmp_path / "a.wav"
    sf.write(p, tone(1.5), SR, subtype="PCM_24")
    assert wav_duration_s(p) == pytest.approx(1.5)


def test_decode_wav_resamples_to_48k_mono_float32(tmp_path: Path, ffmpeg: str) -> None:
    p = tmp_path / "in.wav"
    sf.write(p, tone(1.0, 44100), 44100)
    out = decode_to_mono48k(ffmpeg, p)
    assert out.dtype == np.float32 and out.ndim == 1
    assert abs(out.size - SR) <= 100
    assert 0.3 < float(np.max(np.abs(out))) <= 1.0


def test_decode_stereo_wav_downmixed(tmp_path: Path, ffmpeg: str) -> None:
    p = tmp_path / "st.wav"
    t = tone(0.5)
    sf.write(p, np.stack([t, t], axis=1), SR)
    out = decode_to_mono48k(ffmpeg, p)
    assert out.ndim == 1 and abs(out.size - SR // 2) <= 100


def test_decode_mp3_length(tmp_path: Path, ffmpeg: str) -> None:
    wav = tmp_path / "in.wav"
    mp3 = tmp_path / "in.mp3"
    sf.write(wav, tone(2.0), SR)
    make_mp3_encoder(ffmpeg)(wav, mp3, TAGS)
    out = decode_to_mono48k(ffmpeg, mp3)
    assert out.dtype == np.float32
    assert abs(out.size / SR - 2.0) <= 0.1


def test_missing_file_is_decode_failed(tmp_path: Path, ffmpeg: str) -> None:
    with pytest.raises(AudioIOError) as ei:
        decode_to_mono48k(ffmpeg, tmp_path / "nope.wav")
    assert ei.value.code == DECODE_FAILED


def test_empty_file_is_decode_failed(tmp_path: Path, ffmpeg: str) -> None:
    p = tmp_path / "empty.wav"
    p.write_bytes(b"")
    with pytest.raises(AudioIOError) as ei:
        decode_to_mono48k(ffmpeg, p)
    assert ei.value.code == DECODE_FAILED


def test_bad_ffmpeg_path_is_decode_failed(tmp_path: Path) -> None:
    p = tmp_path / "a.wav"
    sf.write(p, tone(0.1), SR)
    with pytest.raises(AudioIOError) as ei:
        decode_to_mono48k(tmp_path / "no-such-ffmpeg.exe", p)
    assert ei.value.code == DECODE_FAILED


def _ffprobe_bitrate_free_metadata(ffmpeg: str, mp3: Path) -> dict[str, str]:
    proc = subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-i", str(mp3), "-f", "ffmetadata", "-"],
        capture_output=True, check=True,
    )
    tags: dict[str, str] = {}
    for line in proc.stdout.decode("utf-8").splitlines()[1:]:
        if "=" in line:
            k, v = line.split("=", 1)
            tags[k.lower()] = v
    return tags


def test_write_stems_with_real_encoder(tmp_path: Path, ffmpeg: str) -> None:
    folder = tmp_path / "side"
    written = write_stems(folder, {"band": tone(3.0)}, TAGS, make_mp3_encoder(ffmpeg))
    w = written["band"]
    assert w.wav_path.exists() and w.mp3_path.exists()

    # Mono, 48 kHz, duration within 50 ms of the WAV.
    mp3_decoded_s = mp3_duration_s(ffmpeg, w.mp3_path)
    assert abs(mp3_decoded_s - wav_duration_s(w.wav_path)) <= 0.050
    assert durations_match(ffmpeg, w.wav_path, w.mp3_path)

    # 160 kbps mono: read the stream info that ffmpeg prints.
    info = subprocess.run(
        [ffmpeg, "-nostdin", "-i", str(w.mp3_path)], capture_output=True, check=False,
    ).stderr.decode("utf-8", "replace")
    assert "160 kb/s" in info
    assert "mono" in info
    assert "48000 Hz" in info

    tags = _ffprobe_bitrate_free_metadata(ffmpeg, w.mp3_path)
    assert tags["artist"] == TAGS.artist
    assert tags["title"] == TAGS.title
    assert tags["date"] == TAGS.date
    assert tags["comment"] == TAGS.credit


def test_durations_match_false_when_far_apart(tmp_path: Path, ffmpeg: str) -> None:
    wav_a = tmp_path / "a.wav"
    wav_b = tmp_path / "b.wav"
    mp3_b = tmp_path / "b.mp3"
    sf.write(wav_a, tone(1.0), SR)
    sf.write(wav_b, tone(2.0), SR)
    make_mp3_encoder(ffmpeg)(wav_b, mp3_b, TAGS)
    assert not durations_match(ffmpeg, wav_a, mp3_b)


def test_encoder_failure_is_mp3_encode_failed(tmp_path: Path, ffmpeg: str) -> None:
    missing_wav = tmp_path / "missing.wav"
    with pytest.raises(AudioIOError) as ei:
        make_mp3_encoder(ffmpeg)(missing_wav, tmp_path / "o.mp3", TAGS)
    assert ei.value.code == MP3_ENCODE_FAILED


def test_encoder_with_bad_ffmpeg_path_is_mp3_encode_failed(tmp_path: Path) -> None:
    wav = tmp_path / "a.wav"
    sf.write(wav, tone(0.1), SR)
    with pytest.raises(AudioIOError) as ei:
        make_mp3_encoder(tmp_path / "no-such-ffmpeg.exe")(wav, tmp_path / "o.mp3", TAGS)
    assert ei.value.code == MP3_ENCODE_FAILED


def test_write_stems_surfaces_encoder_failure_and_cleans_up(tmp_path: Path) -> None:
    folder = tmp_path / "side"
    enc = make_mp3_encoder(tmp_path / "no-such-ffmpeg.exe")
    with pytest.raises(FileWriteFailed) as ei:
        write_stems(folder, {"band": tone(0.2)}, TAGS, enc)
    cause = ei.value.__cause__
    assert isinstance(cause, AudioIOError) and cause.code == MP3_ENCODE_FAILED
    assert list(folder.iterdir()) == []
