"""Measurements for "is restoration hurting?": a stem before and after declick and denoise.

Pure numpy and scipy. All levels are RMS in dB; "re" means relative. Nothing here decides anything;
the numbers go into the study report so a person can read them next to the two renderings.

For one stem `x` (raw) and its restored rendering `y`:

- `hf6`, `hf12`: level above 6 kHz and above 12 kHz of the raw and the restored stem, in dBFS and
  re the stem's own total level, and the change (restored minus raw).
- `removed`: `x - y`, what the restore stage took out. Its level re the stem, its peak, and where its
  energy sits (share per band). `musicalDb` is its level in 150 Hz to 2 kHz re the stem's level in
  that band: the nearer to 0 dB, the more of the music itself was taken.
- `quietFrameDb`: the 10th-percentile level of 50 ms frames, raw and restored. A drop means quiet
  passages (tails, breaths, room) were gated.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from scipy import signal

RATE = 48000
FRAME = 2400  # 50 ms
BANDS = (("below500", 0.0, 500.0), ("500to2k", 500.0, 2000.0), ("2kto6k", 2000.0, 6000.0), ("above6k", 6000.0, None))
FLOOR_DB = -200.0


def rms_db(x: np.ndarray) -> float:
    if x.size == 0:
        return FLOOR_DB
    r = float(np.sqrt(np.mean(np.square(x.astype(np.float64)))))
    return FLOOR_DB if r <= 1e-12 else 20.0 * float(np.log10(r))


def peak_db(x: np.ndarray) -> float:
    p = float(np.max(np.abs(x))) if x.size else 0.0
    return FLOOR_DB if p <= 1e-12 else 20.0 * float(np.log10(p))


def band(x: np.ndarray, lo: float, hi: float | None, rate: int = RATE) -> np.ndarray:
    """`x` filtered to [lo, hi) Hz (hi None: up to Nyquist), zero phase."""
    x = x.astype(np.float64)
    nyq = rate / 2.0
    if lo <= 0.0 and hi is None:
        return x
    if lo <= 0.0:
        sos = signal.butter(8, hi, btype="lowpass", fs=rate, output="sos")
    elif hi is None or hi >= nyq:
        sos = signal.butter(8, lo, btype="highpass", fs=rate, output="sos")
    else:
        sos = signal.butter(6, [lo, hi], btype="bandpass", fs=rate, output="sos")
    return signal.sosfiltfilt(sos, x)


def _hf(x: np.ndarray, lo: float) -> dict[str, float]:
    total = rms_db(x)
    h = rms_db(band(x, lo, None))
    return {"dbfs": h, "reTotalDb": h - total}


def quiet_frame_db(x: np.ndarray, percentile: float = 10.0) -> float:
    n = x.size // FRAME
    if n == 0:
        return FLOOR_DB
    frames = x[: n * FRAME].astype(np.float64).reshape(n, FRAME)
    levels = 10.0 * np.log10(np.maximum(np.mean(frames * frames, axis=1), 1e-24))
    return float(np.percentile(levels, percentile))


def compare(raw: np.ndarray, restored: np.ndarray, rate: int = RATE) -> dict[str, Any]:
    """The study numbers for one stem. `raw` and `restored` have the same length."""
    if raw.shape != restored.shape:
        raise ValueError("raw and restored differ in length")
    d = raw.astype(np.float64) - restored.astype(np.float64)
    total_d = float(np.sum(d * d))
    shares: dict[str, float] = {}
    for name, lo, hi in BANDS:
        e = float(np.sum(np.square(band(d, lo, hi, rate)))) if total_d > 0 else 0.0
        shares[name] = e / total_d if total_d > 0 else 0.0
    x_mid = rms_db(band(raw, 150.0, 2000.0, rate))
    d_mid = rms_db(band(d, 150.0, 2000.0, rate))
    out: dict[str, Any] = {
        "levelDbfs": {"raw": rms_db(raw), "restored": rms_db(restored)},
        "hf6": {"raw": _hf(raw, 6000.0), "restored": _hf(restored, 6000.0)},
        "hf12": {"raw": _hf(raw, 12000.0), "restored": _hf(restored, 12000.0)},
        "quietFrameDb": {"raw": quiet_frame_db(raw), "restored": quiet_frame_db(restored)},
        "removed": {
            "rmsReStemDb": rms_db(d) - rms_db(raw),
            "peakDbfs": peak_db(d),
            "energyShare": shares,
            "musicalDb": d_mid - x_mid,
        },
    }
    out["hf6"]["changeDb"] = out["hf6"]["restored"]["dbfs"] - out["hf6"]["raw"]["dbfs"]
    out["hf12"]["changeDb"] = out["hf12"]["restored"]["dbfs"] - out["hf12"]["raw"]["dbfs"]
    out["quietFrameDb"]["changeDb"] = out["quietFrameDb"]["restored"] - out["quietFrameDb"]["raw"]
    return out
