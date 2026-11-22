"""A tmp repo-like layout and a runner for `night.run`, shared by the
orchestration tests (task 3.21) and the end-to-end P26 test.

Layout under `base`: `pipeline/` (the pipeline root, with `queue.json`),
`catalog.json` (real `gramophantom-catalog/1` structure), `terms.json`
(placeholder terms), `originals/<side>.mp3` (tiny files with real SHA-256 in
an `OriginalsManifest`). `decode` returns the synthetic record's mix instead of
running ffmpeg and the MP3 encoder copies the WAV bytes. No real audio, no
model, no npm, no network.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from pipeline import night, personnel as personnel_mod, report as report_mod
from pipeline import settings as settings_mod
from pipeline.catalog_runner import PublishResult
from pipeline.originals import OriginalsManifest

from .fakes import FakeCatalogRunner, FakeScorer, FakeSeparator, FakeTranscriber
from .fakes import FakePidProbe
from .synthetic import INSTRUMENTS, RATE, make_record

FIXED = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
RUNS_DATE = "2026-01-02"
SENTINEL = "SENTINEL-SETTINGS"
PLACEHOLDER_TERM = "zzplaceholder"
TRANSCRIPT_TEXT = "hello zzplaceholder world"
TERM_CATEGORY = "testcat"


class Crash(BaseException):
    """Simulates a killed process: not an Exception, so night does not catch it."""


def copy_encoder(wav: Path, mp3: Path, tags: Any) -> None:
    shutil.copyfile(wav, mp3)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class Env:
    def __init__(
        self,
        base: Path,
        sides: tuple[str, ...] = ("side-a",),
        *,
        vocal: bool = True,
        n_parts: int = 2,
        duration: float = 0.3,
        seed: int = 7,
        instruments: bool = True,
        catalog_sides: tuple[str, ...] | None = None,
        scripted: dict | None = None,
        segments: list | None = None,
    ) -> None:
        self.base = Path(base)
        self.base.mkdir(parents=True, exist_ok=True)
        self.root = self.base / "pipeline"
        self.root.mkdir(exist_ok=True)
        self.sides = list(sides)
        self.vocal = vocal
        self.scripted = dict(scripted or {})
        self.segments = list(segments or [])
        self.record = make_record(
            seed=seed, duration_sec=duration, n_parts=n_parts, with_voice=vocal, rate=RATE
        )
        if n_parts == 2:  # equal-energy parts: each correlates ~0.71 with the band, under the 0.8 limit
            rec = self.record
            parts = [(p / (float(np.sqrt(np.mean(p ** 2))) or 1.0) * 0.1).astype(np.float32) for p in rec.parts]
            band = np.sum(parts, axis=0, dtype=np.float32)
            mix = band + rec.noise + (rec.voice if rec.voice is not None else 0.0)
            self.record = dataclasses.replace(rec, parts=parts, band=band, mix=mix.astype(np.float32))
        people = [
            f"Player {'ABCDEFGH'[i]} (instrumentalist : {INSTRUMENTS[i]})" for i in range(n_parts)
        ] if instruments else []
        self.personnel = people
        self.instrument_kinds = [r.kind for r in personnel_mod.instrument_requests(people)]
        cat_sides = self.sides if catalog_sides is None else list(catalog_sides)
        sleeves = [
            {
                "id": s,
                "title": f"Title {s}",
                "performers": "Test Artist",
                "personnel": people,
                "vocal": vocal,
                "recorded": "1925-03-04",
                "credit": "Placeholder credit.",
            }
            for s in cat_sides
        ]
        self.catalog_path = self.base / "catalog.json"
        self.catalog_path.write_text(
            json.dumps(
                {
                    "format": "gramophantom-catalog/1",
                    "discs": [{"issueYear": {"value": 1925}, "sides": sleeves}],
                }
            ),
            encoding="utf-8",
        )
        self.terms_path = self.base / "terms.json"
        self.terms_path.write_text(
            json.dumps(
                {
                    "format": "gramophantom-terms/1",
                    "terms": [{"term": PLACEHOLDER_TERM, "category": TERM_CATEGORY}],
                }
            ),
            encoding="utf-8",
        )
        (self.base / "originals").mkdir(exist_ok=True)
        self.entries: dict[str, list[dict]] = {}
        for s in self.sides:
            self.set_original(s, f"synthetic original bytes for {s}".encode())
        self.originals = OriginalsManifest(self.entries)

        d = self.base / SENTINEL
        d.mkdir(exist_ok=True)
        self.settings = settings_mod.Settings(
            weights_folder=d,
            originals_manifest=d / f"{SENTINEL}-originals.json",
            term_list=self.terms_path,
            catalog_file=self.catalog_path,
            npm_path=d / f"{SENTINEL}-npm.cmd",
            ffmpeg_path=d / f"{SENTINEL}-ffmpeg.exe",
            sam_python=d / f"{SENTINEL}-python.exe",
            retry_limit=4,
            queue_timeout_sec=600.0,
            sam_timeout_sec=5400.0,
            beats_per_bar=4,
            silence_floor_db=-60.0,
            activity_floor_db=-50.0,
            chunk_sec=20.0,
            crossfade_sec=2.0,
            correlation_limit=0.8,
            voice_leak_db=40.0,
            voice_kept=0.9,
            band_leak_db=30.0,
            instrument_leak_db=30.0,
        )
        self.probe = FakePidProbe()
        self.runners: list[Any] = []
        self.decode_calls: list[str] = []
        self.decode_fail: set[str] = set()
        self.write_queue(self.sides)
        self.fresh()

    # ---- files ----

    def original_path(self, side: str) -> Path:
        return self.base / "originals" / f"{side}.mp3"

    def set_original(self, side: str, data: bytes) -> None:
        p = self.original_path(side)
        p.write_bytes(data)
        self.entries[side] = [
            {
                "side": side,
                "kind": "original",
                "path": str(p),
                "sha256": _sha(data),
                "sourceUrl": f"https://example.invalid/{side}",
            }
        ]

    def write_queue(self, separate=(), transcripts=()) -> None:
        doc = {
            "format": "gramophantom-queue/1",
            "separate": [{"side": s} for s in separate],
            "transcripts": [{"side": s} for s in transcripts],
        }
        (self.root / "queue.json").write_text(json.dumps(doc), encoding="utf-8")

    def fresh(self) -> None:
        """New fakes (call counts back to zero)."""
        self.separator = FakeSeparator(self.record)
        self.scorer = FakeScorer(self.scripted)
        self.transcriber = FakeTranscriber(self.segments)

    # ---- injected collaborators ----

    def decode(self, ffmpeg: Any, path: Any):
        side = Path(path).stem
        self.decode_calls.append(side)
        if side in self.decode_fail:
            raise RuntimeError("decoder failed")
        return self.record.mix

    # ---- reading results ----

    @property
    def lock_path(self) -> Path:
        return self.root / "run.lock"

    @property
    def runs(self) -> Path:
        return self.root / "runs" / RUNS_DATE

    def report(self, sequence: int | None = None) -> dict:
        if sequence is None:
            latest = report_mod.find_latest(self.root / "runs")
            assert latest is not None, "no report was written"
            return json.loads(latest.read_text(encoding="utf-8"))
        return json.loads((self.runs / report_mod.name_for(sequence)).read_text(encoding="utf-8"))

    def report_files(self) -> list[Path]:
        return sorted(self.runs.glob("report*.json")) if self.runs.is_dir() else []

    def manifest(self, rep: dict) -> dict:
        rel = rep["publish"]["manifest"]
        assert rel, "the report names no manifest"
        return json.loads((self.base / rel).read_text(encoding="utf-8"))

    def state(self, side: str) -> dict:
        return json.loads((self.root / "work" / side / "state.json").read_text(encoding="utf-8"))

    def tmp_files(self) -> list[Path]:
        return [p for p in self.root.rglob("*.tmp-*") if p.is_file()]


def go(env: Env, *, remote: bool = False, publish: list[PublishResult] | None = None,
       runner: Any = None, **over: Any) -> int:
    """One `night.run` over `env` with every collaborator injected."""

    def factory(s: settings_mod.Settings, r: bool) -> Any:
        rn = runner if runner is not None else FakeCatalogRunner(
            publish_results=list(publish or []), remote=r, npm=str(s.npm_path)
        )
        env.runners.append(rn)
        return rn

    kw: dict[str, Any] = dict(
        remote=remote,
        pipeline_root=env.root,
        settings=env.settings,
        pid_running=env.probe,
        gpu_available=lambda: True,
        runner_factory=factory,
        originals=env.originals,
        separator=env.separator,
        scorer=env.scorer,
        transcriber=env.transcriber,
        decode=env.decode,
        make_encoder=lambda ffmpeg: copy_encoder,
        models=None,
        clock=lambda: FIXED,
    )
    kw.update(over)
    return night.run(**kw)


def names(manifest: dict) -> list[tuple[str, str, str, str]]:
    return [(f["side"], f["kind"], f["format"], f["path"]) for f in manifest["files"]]
