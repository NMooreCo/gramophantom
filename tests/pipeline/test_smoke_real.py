"""Real-model smoke test (slow; excluded by default, run with `-m slow -s`).

Takes the first ten seconds of the first Side of the real Originals_Manifest and
runs the real voice, band, at most one instrument, scoring and tempo on it, in a
temporary folder only. It publishes nothing, calls no npm and writes nothing
outside its temp folder. It reads the real Settings_File, the Originals_Manifest,
the Original and the weights folder, and changes none of them.

Skipped, with the missing item named, when the Settings_File, the
Originals_Manifest, the weights folder or the GPU is unavailable.
"""

from __future__ import annotations

import ctypes
import os
import shutil
import subprocess
import threading
import time
from ctypes import wintypes
from pathlib import Path

import numpy as np
import pytest

from pipeline import audio_io, mixes, night, originals, personnel
from pipeline import settings as settings_mod
from pipeline.separator import Audio, RealSeparator
from pipeline import scorer as scorer_mod
from pipeline.scorer import Scorer, release_listeners

pytestmark = pytest.mark.slow

SETTINGS_FILE = Path(r"C:\Nick\Kiroween\pipeline-settings\settings.json")
EXCERPT_SEC = 10
RATE = 48000


def _working_set_mb() -> float:
    class PMC(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + [
            (n, ctypes.c_size_t)
            for n in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage", "QuotaPagedPoolUsage",
                      "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")
        ]

    pmc = PMC()
    pmc.cb = ctypes.sizeof(PMC)
    k32 = ctypes.windll.kernel32
    k32.GetCurrentProcess.restype = wintypes.HANDLE
    ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PMC), wintypes.DWORD]
    ctypes.windll.psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb)
    return pmc.PeakWorkingSetSize / 2**20


class _VramSampler(threading.Thread):
    """Polls nvidia-smi once a second for the whole GPU's used memory (all processes)."""

    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.peak_mib = 0
        self._halt = threading.Event()

    def run(self) -> None:
        while not self._halt.is_set():
            try:
                out = subprocess.run(
                    ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                    capture_output=True, text=True, timeout=10,
                ).stdout.strip().splitlines()
                self.peak_mib = max(self.peak_mib, int(out[0]))
            except Exception:  # noqa: BLE001
                pass
            self._halt.wait(1.0)

    def finish(self) -> None:
        self._halt.set()
        self.join(timeout=15)


