"""Separator interface: types only, no model imports.

The real separator (task 5) and tests.pipeline.fakes.FakeSeparator both
expose the three methods of the Separator Protocol.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol, runtime_checkable

import numpy as np

SAMPLE_RATE = 48000


@dataclass(frozen=True)
class Audio:
    """48 kHz mono float32 samples."""

    samples: np.ndarray

    def __post_init__(self) -> None:
        if self.samples.ndim != 1:
            raise ValueError("Audio is mono: samples must be 1-D")
        if self.samples.dtype != np.float32:
            object.__setattr__(self, "samples", self.samples.astype(np.float32))

    @property
    def n_samples(self) -> int:
        return int(self.samples.shape[0])

    @property
    def rate(self) -> int:
        return SAMPLE_RATE


@dataclass(frozen=True)
class ChunkSettings:
    chunk_sec: float = 20.0
    crossfade_sec: float = 2.0
    retry_limit: int = 4
    silence_floor_db: float = -60.0
    activity_floor_db: float = -50.0


@dataclass(frozen=True)
class BandChoice:
    audio: Audio
    name: str
    # candidate name -> score, for every candidate
    leak_scores: dict[str, float] = field(default_factory=dict)
    kept_scores: dict[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class InstrumentRequest:
    kind: str  # file-name slug, e.g. "tenor-saxophone"
    prompt: str  # e.g. "tenor saxophone"


@dataclass(frozen=True)
class InstrumentResult:
    kind: str
    audio: Audio
    status: str = "ok"  # "ok" or "silent-chunk"
    draws: list[int] = field(default_factory=list)


@runtime_checkable
class Separator(Protocol):
    def voice(self, gained: Audio, *, vocal: bool) -> Audio | None: ...

    def band(self, gained: Audio, voice: Audio | None) -> BandChoice: ...

    def instruments(
        self,
        band: Audio,
        kinds: list[InstrumentRequest],
        settings: ChunkSettings,
    ) -> list[InstrumentResult]: ...
