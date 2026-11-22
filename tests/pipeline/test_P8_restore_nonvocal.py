# Feature: pipeline, Property 1: P8 band + dust sum to the Gained_Original (R3.1) with the real restore
"""P8 / R3.1 for a non-vocal Side run through `night` with the real `restore.restore`:
the band is the restored record and dust is the Gained_Original minus the band read
back, so band + dust read back equals the gained original within -90 dBFS RMS."""

from __future__ import annotations

import math
import shutil
import tempfile
from pathlib import Path

import numpy as np
from hypothesis import given, settings, strategies as st

from pipeline import mixes

from .night_env import Env, go


def rms_dbfs(x: np.ndarray) -> float:
    r = math.sqrt(float(np.mean(np.square(x.astype(np.float64)))))
    return float("-inf") if r == 0.0 else 20.0 * math.log10(r)


@settings(max_examples=100, deadline=None)
@given(seed=st.integers(0, 2**31 - 1), parts=st.integers(1, 4), dur=st.floats(0.1, 0.3))
def test_P8_nonvocal_band_plus_dust_equals_gained_original_R3_1(seed, parts, dur):
    tmp = Path(tempfile.mkdtemp(prefix="p8r-"))
    try:
        env = Env(tmp, vocal=False, n_parts=parts, duration=dur, seed=seed, instruments=False)
        assert go(env) == 0
        work = env.root / "work" / "side-a"
        gained = mixes.apply_gain(env.record.mix, mixes.shared_gain(env.record.mix))
        band = mixes.read_back(work / "band.wav").astype(np.float64)
        dust = mixes.read_back(work / "dust.wav").astype(np.float64)
        assert not (work / "voice.wav").exists()
        err = rms_dbfs(band + dust - gained.astype(np.float64))
        assert err <= -90.0, f"P8: RMS error {err:.1f} dBFS"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
