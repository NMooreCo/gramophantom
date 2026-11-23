"""`pipeline.remaster`: the stages after separation, from the cache, with no model and no GPU."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

from pipeline import master, mixes, remaster, store, versions
from pipeline import restoration_study as rs

from .night_env import FIXED, Env, copy_encoder, go


def test_remaster_imports_no_model_package() -> None:
    code = (
        "import sys, pipeline.remaster, pipeline.publish, pipeline.review_gate, pipeline.master\n"
        "bad = sorted(m for m in sys.modules if m.split('.')[0] in ('torch', 'librosa', 'transformers', 'audio_separator', 'demucs', 'whisper'))\n"
        "print(','.join(bad)); sys.exit(1 if bad else 0)\n"
    )
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert result.returncode == 0, f"heavy modules loaded: {result.stdout}{result.stderr}"


def peaks_ok(folder: Path) -> list[str]:
    bad = []
    for p in folder.glob("*.*"):
        if p.suffix in (".wav", ".mp3") and mixes.read_peak_dbfs(p) > master.CEILING_DBFS:
            bad.append(p.name)
    return bad


@pytest.fixture()
def night_done(tmp_path: Path) -> Env:
    env = Env(tmp_path, ("side-a",), duration=1.0)
    assert go(env) == 0
    return env


def test_remaster_rewrites_the_stems_under_the_ceiling_and_keeps_the_state_valid(night_done: Env, monkeypatch) -> None:
    env = night_done
    monkeypatch.setattr(remaster, "COMPARE_SIDES", ("side-a",))
    work = env.root / "work" / "side-a"
    # Make one cached stem too loud for the shared gain, as a separator can.
    loud = np.load(work / "_tmp" / "band.npy") * 20.0
    np.save(work / "_tmp" / "band.npy", loud.astype(np.float32))

    code = remaster.run(env.settings, publish=False, root=env.root, now=FIXED, out=lambda _l: None, encoder=copy_encoder)
    assert code == 0
    assert peaks_ok(work) == [] and peaks_ok(work / "versions" / "restored") == []

    state = store.load_side_state(env.root, "side-a")
    assert state is not None and state.finished and not state.confirmed
    # (the test edited band.npy itself, so only the steps remaster writes are checked)
    assert all(store.step_is_valid(state, step, env.root) for step in ("mixes", "export", "score")), "recorded hashes match the files"
    band = state.stems["band"]
    assert band.settings["masterGainDb"] < 0 and band.settings["ceilingDbfs"] == master.CEILING_DBFS
    assert band.settings["wavPeakDbfs"] <= master.CEILING_DBFS
    assert all(not s.confirmed for s in state.stems.values())

    # the study sides get both renderings
    rec = versions.load(env.root, "side-a")
    assert set(rec["band"]) == {"restored"} and rec["band"]["restored"]["wavPeakDbfs"] <= master.CEILING_DBFS
    assert versions.available(env.root, "side-a", "band") == frozenset({"raw", "restored"})
    assert (work / "reference.mp3").is_file()

    report = json.loads(next((env.root / "runs").rglob("remaster-*.json")).read_text(encoding="utf-8"))
    side = report["sides"][0]
    assert max(side["peaksAfter"].values()) <= master.CEILING_DBFS
    assert "band" in side["restorationStudy"] and "declickOnly" in side["restorationStudy"]["band"]


def test_remaster_adds_back_to_the_original_with_the_gains_undone(night_done: Env) -> None:
    env = night_done
    work = env.root / "work" / "side-a"
    np.save(work / "_tmp" / "band.npy", (np.load(work / "_tmp" / "band.npy") * 20.0).astype(np.float32))
    assert remaster.run(env.settings, publish=False, root=env.root, now=FIXED, out=lambda _l: None, encoder=copy_encoder) == 0
    gains = json.loads((work / "_tmp" / "master.json").read_text(encoding="utf-8"))
    gained = np.load(work / "_tmp" / "gained.npy").astype(np.float64)
    total = np.zeros_like(gained)
    for kind in ("voice", "band", "dust"):
        if (work / f"{kind}.wav").is_file():
            total += master.undo_gain(mixes.read_back(work / f"{kind}.wav"), gains[kind]["gainDb"])
    err = float(np.sqrt(np.mean((total - gained) ** 2)))
    assert 20 * np.log10(err + 1e-30) <= -90.0


def test_a_side_with_no_cache_fails_alone(night_done: Env) -> None:
    env = night_done
    (env.root / "work" / "side-a" / "_tmp" / "gained.npy").unlink()
    lines: list[str] = []
    code = remaster.run(env.settings, publish=False, root=env.root, now=FIXED, out=lines.append, encoder=copy_encoder)
    assert code == 1 and any("cache-missing" in line for line in lines)


# ---- the study numbers ----


def test_the_study_sees_a_lost_top_end_and_a_removed_click() -> None:
    rng = np.random.default_rng(0)
    n = rs.RATE * 2
    t = np.arange(n) / rs.RATE
    raw = (0.2 * np.sin(2 * np.pi * 440 * t) + 0.02 * np.sin(2 * np.pi * 9000 * t)).astype(np.float32)
    restored = (0.2 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)  # the 9 kHz part is gone
    c = rs.compare(raw, restored)
    assert c["hf6"]["changeDb"] < -40
    assert c["removed"]["energyShare"]["above6k"] > 0.95
    same = rs.compare(raw, raw.copy() + rng.standard_normal(n).astype(np.float32) * 1e-9)
    assert same["removed"]["rmsReStemDb"] < -100
