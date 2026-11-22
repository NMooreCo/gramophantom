"""ffmpeg decode, MP3 encode and the MP3/WAV duration check (task 3.12).

The ffmpeg path always comes from the caller (Settings.ffmpeg_path). Commands
are argument lists, never a shell. Only numpy and soundfile are imported.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from pipeline.mixes import Mp3Encoder, Tags

SAMPLE_RATE = 48000
MP3_BITRATE = "160k"
DURATION_TOLERANCE_S = 0.050
DECODE_FAILED = "decode-failed"
MP3_ENCODE_FAILED = "mp3-encode-failed"


class AudioIOError(Exception):
    """`code` is decode-failed or mp3-encode-failed."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


def decode_to_mono48k(ffmpeg_path: str | Path, source: str | Path) -> np.ndarray:
    """Decode any audio file to 48 kHz mono float32 (raw f32le over stdout).

    Raises AudioIOError(decode-failed) on a non-zero exit, a missing ffmpeg or
    zero samples.
    """
    cmd = [
        str(ffmpeg_path), "-nostdin", "-v", "error", "-i", str(source),
        "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "pipe:1",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, check=False)
    except OSError as e:
        raise AudioIOError(DECODE_FAILED, str(e)) from e
    if proc.returncode != 0:
        msg = proc.stderr.decode("utf-8", "replace").strip()[:300]
        raise AudioIOError(DECODE_FAILED, msg or f"exit {proc.returncode}")
    usable = len(proc.stdout) // 4 * 4
    samples = np.frombuffer(proc.stdout[:usable], dtype="<f4").astype(np.float32)
    if samples.size == 0:
        raise AudioIOError(DECODE_FAILED, "zero samples")
    return samples


def make_mp3_encoder(ffmpeg_path: str | Path) -> Mp3Encoder:
    """Return an encoder `(wav_path, mp3_tmp_path, tags) -> None`."""

    def encode_mp3(wav_path: Path, mp3_tmp_path: Path, tags: Tags) -> None:
        cmd = [
            str(ffmpeg_path), "-nostdin", "-v", "error", "-y",
            "-i", str(wav_path), "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
            "-c:a", "libmp3lame", "-b:a", MP3_BITRATE,
            "-metadata", f"artist={tags.artist}",
            "-metadata", f"title={tags.title}",
            "-metadata", f"date={tags.date}",
            "-metadata", f"comment={tags.credit}",
            "-f", "mp3", str(mp3_tmp_path),
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, check=False)
        except OSError as e:
            raise AudioIOError(MP3_ENCODE_FAILED, str(e)) from e
        if proc.returncode != 0:
            msg = proc.stderr.decode("utf-8", "replace").strip()[:300]
            raise AudioIOError(MP3_ENCODE_FAILED, msg or f"exit {proc.returncode}")

    return encode_mp3


def wav_duration_s(wav_path: str | Path) -> float:
    info = sf.info(str(wav_path))
    return info.frames / info.samplerate


def mp3_duration_s(ffmpeg_path: str | Path, mp3_path: str | Path) -> float:
    """Decoded length of the MP3 in seconds (ffprobe-free)."""
    return decode_to_mono48k(ffmpeg_path, mp3_path).size / SAMPLE_RATE


def durations_match(
    ffmpeg_path: str | Path,
    wav_path: str | Path,
    mp3_path: str | Path,
    tolerance_s: float = DURATION_TOLERANCE_S,
) -> bool:
    """True when the MP3 is within `tolerance_s` (50 ms) of the WAV."""
    return abs(mp3_duration_s(ffmpeg_path, mp3_path) - wav_duration_s(wav_path)) <= tolerance_s


__all__ = [
    "AudioIOError", "DECODE_FAILED", "MP3_ENCODE_FAILED", "decode_to_mono48k",
    "make_mp3_encoder", "wav_duration_s", "mp3_duration_s", "durations_match",
]
