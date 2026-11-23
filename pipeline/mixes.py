"""Shared gain, written stem files and dust (Requirement 10, task 1.8).

Pure numpy and soundfile. No ffmpeg and no librosa: the MP3 step is a callable
passed in by the caller (the real ffmpeg encoder arrives in task 3).

Flow for one Side:

    gain = shared_gain(original)                    # dB
    gained = apply_gain(original, gain)
    written = write_stems(folder, {"voice": apply_gain(v, gain), ...}, tags, enc)
    d = dust(gained, written)                       # read back from disk
    written.update(write_stems(folder, {"dust": d}, tags, enc))
"""

from __future__ import annotations

import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf

SAMPLE_RATE = 48000
TARGET_PEAK_DBFS = -1.0
FILE_WRITE_FAILED = "file-write-failed"


class FileWriteFailed(Exception):
    """A stem file could not be written. `code` is the Side error name."""

    code = FILE_WRITE_FAILED

    def __init__(self, path: Path, cause: BaseException) -> None:
        super().__init__(f"{FILE_WRITE_FAILED}: {path.name}: {cause}")
        self.path = path
        self.__cause__ = cause


@dataclass(frozen=True)
class Tags:
    """Metadata written into every WAV and MP3 (R10.10)."""

    artist: str
    title: str
    date: str
    credit: str  # credit to UCSB Library's DAHR


@dataclass(frozen=True)
class WrittenStem:
    kind: str
    wav_path: Path
    mp3_path: Path


# encode(wav_path, mp3_tmp_path, tags): must create the MP3 at mp3_tmp_path.
Mp3Encoder = Callable[[Path, Path, Tags], None]


def peak_dbfs(x: np.ndarray) -> float:
    peak = float(np.max(np.abs(x))) if x.size else 0.0
    if peak <= 0.0:
        return float("-inf")
    return 20.0 * float(np.log10(peak))


def shared_gain(x: np.ndarray) -> float:
    """Gain in dB that puts the loudest peak of `x` at -1.0 dBFS.

    A silent input has no peak; its gain is 0.0.
    """
    peak = peak_dbfs(x)
    if peak == float("-inf"):
        return 0.0
    return TARGET_PEAK_DBFS - peak


def apply_gain(x: np.ndarray, gain_db: float) -> np.ndarray:
    """Multiply by 10 ** (gain_db / 20). Same gain for every file of a Side."""
    return (x.astype(np.float64) * 10.0 ** (gain_db / 20.0)).astype(np.float32)


def _tmp_name(final: Path) -> Path:
    return final.with_name(f"{final.name}.tmp-{os.getpid()}")


def _write_wav(path: Path, samples: np.ndarray, tags: Tags) -> None:
    with sf.SoundFile(
        path, mode="w", samplerate=SAMPLE_RATE, channels=1,
        subtype="PCM_24", format="WAV",
    ) as f:
        f.title = tags.title
        f.artist = tags.artist
        f.date = tags.date
        f.comment = tags.credit
        f.write(samples)


def write_stems(
    folder: Path,
    stems: Mapping[str, np.ndarray],
    tags: Tags,
    mp3_encoder: Mp3Encoder,
) -> dict[str, WrittenStem]:
    """Write `<folder>/<kind>.wav` and `<kind>.mp3` for each already-gained stem.

    Each file goes to `<final>.tmp-<pid>` in the same folder and is then moved
    with os.replace. On any failure the temporary files and any final file of
    that kind are removed and FileWriteFailed (code `file-write-failed`) is
    raised. Kinds written before the failing one stay.
    """
    out: dict[str, WrittenStem] = {}
    for kind, samples in stems.items():
        wav = folder / f"{kind}.wav"
        mp3 = folder / f"{kind}.mp3"
        wav_tmp, mp3_tmp = _tmp_name(wav), _tmp_name(mp3)
        try:
            folder.mkdir(parents=True, exist_ok=True)
            _write_wav(wav_tmp, samples, tags)
            # The encoder reads the temp WAV, which holds the final bytes.
            mp3_encoder(wav_tmp, mp3_tmp, tags)
            os.replace(wav_tmp, wav)
            os.replace(mp3_tmp, mp3)
        except Exception as exc:
            for p in (wav_tmp, mp3_tmp, wav, mp3):
                try:
                    p.unlink(missing_ok=True)
                except OSError:
                    pass
            raise FileWriteFailed(wav, exc) from exc
        out[kind] = WrittenStem(kind, wav, mp3)
    return out


def read_back(path: Path) -> np.ndarray:
    """Read a written WAV as float32 mono."""
    data, rate = sf.read(path, dtype="float32", always_2d=False)
    if rate != SAMPLE_RATE or data.ndim != 1:
        raise ValueError(f"{path.name}: expected 48 kHz mono")
    return data


def read_peak_dbfs(path: Path) -> float:
    """Peak in dBFS of an audio file as decoded to float (a WAV, or an MP3 through libsndfile).

    The float decode is not clipped, so an MP3 that overshoots full scale shows a peak above 0.
    """
    data, _rate = sf.read(path, dtype="float32", always_2d=False)
    return peak_dbfs(np.asarray(data))


def dust(
    gained: np.ndarray,
    written_files: Mapping[str, WrittenStem],
    gains_db: Mapping[str, float] | None = None,
) -> np.ndarray:
    """gained - read_back(voice) - read_back(band), from the files on disk.

    `written_files` must hold `band`, and `voice` for a vocal Side. A Side
    without a `voice` entry is not vocal. The 24-bit quantization error of the
    files lands in the result.

    `gains_db` holds the per-file gain that was applied to a file before it was
    written (kind -> dB). The files are read back and that gain is undone, so
    the result is the dust of the unscaled signals and
    `voice / gv + band / gb + dust` adds back up to the Gained_Original.
    """
    if "band" not in written_files:
        raise KeyError("band")
    gains = gains_db or {}
    result = gained.astype(np.float64)
    for kind in ("voice", "band"):
        if kind in written_files:
            part = read_back(written_files[kind].wav_path)
            if part.shape != gained.shape:
                raise ValueError(f"{kind}: length differs from the Gained_Original")
            result = result - part.astype(np.float64) / 10.0 ** (float(gains.get(kind, 0.0)) / 20.0)
    return result.astype(np.float32)