def test_real_models_on_first_ten_seconds_of_first_side(tmp_path: Path) -> None:
    if not SETTINGS_FILE.is_file():
        pytest.skip(f"Settings_File missing: {SETTINGS_FILE}")
    s = settings_mod.load(str(SETTINGS_FILE))
    if not Path(s.originals_manifest).is_file():
        pytest.skip(f"Originals_Manifest missing: {s.originals_manifest}")
    if not Path(s.weights_folder).is_dir():
        pytest.skip(f"weights folder missing: {s.weights_folder}")
    if not night.default_gpu_available():
        pytest.skip("GPU unavailable: torch.cuda.is_available() is false")

    manifest = originals.OriginalsManifest.load(s.originals_manifest)
    first_side = os.environ.get("GRAMOPHANTOM_SMOKE_SIDE") or next(iter(manifest._by_side))  # override, else first listed
    original = manifest.find(first_side)
    if not Path(original.path).is_file():
        pytest.skip(f"Original missing: {original.path}")
    originals.verify(original)  # raises on a SHA-256 mismatch

    catalog = night.read_catalog_file(s.catalog_file)
    cat = catalog.get(first_side)
    vocal = bool(cat and cat.vocal)
    requests = personnel.instrument_requests(cat.personnel)[:1] if cat else []

    timings: dict[str, float] = {}
    sampler = _VramSampler()
    sampler.start()
    t0 = time.perf_counter()

    def step(name: str, t_start: float) -> None:
        timings[name] = time.perf_counter() - t_start

    t = time.perf_counter()
    raw = audio_io.decode_to_mono48k(str(s.ffmpeg_path), original.path)[: EXCERPT_SEC * RATE]
    gained = Audio(mixes.apply_gain(raw, mixes.shared_gain(raw)))
    step("decode", t)

    scorer = Scorer.from_weights(s.weights_folder, night.MODELS_JSON)
    sep = RealSeparator(s, scorer=scorer)
    work = tmp_path / "work"
    stems: dict[str, np.ndarray] = {}
    scores: dict[str, tuple] = {}
    try:
        voice = None
        if vocal:
            t = time.perf_counter()
            voice = sep.voice(gained, vocal=True)
            step("voice", t)
            if voice is not None:
                stems["voice"] = voice.samples
        t = time.perf_counter()
        if voice is None:  # non-vocal: the band is the clean (restored) record
            clean, _ = night.default_restore(gained)
            choice = sep.band(Audio(np.asarray(getattr(clean, "samples", clean), dtype=np.float32)), None)
        else:
            choice = sep.band(gained, voice)
        step("band", t)
        stems["band"] = choice.audio.samples
        info = sep.run_info()

        sam = None
        if requests:
            t = time.perf_counter()
            results = sep.instruments(choice.audio, requests, settings_mod.chunk_settings(s), side=first_side)
            step("instrument", t)
            sam = sep.run_info().get("sam")
            for r in results[:1]:
                stems[f"instrument-{r.kind}"] = r.audio.samples
    finally:
        sep.release()

    try:
        t = time.perf_counter()
        for kind, samples in stems.items():
            sc = scorer.score("band" if kind == "band" else ("voice" if kind == "voice" else "instrument"),
                              gained=gained, stem=Audio(samples))
            scores[kind] = (getattr(sc, "leak_db", None), getattr(sc, "kept", None))
        step("scoring", t)
    finally:
        release_listeners()

    t = time.perf_counter()
    analysis = night._as_analysis(
        night._real_analyse_tempo(Audio(stems["band"]), RATE, s.beats_per_bar, EXCERPT_SEC)
    )
    step("tempo", t)
    sampler.finish()

    # write the stems in the temp folder only
    n = gained.samples.shape[0]
    tags = mixes.Tags(artist="smoke", title="smoke", date="1925", credit="smoke")
    written = mixes.write_stems(
        work, {k: night._fit(v, n) for k, v in stems.items()}, tags,
        lambda wav, mp3, _tags: shutil.copyfile(wav, mp3),
    )

    # reporting (numbers only)
    print(f"\nSMOKE side={first_side} vocal={vocal} excerpt={EXCERPT_SEC}s")
    print("timings_s", {k: round(v, 1) for k, v in timings.items()}, "total", round(time.perf_counter() - t0, 1))
    print("peak_gpu_used_MiB_all_processes", sampler.peak_mib, "peak_working_set_MiB", round(_working_set_mb()))
    print("band_candidate", choice.name)
    for kind, (leak, kept) in scores.items():
        print("score", kind, "leak_db", leak, "kept", kept)
        sc = scorer_mod.Scores(leak_db=leak, kept=kept)
        d = scorer_mod.decide_quality("instrument" if kind.startswith("instrument-") else kind, sc,
                                      settings_mod.thresholds(s))
        print("decision", kind, "publish", d.publish, "reasons", list(d.reasons))
    print("sam", sam)
    print("tempo beats", len(list(analysis.beats)), "key", analysis.key)

    # pass conditions
    assert "voice" in written or "band" in written
    for kind, w in written.items():
        peak = mixes.peak_dbfs(mixes.read_back(w.wav_path))
        assert peak > s.silence_floor_db, f"{kind} peak {peak} dBFS is under the silence floor"

    # each stem records model, version and settings
    assert info["models"] and all(m.get("name") and m.get("version") for m in info["models"])
    assert info["settings"]
    if "voice" in stems:
        assert len(info["models"]) >= 4  # the four voice models
    if any(k.startswith("instrument-") for k in stems):
        assert sam and sam.get("name") and sam.get("version")
