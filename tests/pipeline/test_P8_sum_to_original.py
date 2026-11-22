# Feature: pipeline, Property 1: P8 voice + band + dust sum to the Gained_Original
"""P8 (R3.1; Requirement 10 criterion 11): after the shared gain and the 24-bit
export, the files read back from disk add up to the Gained_Original within an
RMS error of -90 dBFS. Holds for vocal and non-vocal records alike."""

from __future__ import annotations

import math
import shutil
import tempfile
from pathlib import Path

import numpy as np
from hypothesis import given, settings, strategies as st

from pipeline import mixes
from pipeline.separator import Audio

from .fakes import FakeSeparator
from .synthetic import make_record

RATE = 48000
TAGS = mixes.Tags(
    artist="Test Artist",
    title="Test Title",
    date="1925",
    credit="UCSB Library, Discography of American Historical Recordings",
)


def copy_encoder(wav: Path, mp3: Path, tags: mixes.Tags) -> None:
    shutil.copyfile(wav, mp3)


def rms_dbfs(x: np.ndarray) -> float:
    r = math.sqrt(float(np.mean(np.square(x.astype(np.float64)))))
    return float("-inf") if r == 0.0 else 20.0 * math.log10(r)


@st.composite
def fast_records(draw):
    return make_record(
        seed=draw(st.integers(0, 2**31 - 1)),
        duration_sec=draw(st.floats(1.0, 2.0)),
        n_parts=draw(st.integers(1, 4)),
        with_voice=draw(st.booleans()),
        rate=RATE,
    )


@settings(max_examples=100, deadline=None)
@given(rec=fast_records())
def test_P8_voice_band_dust_sum_to_gained_original_R3_1(rec):
    """P8 / R3.1: voice + band + dust, read back from disk, equals the
    Gained_Original to within -90 dBFS RMS."""
    sep = FakeSeparator(rec)
    vocal = rec.voice is not None
    gain = mixes.shared_gain(rec.mix)
    gained = mixes.apply_gain(rec.mix, gain)
    original = Audio(rec.mix)
    voice = sep.voice(original, vocal=vocal)
    band = sep.band(original, voice).audio

    stems = {}
    if voice is not None:
        stems["voice"] = mixes.apply_gain(voice.samples, gain)
    stems["band"] = mixes.apply_gain(band.samples, gain)

    tmp = tempfile.mkdtemp(prefix="p8-")
    try:
        folder = Path(tmp)
        written = mixes.write_stems(folder, stems, TAGS, copy_encoder)
        d = mixes.dust(gained, written)
        written.update(mixes.write_stems(folder, {"dust": d}, TAGS, copy_encoder))

        total = np.zeros(gained.shape, dtype=np.float64)
        for kind in ("voice", "band", "dust"):
            if kind in written:
                total += mixes.read_back(written[kind].wav_path).astype(np.float64)
        assert ("voice" in written) == vocal
        err = rms_dbfs(total - gained.astype(np.float64))
        assert err <= -90.0, f"P8: RMS error {err:.1f} dBFS"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_P8_shared_gain_puts_peak_at_minus_1_dbfs_R3_1():
    """The shared gain puts the loudest peak at -1.0 dBFS +-0.1 dB."""
    for seed in range(5):
        rec = make_record(seed, duration_sec=1.0, n_parts=3, with_voice=True, rate=RATE)
        gained = mixes.apply_gain(rec.mix, mixes.shared_gain(rec.mix))
        assert abs(mixes.peak_dbfs(gained) - (-1.0)) <= 0.1
