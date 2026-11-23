"""Conservative restore of a Gained_Original: declick, then gentle denoise.

`restore(x, rate, settings=None) -> (y, used_settings)`. numpy and scipy only; no
torch, librosa or model. Pure and deterministic: the same input and settings give
the same output, and `y` has the same length as `x`.

`used_settings` has the shape recorded in the `clean` file's settings:

    {"version": 1,
     "declick": {highpassHz, order, medianWindow, clickK, clickFloor, clickPad,
                 clickMax, clicksRepaired},
     "denoise": {nFft, hop, window, profileFraction, profileFramesUsed, alpha,
                 maxReductionDb, smoothFrames, smoothBins}}        # or "skipped-short"

`settings` may override any key of the "declick" and "denoise" objects (given in
that nested shape, optionally under a "restore" key). Unknown keys are ignored;
the result records the values actually used.
"""

from __future__ import annotations

import math
from typing import Any, Mapping, Optional

import numpy as np
from scipy import fft as sfft
from scipy import ndimage, signal

VERSION = 1

DECLICK_DEFAULTS: dict[str, Any] = {
    "highpassHz": 2000.0,
    "order": 4,
    "medianWindow": 31,
    "clickK": 8.0,
    "clickFloor": 1e-4,
    "clickPad": 8,
    "clickMax": 96,
}
DENOISE_DEFAULTS: dict[str, Any] = {
    "nFft": 2048,
    "hop": 512,
    "window": "hann",
    "profileFraction": 0.1,
    "alpha": 1.5,
    "maxReductionDb": 10.0,
    "smoothFrames": 3,
    "smoothBins": 5,
}
MIN_PROFILE_FRAMES = 8
SPLINE_SIDE = 16  # good samples used on each side of a gap
MIN_SAMPLES_FOR_DECLICK = 128
PROFILE_NEIGHBOURS = 33  # bins in the neighbour median that caps tonal peaks in the noise profile
PROFILE_PEAK_RATIO = 3.0
LEVEL_WINDOW_FACTOR = 33  # slow level estimate = smoothed median over this many median windows


def _merged(defaults: Mapping[str, Any], given: Any) -> dict[str, Any]:
    out = dict(defaults)
    if isinstance(given, Mapping):
        for key in defaults:
            if key in given and key != "window":
                out[key] = given[key]
    return out


def restore(
    x: np.ndarray, rate: int, settings: Optional[Mapping[str, Any]] = None
) -> "tuple[np.ndarray, dict[str, Any]]":
    """Declick then denoise a mono signal. Returns (y, used_settings)."""
    x = np.asarray(x)
    if x.ndim != 1:
        raise ValueError("restore expects a mono (1-D) signal")
    if rate <= 0:
        raise ValueError("restore needs a positive sample rate")
    given = settings.get("restore", settings) if isinstance(settings, Mapping) else None
    dk = _merged(DECLICK_DEFAULTS, given.get("declick") if isinstance(given, Mapping) else None)
    dn = _merged(DENOISE_DEFAULTS, given.get("denoise") if isinstance(given, Mapping) else None)
    out_dtype = np.float32 if x.dtype == np.float32 else np.float64

    y, repaired = _declick(np.asarray(x, dtype=np.float64), rate, dk)
    dk["clicksRepaired"] = repaired

    y, denoise_used = _denoise(y, dn)
    used = {"version": VERSION, "declick": dk, "denoise": denoise_used}
    return y.astype(out_dtype, copy=False), used


def declick_only(x: np.ndarray, rate: int, settings: Optional[Mapping[str, Any]] = None) -> "tuple[np.ndarray, int]":
    """The declick stage alone (no denoise): `(y, clicks_repaired)`. Used by the restoration study."""
    given = settings.get("restore", settings) if isinstance(settings, Mapping) else None
    dk = _merged(DECLICK_DEFAULTS, given.get("declick") if isinstance(given, Mapping) else None)
    y, repaired = _declick(np.asarray(x, dtype=np.float64), rate, dk)
    return y.astype(np.float32 if np.asarray(x).dtype == np.float32 else np.float64, copy=False), repaired


# --------------------------------------------------------------------------
# Declick
# --------------------------------------------------------------------------


def _runs(mask: np.ndarray) -> np.ndarray:
    """(start, end_exclusive) pairs of the True runs in `mask`."""
    padded = np.concatenate(([False], mask, [False]))
    edges = np.flatnonzero(padded[1:] != padded[:-1])
    return edges.reshape(-1, 2)


