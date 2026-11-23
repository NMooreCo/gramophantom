"""Per-file mastering: a ceiling of -1 dBFS for every written file, WAV and MP3.

Why it exists. The shared gain (`mixes.shared_gain`) is worked out from the
Gained_Original alone, so the original peaks at -1 dBFS. A separated stem or
the restored clean mix is a different signal and can peak higher: on Down Home
Blues the band peaks at +1.2 dBFS and the 24-bit export clipped it at 0 dBFS.
The MP3 of a file can also overshoot its WAV.

The fix keeps the shared gain and adds a per-file attenuation, never a boost:

    gain_k = 0                          when the file's peak is already at or under the ceiling
    gain_k = ceiling - margin - peak_k  otherwise

The MP3 is then encoded and read back; if it peaks above the ceiling the file's
gain is lowered by the excess and both files are written again. The gain of
each file is returned so the caller can record it. Dust is built last, from
the written voice and band with their gains undone, so
`voice / g_voice + band / g_band + dust / g_dust` still adds back up to the
Gained_Original (P8) on the unscaled signals.

numpy and soundfile only.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import mixes

CEILING_DBFS = -1.0
# Files that need attenuation land this far under the ceiling, so 24-bit rounding and the
# MP3 read-back can never put a peak above -1.0.
MARGIN_DB = 0.05
MAX_ROUNDS = 8
CEILING_NOT_REACHED = "ceiling-not-reached"

PeakReader = Callable[[Path], float]


class MasterError(Exception):
    """The MP3 of a file kept peaking above the ceiling. `code` is the Side error name."""

    code = CEILING_NOT_REACHED


def ceiling_gain_db(x: np.ndarray, ceiling_dbfs: float = CEILING_DBFS) -> float:
    """dB to add so `x` peaks at or under `ceiling_dbfs`. Zero or negative, never a boost."""
    peak = mixes.peak_dbfs(x)
    if peak == float("-inf") or peak <= ceiling_dbfs:
        return 0.0
    return ceiling_dbfs - MARGIN_DB - peak


@dataclass(frozen=True)
class MasteredFile:
    kind: str
    gain_db: float  # applied to the unscaled signal before writing; 0.0 when none was needed
    peak_before_dbfs: float  # of the unscaled signal
    wav_peak_dbfs: float  # of the WAV as written
    mp3_peak_dbfs: float  # of the MP3 as decoded to float
    wav_path: Path
    mp3_path: Path

    def as_json(self) -> dict[str, float]:
        return {
            "gainDb": self.gain_db,
            "peakBeforeDbfs": self.peak_before_dbfs,
            "wavPeakDbfs": self.wav_peak_dbfs,
            "mp3PeakDbfs": self.mp3_peak_dbfs,
        }


def write_mastered(
    folder: Path,
    kind: str,
    unscaled: np.ndarray,
    tags: mixes.Tags,
    encoder: mixes.Mp3Encoder,
    *,
    peak_reader: PeakReader = mixes.read_peak_dbfs,
    ceiling_dbfs: float = CEILING_DBFS,
) -> MasteredFile:
    """Write `<folder>/<kind>.wav` and `.mp3` with the smallest gain that keeps both under the ceiling."""
    gain = ceiling_gain_db(unscaled, ceiling_dbfs)
    before = mixes.peak_dbfs(unscaled)
    for _ in range(MAX_ROUNDS):
        written = mixes.write_stems(folder, {kind: mixes.apply_gain(unscaled, gain)}, tags, encoder)[kind]
        wav_peak = peak_reader(written.wav_path)
        mp3_peak = peak_reader(written.mp3_path)
        worst = max(wav_peak, mp3_peak)
        if worst <= ceiling_dbfs:
            return MasteredFile(kind, gain, before, wav_peak, mp3_peak, written.wav_path, written.mp3_path)
        gain -= (worst - ceiling_dbfs) + MARGIN_DB
    for p in (folder / f"{kind}.wav", folder / f"{kind}.mp3"):
        p.unlink(missing_ok=True)
    raise MasterError(f"{kind}: still over {ceiling_dbfs} dBFS after {MAX_ROUNDS} rounds")


def master_side(
    folder: Path,
    gained: np.ndarray,
    parts: Mapping[str, np.ndarray],
    tags: mixes.Tags,
    encoder: mixes.Mp3Encoder,
    *,
    peak_reader: PeakReader = mixes.read_peak_dbfs,
    ceiling_dbfs: float = CEILING_DBFS,
) -> dict[str, MasteredFile]:
    """Write every part, then the dust. `parts` are unscaled signals at the shared gain.

    Dust is the Gained_Original minus the voice and band files as written, with their
    per-file gains undone, so it carries the 24-bit rounding of those files.
    """
    out: dict[str, MasteredFile] = {}
    for kind, samples in parts.items():
        out[kind] = write_mastered(
            folder, kind, samples, tags, encoder, peak_reader=peak_reader, ceiling_dbfs=ceiling_dbfs
        )
    written = {
        k: mixes.WrittenStem(k, m.wav_path, m.mp3_path) for k, m in out.items() if k in ("voice", "band")
    }
    residual = mixes.dust(gained, written, {k: out[k].gain_db for k in written})
    out["dust"] = write_mastered(
        folder, "dust", residual, tags, encoder, peak_reader=peak_reader, ceiling_dbfs=ceiling_dbfs
    )
    return out


def undo_gain(samples: np.ndarray, gain_db: float) -> np.ndarray:
    """The unscaled signal of a file written with `gain_db` (float64)."""
    return samples.astype(np.float64) / 10.0 ** (gain_db / 20.0)
