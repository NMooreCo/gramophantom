"""Unit tests for pipeline.mixes (task 1.8; R10.3, R10.4, R10.8, R10.9)."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from pipeline import mixes
from pipeline.mixes import FileWriteFailed, Tags

RATE = mixes.SAMPLE_RATE
TAGS = Tags("Example Artist", "Example Title", "1925", "DAHR, UCSB Library")


def copy_encoder(wav: Path, mp3_tmp: Path, tags: Tags) -> None:
    shutil.copyfile(wav, mp3_tmp)


def tone(amp: float, hz: float = 440.0, n: int = RATE // 4) -> np.ndarray:
    t = np.arange(n) / RATE
    return (amp * np.sin(2 * np.pi * hz * t)).astype(np.float32)


def test_shared_gain_puts_peak_at_minus_one_dbfs() -> None:
    x = tone(0.1) + tone(0.05, 1000.0)
    gain = mixes.shared_gain(x)
    assert mixes.peak_dbfs(mixes.apply_gain(x, gain)) == pytest.approx(-1.0, abs=0.1)


def test_no_per_stem_normalization(tmp_path: Path) -> None:
    original = tone(0.4)
    voice, band = original * 0.9, original * 0.1  # band is much quieter
    gain = mixes.shared_gain(original)
    written = mixes.write_stems(
        tmp_path,
        {"voice": mixes.apply_gain(voice, gain), "band": mixes.apply_gain(band, gain)},
        TAGS,
        copy_encoder,
    )
    ratio = 10 ** (gain / 20)
    band_peak = np.max(np.abs(mixes.read_back(written["band"].wav_path)))
    assert band_peak == pytest.approx(0.04 * ratio, rel=1e-3)
    assert mixes.peak_dbfs(mixes.read_back(written["band"].wav_path)) < -10.0


def test_wav_is_24_bit_48k_mono_with_tags(tmp_path: Path) -> None:
    w = mixes.write_stems(tmp_path / "side", {"clean": tone(0.5)}, TAGS, copy_encoder)
    info = sf.info(w["clean"].wav_path)
    assert (info.samplerate, info.channels, info.subtype) == (RATE, 1, "PCM_24")
    with sf.SoundFile(w["clean"].wav_path) as f:
        assert f.artist == TAGS.artist and f.title == TAGS.title
        assert TAGS.credit in f.comment
    assert w["clean"].mp3_path.exists()
    assert not list((tmp_path / "side").glob("*.tmp-*"))


def test_failed_encoder_leaves_no_final_file(tmp_path: Path) -> None:
    def boom(wav: Path, mp3_tmp: Path, tags: Tags) -> None:
        mp3_tmp.write_bytes(b"half")
        raise RuntimeError("encoder died")

    with pytest.raises(FileWriteFailed) as err:
        mixes.write_stems(tmp_path, {"band": tone(0.5)}, TAGS, boom)
    assert err.value.code == "file-write-failed"
    assert list(tmp_path.iterdir()) == []


def test_failed_replace_leaves_no_final_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = os.replace
    calls = {"n": 0}

    def flaky(src: object, dst: object) -> None:
        calls["n"] += 1
        if calls["n"] == 2:  # the MP3 move, after the WAV already moved
            raise OSError("disk full")
        real(src, dst)  # type: ignore[arg-type]

    monkeypatch.setattr(mixes.os, "replace", flaky)
    with pytest.raises(FileWriteFailed):
        mixes.write_stems(tmp_path, {"band": tone(0.5)}, TAGS, copy_encoder)
    assert list(tmp_path.iterdir()) == []


def test_dust_uses_files_read_back_from_disk(tmp_path: Path) -> None:
    rng = np.random.default_rng(1)
    gained = (rng.standard_normal(RATE // 2) * 0.1).astype(np.float32)
    voice = gained * 0.5
    band = gained * 0.3
    written = mixes.write_stems(tmp_path, {"voice": voice, "band": band}, TAGS, copy_encoder)
    got = mixes.dust(gained, written)

    v = sf.read(written["voice"].wav_path, dtype="float32")[0]
    b = sf.read(written["band"].wav_path, dtype="float32")[0]
    np.testing.assert_array_equal(got, (gained.astype(np.float64) - v - b).astype(np.float32))
    # Differs from the in-memory subtraction: quantization error is in dust.
    in_memory = (gained - voice - band).astype(np.float32)
    assert not np.array_equal(got, in_memory)

    # Overwrite the band file on disk: dust must follow the file, not memory.
    sf.write(written["band"].wav_path, np.zeros_like(band), RATE, subtype="PCM_24")
    assert np.allclose(mixes.dust(gained, written), gained - v, atol=1e-6)


def test_dust_for_non_vocal_side_uses_band_only(tmp_path: Path) -> None:
    gained = tone(0.3)
    written = mixes.write_stems(tmp_path, {"band": gained * 0.9}, TAGS, copy_encoder)
    b = sf.read(written["band"].wav_path, dtype="float32")[0]
    np.testing.assert_allclose(mixes.dust(gained, written), gained - b, atol=1e-7)