def _declick(x: np.ndarray, rate: int, p: dict[str, Any]) -> "tuple[np.ndarray, int]":
    n = x.shape[0]
    nyquist = rate / 2.0
    if n < MIN_SAMPLES_FOR_DECLICK or not 0 < float(p["highpassHz"]) < nyquist:
        return x.copy(), 0
    sos = signal.butter(int(p["order"]), float(p["highpassHz"]), btype="highpass", fs=rate, output="sos")
    hp = np.abs(signal.sosfiltfilt(sos, x))
    med = ndimage.median_filter(hp, size=int(p["medianWindow"]), mode="reflect")
    # A 31-sample median of |noise| wanders by about +-25%, so on plain hiss it sometimes dips
    # far enough that ordinary noise peaks pass the K * median test (about 3 false repairs a
    # second at -46 dBFS hiss). The level the impulse must beat is therefore never below a
    # slower estimate: the local median smoothed over LEVEL_WINDOW_FACTOR * medianWindow
    # samples. Real clicks are far above K times either estimate.
    long_win = LEVEL_WINDOW_FACTOR * int(p["medianWindow"])
    level = np.maximum(med, ndimage.uniform_filter1d(med, size=long_win, mode="reflect"))
    hit = hp > float(p["clickK"]) * level + float(p["clickFloor"])
    if not hit.any():
        return x.copy(), 0
    pad = int(p["clickPad"])
    if pad > 0:
        hit = ndimage.binary_dilation(hit, structure=np.ones(2 * pad + 1, dtype=bool))

    runs = [(int(s), int(e)) for s, e in _runs(hit) if (e - s) <= int(p["clickMax"])]
    bad = np.zeros(n, dtype=bool)
    for s, e in runs:
        bad[s:e] = True

    y = x.copy()
    repaired = 0
    for s, e in runs:
        left = np.arange(max(0, s - SPLINE_SIDE), s)
        right = np.arange(e, min(n, e + SPLINE_SIDE))
        if left.size == 0 and right.size == 0:
            continue
        # a neighbouring run's samples are not good samples
        left = left[~bad[left]]
        right = right[~bad[right]]
        idx = np.concatenate((left, right))
        if idx.size == 0:
            continue
        gap = np.arange(s, e)
        if left.size == SPLINE_SIDE and right.size == SPLINE_SIDE:
            from scipy.interpolate import CubicSpline  # noqa: PLC0415 - only when a click is found

            y[s:e] = CubicSpline(idx, x[idx])(gap)
        else:
            y[s:e] = np.interp(gap, idx, x[idx])
        repaired += 1
    return y, repaired


# --------------------------------------------------------------------------
# Denoise
# --------------------------------------------------------------------------


def _denoise(x: np.ndarray, p: dict[str, Any]) -> "tuple[np.ndarray, Any]":
    n_fft, hop = int(p["nFft"]), int(p["hop"])
    n = x.shape[0]
    if n < n_fft:
        return x, "skipped-short"
    if n_fft % hop:
        raise ValueError("nFft must be a multiple of hop")
    ratio = n_fft // hop
    win = signal.get_window("hann", n_fft, fftbins=True).astype(np.float32)

    padded = np.pad(x.astype(np.float32), (n_fft, n_fft), mode="reflect")
    frames_n = 1 + (padded.shape[0] - n_fft) // hop
    bins = n_fft // 2 + 1
    view = np.lib.stride_tricks.sliding_window_view(padded, n_fft)[::hop][:frames_n]

    block = 2048
    spec = np.empty((frames_n, bins), dtype=np.complex64)
    for a in range(0, frames_n, block):
        spec[a : a + block] = sfft.rfft(view[a : a + block] * win, axis=1)
    mag = np.abs(spec)

    # noise profile: per-bin median magnitude of the quietest frames by RMS
    rms = np.sqrt(np.sum(mag.astype(np.float64) ** 2, axis=1))
    want = max(MIN_PROFILE_FRAMES, int(math.ceil(float(p["profileFraction"]) * frames_n)))
    used_frames = min(want, frames_n)
    quiet = np.argsort(rms, kind="stable")[:used_frames]
    noise = np.median(mag[quiet], axis=0)
    # A steady tone with no quiet frames would otherwise be learned as noise and cut by the cap.
    # Hiss is smooth across frequency, a tone is a narrow peak: never let the profile of a bin
    # stand more than PROFILE_PEAK_RATIO above the median of its neighbours.
    local = ndimage.median_filter(noise, size=PROFILE_NEIGHBOURS, mode="nearest")
    noise = np.minimum(noise, PROFILE_PEAK_RATIO * local)

    g_min = 10.0 ** (-float(p["maxReductionDb"]) / 20.0)
    gain = np.clip(1.0 - float(p["alpha"]) * noise[None, :] / np.maximum(mag, 1e-12), g_min, 1.0)
    gain = ndimage.uniform_filter(
        gain.astype(np.float32), size=(int(p["smoothFrames"]), int(p["smoothBins"])), mode="nearest"
    )
    spec *= gain
    del mag, gain

    out = np.zeros((frames_n + ratio - 1, hop), dtype=np.float64)
    wss = np.zeros((frames_n + ratio - 1, hop), dtype=np.float64)
    w2 = (win.astype(np.float64) ** 2).reshape(ratio, hop)
    for a in range(0, frames_n, block):
        chunk = sfft.irfft(spec[a : a + block], n=n_fft, axis=1) * win
        chunk = chunk.reshape(-1, ratio, hop)
        for k in range(ratio):
            out[a + k : a + k + chunk.shape[0]] += chunk[:, k, :]
    for k in range(ratio):
        wss[k : k + frames_n] += w2[k]
    out = out.reshape(-1)
    wss = wss.reshape(-1)
    y = out[n_fft : n_fft + n] / np.maximum(wss[n_fft : n_fft + n], 1e-8)

    used = dict(p)
    used["profileFramesUsed"] = int(used_frames)
    ordered = ["nFft", "hop", "window", "profileFraction", "profileFramesUsed", "alpha",
               "maxReductionDb", "smoothFrames", "smoothBins"]
    return y, {k: used[k] for k in ordered}
