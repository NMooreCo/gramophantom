"""Fakes for the pipeline tests: separator, transcriber, Catalog_Runner,
scorer and pid probe. None of them loads a model or starts a process."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np

from pipeline.catalog_runner import PublishResult
from pipeline.separator import (
    Audio,
    BandChoice,
    ChunkSettings,
    InstrumentRequest,
    InstrumentResult,
)

from .synthetic import SyntheticRecord

NEAR_SILENT_GAIN = 1e-6  # about -120 dB


class FakeSeparator:
    """Returns the known parts of a SyntheticRecord.

    silent_voice / silent_band / silent_instruments make that output
    near-silent. Every call is logged in `calls`.
    """

    def __init__(
        self,
        record: SyntheticRecord,
        *,
        silent_voice: bool = False,
        silent_band: bool = False,
        silent_instruments: set[str] | bool = False,
        instrument_parts: dict[str, np.ndarray] | None = None,
    ) -> None:
        self.record = record
        self.silent_voice = silent_voice
        self.silent_band = silent_band
        self.silent_instruments = silent_instruments
        self.instrument_parts = instrument_parts or {}
        self.calls: list[str] = []
        self.sides: list[str | None] = []

    def _maybe_quiet(self, x: np.ndarray, quiet: bool) -> Audio:
        return Audio(x * NEAR_SILENT_GAIN if quiet else x.copy())

    def voice(self, gained: Audio, *, vocal: bool) -> Audio | None:
        self.calls.append("voice")
        # RealSeparator reads `gained.samples`; a bare array broke the content screen in the full run
        assert isinstance(gained, Audio), "voice() takes an Audio, as the real separator does"
        if not vocal or self.record.voice is None:
            return None
        return self._maybe_quiet(self.record.voice, self.silent_voice)

    def band(self, gained: Audio, voice: Audio | None) -> BandChoice:
        self.calls.append("band")
        audio = self._maybe_quiet(self.record.band, self.silent_band)
        return BandChoice(
            audio=audio,
            name="mix-minus-voice",
            leak_scores={"mix-minus-voice": 60.0},
            kept_scores={"mix-minus-voice": 0.95},
        )

    def instruments(
        self,
        band: Audio,
        kinds: list[InstrumentRequest],
        settings: ChunkSettings,
        side: str | None = None,
    ) -> list[InstrumentResult]:
        self.calls.append("instruments")
        self.sides.append(side)
        out: list[InstrumentResult] = []
        for i, req in enumerate(kinds):
            if req.kind in self.instrument_parts:
                part = self.instrument_parts[req.kind]
            else:
                part = self.record.parts[i % len(self.record.parts)]
            if self.silent_instruments is True:
                quiet = True
            elif self.silent_instruments:
                quiet = req.kind in self.silent_instruments
            else:
                quiet = False
            out.append(
                InstrumentResult(
                    kind=req.kind,
                    audio=self._maybe_quiet(part, quiet),
                    status="silent-chunk" if quiet else "ok",
                    draws=[settings.retry_limit + 1 if quiet else 1],
                )
            )
        return out


# ---- transcriber ----------------------------------------------------------


@dataclass(frozen=True)
class Segment:
    start: float
    end: float
    text: str


class FakeTranscriber:
    """Returns scripted segments (placeholder terms only) and counts calls."""

    def __init__(self, segments: list[Segment] | None = None) -> None:
        self.segments = list(segments or [])
        self.calls = 0

    def transcribe(self, audio: Audio) -> list[Segment]:
        self.calls += 1
        return list(self.segments)


# ---- Catalog_Runner -------------------------------------------------------


class FakeCatalogRunner:
    """Records the argument lists a real Runner would build and returns
    scripted results. Never starts npm."""

    def __init__(
        self,
        publish_results: list[PublishResult] | None = None,
        queue_ok: bool = True,
        npm: str = "npm",
        remote: bool = False,
    ) -> None:
        self.publish_results = list(publish_results or [])
        self.queue_ok = queue_ok
        self.npm = npm
        self.remote = remote
        self.calls: list[list[str]] = []

    def queue(self) -> bool:
        args = [self.npm, "run", "catalog:queue"]
        if self.remote:
            args += ["--", "--remote"]
        self.calls.append(args)
        return self.queue_ok

    def publish(self, manifest_path: str) -> PublishResult:
        args = [self.npm, "run", "catalog:publish", "--", manifest_path]
        if self.remote:
            args.append("--remote")
        self.calls.append(args)
        if self.publish_results:
            return self.publish_results.pop(0)
        return PublishResult()


# ---- scorer ---------------------------------------------------------------


@dataclass(frozen=True)
class FakeScores:
    leak_db: float | None
    kept: float | None  # None for kinds with no Kept score or a failed listener


class FakeScorer:
    """Scripted Leak_Score and Kept_Score per kind. Unscripted kinds get
    `default`. clean and dust are never scored by the real scorer; the fake
    returns None for them."""

    UNSCORED = ("clean", "dust")

    def __init__(
        self,
        scripted: dict[str, FakeScores] | None = None,
        default: FakeScores = FakeScores(leak_db=60.0, kept=0.95),
    ) -> None:
        self.scripted = dict(scripted or {})
        self.default = default
        self.calls: list[str] = []

    def score(self, kind: str, stem: Audio | None = None) -> FakeScores | None:
        self.calls.append(kind)
        if kind in self.UNSCORED:
            return None
        return self.scripted.get(kind, self.default)


# ---- pid probe ------------------------------------------------------------


class FakePidProbe:
    """Callable `pid_running(pid) -> bool` over a set of running pids."""

    def __init__(self, running: set[int] | None = None) -> None:
        self.running: set[int] = set(running or ())
        self.asked: list[int] = []

    def __call__(self, pid: int) -> bool:
        self.asked.append(pid)
        return pid in self.running


PidProbe = Callable[[int], bool]


# ---- Sam_Worker client ----------------------------------------------------


class FakeSamClient:
    """Implements the `pipeline.sam_client.SamClient` Protocol. Returns the
    scripted parts, or raises SamWorkerError when `fail` is set."""

    def __init__(self, parts: dict[str, np.ndarray], fail: str | None = None) -> None:
        self.parts = parts
        self.fail = fail
        self.calls = 0
        self.sides: list[str | None] = []

    def generate(
        self,
        band: Audio,
        requests: list[InstrumentRequest],
        settings: ChunkSettings,
        side: str | None = None,
    ) -> list[InstrumentResult]:
        from pipeline.sam_client import SamWorkerError

        self.calls += 1
        self.sides.append(side)
        if self.fail is not None:
            raise SamWorkerError(self.fail)
        return [
            InstrumentResult(kind=r.kind, audio=Audio(self.parts[r.kind].copy()), draws=[1])
            for r in requests
        ]
