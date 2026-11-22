"""Slow smoke: the real models on 10 s of a SYNTHETIC mix (tones plus noise; never record audio).

Run: pipeline\\.venv\\Scripts\\python.exe -m pytest tests/pipeline/test_real_separator_smoke.py -m slow -s
Needs the stem-test weights and the Demucs files in the HF cache; downloads nothing (offline).
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import numpy as np
import pytest

WEIGHTS = Path(os.environ.get("GRAMOPHANTOM_WEIGHTS", r"C:\Nick\Kiroween\stem-test\models"))

def _peak_wset() -> int:
    """Peak working set of this process in bytes (Windows)."""
    import ctypes
    from ctypes import wintypes

    class PMC(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.GetCurrentProcess.restype = wintypes.HANDLE
    psapi = ctypes.WinDLL("psapi", use_last_error=True)
    psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PMC), wintypes.DWORD]
    pmc = PMC()
    pmc.cb = ctypes.sizeof(PMC)
    psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb)
    return int(pmc.PeakWorkingSetSize)


@pytest.mark.slow
def test_real_models_load_offline_and_lengths_match() -> None:
    if not WEIGHTS.is_dir():
        pytest.skip("no weights folder")
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    import torch

    from pipeline.separator import VOICE_MODELS, Audio, RealSeparator

    rng = np.random.default_rng(0)
    n = 10 * 48000
    t = np.arange(n) / 48000
    mix = (0.3 * np.sin(2 * np.pi * 220 * t) * (1 + 0.3 * np.sin(2 * np.pi * 5 * t))
           + 0.2 * np.sin(2 * np.pi * 660 * t) + 0.15 * np.sin(2 * np.pi * 1320 * t)
           + 0.02 * rng.standard_normal(n)).astype(np.float32)
    gained = Audio(mix / np.abs(mix).max() * 0.89)

    sep = RealSeparator(weights_folder=WEIGHTS)
    torch.cuda.reset_peak_memory_stats()
    t0 = time.time()
    voice = sep.voice(gained, vocal=True)
    t_voice = time.time() - t0
    rss1 = _peak_wset()
    assert voice is not None and voice.n_samples == n
    assert len(sep._model_bands) == len(VOICE_MODELS)
    assert all(b.shape[0] == n for b in sep._model_bands.values())

    t0 = time.time()
    choice = sep.band(gained, voice)
    t_band = time.time() - t0
    rss2 = _peak_wset()
    assert choice.audio.n_samples == n
    assert set(choice.leak_scores)  # candidates were scored
    print(f"\nvoice {t_voice:.1f}s, band {t_band:.1f}s, chose {choice.name}")
    print(f"leak {choice.leak_scores}")
    print(f"peak torch VRAM allocated {torch.cuda.max_memory_allocated() / 2**30:.2f} GiB, "
          f"reserved {torch.cuda.max_memory_reserved() / 2**30:.2f} GiB")
    print(f"peak working set {max(rss1, rss2) / 2**30:.2f} GiB")
    print(f"VRAM after release: {torch.cuda.memory_allocated() / 2**20:.0f} MiB allocated, "
          f"{torch.cuda.memory_reserved() / 2**20:.0f} MiB reserved")
    print(sep.run_info())
