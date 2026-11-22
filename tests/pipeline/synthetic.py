"""Synthetic records: tone and noise parts with known contents.

No real audio. Personnel names are placeholders.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from hypothesis import strategies as st

RATE = 48000
INSTRUMENTS = ["tenor saxophone", "clarinet", "banjo", "trumpet", "piano", "tuba"]


@dataclass(frozen=True)
class SyntheticRecord:
    mix: np.ndarray  # float32, voice + band + noise
    voice: np.ndarray | None  # None when the record has no voice part
    band: np.ndarray  # sum of the tone parts
    noise: np.ndarray
    parts: list[np.ndarray]  # the individual tone parts of the band
    freqs: list[float]
    personnel: str
    rate: int = RATE

    @property
    def n_samples(self) -> int:
        return int(self.mix.shape[0])


def personnel_string(n: int) -> str:
    """Placeholder personnel in the catalog form, e.g.
    'Player A (instrumentalist : tenor saxophone)'."""
    names = "ABCDEFGH"
    return ", ".join(
        f"Player {names[i % len(names)]} (instrumentalist : {INSTRUMENTS[i % len(INSTRUMENTS)]})"
        for i in range(n)
    )


def _tone(freq: float, level: float, n: int, rate: int) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / rate
    return (level * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def make_record(
    seed: int,
    duration_sec: float = 1.0,
    n_parts: int = 2,
    with_voice: bool = True,
    rate: int = RATE,
    noise_level: float = 0.005,
) -> SyntheticRecord:
    """Build a record: 1 to 4 tone parts, optional voice part, plus noise."""
    if not 1 <= n_parts <= 4:
        raise ValueError("n_parts must be 1 to 4")
    rng = np.random.default_rng(seed)
    n = max(1, int(round(duration_sec * rate)))
    freqs = [float(f) for f in rng.uniform(80.0, 2000.0, size=n_parts)]
    levels = [float(v) for v in rng.uniform(0.05, 0.2, size=n_parts)]
    parts = [_tone(f, lv, n, rate) for f, lv in zip(freqs, levels)]
    band = np.sum(parts, axis=0, dtype=np.float32)
    voice = None
    if with_voice:
        vf = float(rng.uniform(200.0, 800.0))
        voice = _tone(vf, float(rng.uniform(0.1, 0.25)), n, rate)
    noise = (noise_level * rng.standard_normal(n)).astype(np.float32)
    mix = band + noise
    if voice is not None:
        mix = mix + voice
    return SyntheticRecord(
        mix=mix.astype(np.float32),
        voice=voice,
        band=band,
        noise=noise,
        parts=parts,
        freqs=freqs,
        personnel=personnel_string(n_parts),
        rate=rate,
    )


@st.composite
def records(draw, max_sec: float = 30.0, rate: int = 8000) -> SyntheticRecord:
    """Hypothesis strategy: 1 to 4 parts, 1 s to max_sec, voice or not.
    Defaults to a low sample rate to keep examples fast."""
    return make_record(
        seed=draw(st.integers(0, 2**31 - 1)),
        duration_sec=draw(st.floats(1.0, max_sec)),
        n_parts=draw(st.integers(1, 4)),
        with_voice=draw(st.booleans()),
        rate=rate,
    )
