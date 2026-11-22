"""Voice ensemble: keep the quietest track in each time-frequency cell (pure numpy).

Design, "Voice ensemble". STFT with n_fft 4096, hop 1024, Hann window, 48 kHz.
In each cell the combiner keeps the quietest of the tracks with its own phase
(rank 0). Where one track's magnitude is at least 20 dB below the median of the
other tracks, it keeps the second quietest instead (rank 1). `minus_voice2`
uses rank 1 in every cell. No models, no I/O, no heavy imports.
"""

from __future__ import annotations

from typing import Sequence

import numpy as np

SAMPLE_RATE = 48000
N_FFT = 4096
HOP = 1024
GAP_DB = 20.0
# magnitude ratio equal to GAP_DB (amplitude, so 20 * log10)
GAP_RATIO = 10.0 ** (GAP_DB / 20.0)


def _window() -> np.ndarray:
    # periodic Hann, as torch.hann_window used by ensemble_band.py
    return np.hanning(N_FFT + 1)[:-1].astype(np.float32)


def stft(x: np.ndarray) -> np.ndarray:
    """Centred STFT (reflect padding). Returns complex64 shaped (frames, bins)."""
    x = np.asarray(x, dtype=np.float32)
    if x.ndim != 1:
        raise ValueError("stft expects a 1-D signal")
    pad = N_FFT // 2
    if x.shape[0] <= pad:
        x = np.pad(x, (0, pad + 1 - x.shape[0]))
    padded = np.pad(x, (pad, pad), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, N_FFT)[::HOP]
    return np.fft.rfft(frames * _window(), axis=1).astype(np.complex64)


def istft(spec: np.ndarray, length: int) -> np.ndarray:
    """Inverse of `stft` by windowed overlap-add. Returns float32 of `length` samples."""
    window = _window()
    n_frames = spec.shape[0]
    total = N_FFT + HOP * (n_frames - 1)
    out = np.zeros(total, dtype=np.float64)
    norm = np.zeros(total, dtype=np.float64)
    frames = np.fft.irfft(spec, n=N_FFT, axis=1) * window
    w2 = (window.astype(np.float64)) ** 2
    for i in range(n_frames):
        s = i * HOP
        out[s : s + N_FFT] += frames[i]
        norm[s : s + N_FFT] += w2
    out = out / np.maximum(norm, 1e-8)
    pad = N_FFT // 2
    out = out[pad : pad + length]
    if out.shape[0] < length:
        out = np.pad(out, (0, length - out.shape[0]))
    return out.astype(np.float32)


def select_ranks(mags: np.ndarray, gap_ratio: float = GAP_RATIO) -> np.ndarray:
    """Per-cell rank to keep: 1 where any track is >= 20 dB under the median of the others, else 0.

    `mags` has shape (n_tracks, ...), n_tracks >= 3. The test is inclusive:
    a track exactly 20 dB below the median triggers it. A median of zero never
    triggers (silence in the others is not a reason to switch).
    """
    mags = np.asarray(mags, dtype=np.float64)
    n = mags.shape[0]
    if n < 3:
        raise ValueError("the 20 dB rule needs at least three tracks")
    trigger = np.zeros(mags.shape[1:], dtype=bool)
    for i in range(n):
        others = np.delete(mags, i, axis=0)
        med = np.median(others, axis=0)
        trigger |= (med > 0) & (mags[i] * gap_ratio <= med)
    return trigger.astype(np.intp)


def pick_cells(mags: np.ndarray, ranks: np.ndarray | int) -> np.ndarray:
    """Index of the track kept in each cell: the `ranks`-th quietest (0 = quietest).

    Ties break to the lower track index, so the result is deterministic.
    """
    order = np.argsort(mags, axis=0, kind="stable")
    r = np.broadcast_to(np.asarray(ranks, dtype=np.intp), mags.shape[1:])
    return np.take_along_axis(order, r[None, ...], axis=0)[0]


def _combine(tracks: Sequence[np.ndarray], rank: int | None) -> np.ndarray:
    """rank None applies the 20 dB rule; an int keeps that rank in every cell."""
    if len(tracks) < 3:
        raise ValueError("the ensemble needs at least three tracks")
    length = min(int(np.asarray(t).shape[0]) for t in tracks)
    if length == 0:
        return np.zeros(0, dtype=np.float32)
    specs = np.stack([stft(np.asarray(t, dtype=np.float32)[:length]) for t in tracks])
    mags = np.abs(specs)
    ranks = select_ranks(mags) if rank is None else rank
    kept = pick_cells(mags, ranks)
    combined = np.take_along_axis(specs, kept[None, ...], axis=0)[0]
    return istft(combined, length)


def ensemble_voice(tracks: Sequence[np.ndarray]) -> np.ndarray:
    """The ensemble voice track: quietest per cell, second quietest where the 20 dB rule fires.

    `tracks`: the four 48 kHz mono voice tracks. Returns float32 of the shortest length.
    """
    return _combine(tracks, None)


def second_quietest(tracks: Sequence[np.ndarray]) -> np.ndarray:
    """Second quietest per cell in every cell (the `minus_voice2` voice track)."""
    return _combine(tracks, 1)


def quietest(tracks: Sequence[np.ndarray]) -> np.ndarray:
    """Quietest per cell in every cell, no 20 dB rule (the band ensembles `ens_band`, `ens_all_band`)."""
    return _combine(tracks, 0)
