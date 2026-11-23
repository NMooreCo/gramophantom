# Feature: per-file mastering, ceiling and P8 with the recorded gains undone
"""`master.py`: no written file (WAV or MP3) peaks above -1 dBFS, nothing is boosted, a file that
needs no attenuation is untouched, and voice + band + dust still add back up to the Gained_Original
once each file's recorded gain is undone."""

from __future__ import annotations

import math
import shutil
from pathlib import Path

import numpy as np
import soundfile as sf
from hypothesis import given, settings, strategies as st

from pipeline import master, mixes

RATE = mixes.SAMPLE_RATE
TAGS = mixes.Tags("Test Artist", "Test Title", "1925", "DAHR, UCSB Library")


def copy_encoder(wav: Path, mp3: Path, tags: mixes.Tags) -> None:
    shutil.copyfile(wav, mp3)


def loud_encoder(db: float):
    """An encoder that overshoots: its MP3 (a WAV in disguise) is `db` louder than the WAV it was given."""

    def encode(wav: Path, mp3: Path, tags: mixes.Tags) -> None:
        x, _ = sf.read(wav, dtype="float64")
        sf.write(mp3, np.clip(x * 10 ** (db / 20), -1.0, 1.0), RATE, subtype="PCM_24", format="WAV")

    return encode


def rms_dbfs(x: np.ndarray) -> float:
    r = math.sqrt(float(np.mean(np.square(x.astype(np.float64)))))
    return float("-inf") if r == 0.0 else 20.0 * math.log10(r)


def noise(seed: int, peak: float, n: int = RATE // 4) -> np.ndarray:
    x = np.random.default_rng(seed).standard_normal(n)
    return (x / np.max(np.abs(x)) * peak).astype(np.float32)


def test_a_signal_over_full_scale_is_written_under_the_ceiling_without_clipping(tmp_path: Path) -> None:
    x = noise(1, 1.15)  # +1.2 dBFS: the 24-bit export alone would clip it at 0
    m = master.write_mastered(tmp_path, "band", x, TAGS, copy_encoder)
    assert m.peak_before_dbfs > 1.0
    assert m.wav_peak_dbfs <= master.CEILING_DBFS and m.mp3_peak_dbfs <= master.CEILING_DBFS
    assert m.gain_db < 0
    back = mixes.read_back(m.wav_path).astype(np.float64) / 10 ** (m.gain_db / 20)
    assert np.max(np.abs(back - x)) < 1e-5, "nothing was clipped"


def test_a_quiet_file_keeps_gain_zero(tmp_path: Path) -> None:
    x = noise(2, 0.3)
    m = master.write_mastered(tmp_path, "voice", x, TAGS, copy_encoder)
    assert m.gain_db == 0.0
    np.testing.assert_allclose(mixes.read_back(m.wav_path), x, atol=1e-6)


def test_an_mp3_that_overshoots_its_wav_lowers_the_gain_of_both(tmp_path: Path) -> None:
    x = noise(3, 0.85)  # the WAV is at -1.4 dBFS, so it needs no gain by itself
    m = master.write_mastered(tmp_path, "voice", x, TAGS, loud_encoder(1.5))
    assert m.gain_db < 0
    assert m.mp3_peak_dbfs <= master.CEILING_DBFS and m.wav_peak_dbfs <= master.CEILING_DBFS
    assert mixes.read_peak_dbfs(m.mp3_path) <= master.CEILING_DBFS


def test_the_gain_is_never_a_boost() -> None:
    for peak in (0.001, 0.2, 0.89, 0.9, 1.0, 3.0):
        assert master.ceiling_gain_db(noise(4, peak)) <= 0.0
    assert master.ceiling_gain_db(np.zeros(100, dtype=np.float32)) == 0.0


@st.composite
def records(draw):
    n = RATE // 8
    seed = draw(st.integers(0, 2**31 - 1))
    rng = np.random.default_rng(seed)
    voice = (rng.standard_normal(n) * draw(st.floats(0.01, 0.6))).astype(np.float32)
    band = (rng.standard_normal(n) * draw(st.floats(0.01, 0.6))).astype(np.float32)
    clean_extra = draw(st.floats(0.0, 0.5))
    noise_part = (rng.standard_normal(n) * draw(st.floats(0.0, 0.05))).astype(np.float32)
    mix = voice + band + noise_part
    clean = (mix * (1.0 + clean_extra)).astype(np.float32)
    return mix, voice, band, clean


@settings(max_examples=40, deadline=None)
@given(rec=records(), vocal=st.booleans())
def test_P8_holds_on_the_unscaled_signals_and_every_peak_is_under_the_ceiling(rec, vocal, tmp_path_factory) -> None:
    mix, voice, band, clean = rec
    gain = mixes.shared_gain(mix)
    gained = mixes.apply_gain(mix, gain)
    parts = {"band": mixes.apply_gain(band, gain), "clean": mixes.apply_gain(clean, gain)}
    if vocal:
        parts["voice"] = mixes.apply_gain(voice, gain)
    folder = tmp_path_factory.mktemp("master")
    mastered = master.master_side(folder, gained, parts, TAGS, copy_encoder)

    for m in mastered.values():
        assert m.gain_db <= 0.0
        assert mixes.read_peak_dbfs(m.wav_path) <= master.CEILING_DBFS
        assert mixes.read_peak_dbfs(m.mp3_path) <= master.CEILING_DBFS
    total = np.zeros(gained.shape, dtype=np.float64)
    for kind in ("voice", "band", "dust"):
        if kind in mastered:
            total += master.undo_gain(mixes.read_back(mastered[kind].wav_path), mastered[kind].gain_db)
    assert rms_dbfs(total - gained.astype(np.float64)) <= -90.0
    assert ("voice" in mastered) == vocal


def test_dust_with_gains_undoes_them(tmp_path: Path) -> None:
    gained = noise(5, 0.5)
    voice, band = gained * 0.4, gained * 0.3
    w = mixes.write_stems(tmp_path, {"voice": mixes.apply_gain(voice, -3.0), "band": mixes.apply_gain(band, -6.0)}, TAGS, copy_encoder)
    got = mixes.dust(gained, w, {"voice": -3.0, "band": -6.0})
    np.testing.assert_allclose(got, gained - voice - band, atol=1e-5)
