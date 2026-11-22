"""Quality_Scorer decision logic (pure).

Requirement 9 and the design's Quality_Scorer section. This module holds only
the threshold decision and the helper that applies it to a stem record. The
real listeners (torch, demucs, audio-separator) arrive in task 5 and are never
imported here.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Mapping, Optional, Tuple

UNSCORED_KINDS = frozenset({"clean", "dust"})
INSTRUMENT_KEY = "instrument"

LEAK_BELOW = "leak-below-threshold"
KEPT_BELOW = "kept-below-threshold"
NO_THRESHOLD = "no-threshold"
SCORE_UNAVAILABLE = "score-unavailable"


@dataclass(frozen=True)
class Scores:
    """Median Leak_Score (dB) and Kept_Score (0..1) of a Stem.

    A value of None (or NaN) means the score is unavailable, for example
    because a listener failed.
    """

    leak_db: Optional[float] = None
    kept: Optional[float] = None
    listener_leak: Tuple[float, ...] = ()
    listener_kept: Tuple[float, ...] = ()


@dataclass(frozen=True)
class Thresholds:
    """Minimum scores per kind, from Settings.

    Keys are `voice`, `band` and `instrument` (used for every Instrument_Stem
    kind). A kind named explicitly in a mapping takes precedence. A kind with
    no entry in either mapping has no Threshold.
    """

    leak_db: Mapping[str, float] = field(default_factory=dict)
    kept: Mapping[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class Decision:
    scored: bool
    publish: bool
    reasons: Tuple[str, ...] = ()
    leak_db: Optional[float] = None
    kept: Optional[float] = None
    leak_threshold: Optional[float] = None
    kept_threshold: Optional[float] = None


def _lookup(table: Mapping[str, float], kind: str) -> Optional[float]:
    if kind in table:
        return table[kind]
    if kind not in ("voice", "band"):
        return table.get(INSTRUMENT_KEY)
    return None


def _missing(value: Optional[float]) -> bool:
    return value is None or (isinstance(value, float) and math.isnan(value))


def decide_quality(kind: str, scores: Optional[Scores], thresholds: Thresholds,
                   *, vocal: bool = True) -> Decision:
    """Decide whether a Stem publishes. A score equal to its Threshold passes.

    The band of a non-vocal Side is the restored record itself: it is not
    scored and it publishes.
    """
    if kind in UNSCORED_KINDS or (kind == "band" and not vocal):
        return Decision(scored=False, publish=True)

    leak_t = _lookup(thresholds.leak_db, kind)
    kept_t = _lookup(thresholds.kept, kind)
    leak = scores.leak_db if scores is not None else None
    kept = scores.kept if scores is not None else None

    if leak_t is None and kept_t is None:
        return Decision(True, False, (NO_THRESHOLD,), leak, kept, None, None)

    # A score with no Threshold for this kind is not checked.
    if (leak_t is not None and _missing(leak)) or (kept_t is not None and _missing(kept)):
        return Decision(True, False, (SCORE_UNAVAILABLE,), leak, kept, leak_t, kept_t)

    reasons = []
    if leak_t is not None and leak < leak_t:  # type: ignore[operator]
        reasons.append(LEAK_BELOW)
    if kept_t is not None and kept < kept_t:  # type: ignore[operator]
        reasons.append(KEPT_BELOW)
    return Decision(True, not reasons, tuple(reasons), leak, kept, leak_t, kept_t)


def apply_decision(stem: Mapping[str, Any], decision: Decision) -> dict:
    """Return a copy of a Stem record with the decision applied.

    A publishing decision sets `status` to `published`. Otherwise `status` is
    `withheld`, `reasons` lists the reasons and `review_copy` is True so the
    caller copies the files to the Review_Folder. A withheld Stem is never
    `published`. The `quality` object carries `scored` and, when scored, both
    scores and the Thresholds used.
    """
    out = dict(stem)
    quality: dict = {"scored": decision.scored}
    if decision.scored:
        quality.update(
            leakDb=decision.leak_db,
            keptScore=decision.kept,
            leakThreshold=decision.leak_threshold,
            keptThreshold=decision.kept_threshold,
        )
    out["quality"] = quality
    if decision.publish:
        out["status"] = "published"
        out["reasons"] = []
        out["review_copy"] = False
    else:
        out["status"] = "withheld"
        out["reasons"] = list(decision.reasons)
        out["review_copy"] = True
    return out


# ---------------------------------------------------------------------------
# The real Scorer (task 5.6). Everything above is pure. Nothing below imports
# torch, demucs or audio-separator at module level: the real listeners import
# them lazily, the first time a split is asked for.
# ---------------------------------------------------------------------------
import os  # noqa: E402
from pathlib import Path  # noqa: E402
from typing import Callable, Protocol, Sequence, runtime_checkable  # noqa: E402

import numpy as np  # noqa: E402

SCORE_RATE = 48000
FRAME_SECONDS = 0.5
LOUD_WITHIN_DB = 25.0
LOUD_PERCENTILE = 90
MIN_AGREE = 2
LISTENER_NAMES = ("htdemucs_ft", "htdemucs_6s", "kim")
KIM_MODEL_NAME = "Mel-Band RoFormer vocals (Kim)"
KIM_CKPT = "roformer/vocals_mel_band_roformer.ckpt"
_EPS = 1e-12


@runtime_checkable
class Listener(Protocol):
    """Splits mono 48 kHz float audio into (vocals, no_vocals), same length."""

    name: str

    def split(self, audio: np.ndarray) -> Tuple[np.ndarray, np.ndarray]: ...


def _samples(x: Any) -> np.ndarray:
    """Accept an Audio object (`.samples`) or an array; return float32 1-D."""
    a = np.asarray(getattr(x, "samples", x), dtype=np.float32)
    if a.ndim != 1:
        raise ValueError("scorer audio is mono: samples must be 1-D")
    return a


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x, dtype=np.float64)) + _EPS))


def _frame_len(rate: int = SCORE_RATE) -> int:
    return int(round(FRAME_SECONDS * rate))


def frame_levels_db(x: np.ndarray, hop: int) -> np.ndarray:
    """RMS level in dB of each whole 0.5 s frame (a clip shorter than a frame is one frame)."""
    n = max(1, len(x) // hop)
    h = hop if len(x) >= hop else max(1, len(x))
    return np.array([20 * np.log10(_rms(x[i * h:(i + 1) * h])) for i in range(n)])


def loud_frames(x: np.ndarray, hop: int) -> np.ndarray:
    """Boolean per frame: within 25 dB of the 90th-percentile frame level."""
    levels = frame_levels_db(x, hop)
    return levels > np.percentile(levels, LOUD_PERCENTILE) - LOUD_WITHIN_DB


def sung_frames(listener_vocals: Sequence[np.ndarray], hop: int) -> np.ndarray:
    """Frames where at least two of three listeners hear a loud voice."""
    flags = [loud_frames(v, hop) for v in listener_vocals]
    n = min(len(f) for f in flags)
    votes = sum(f[:n].astype(int) for f in flags)
    return votes >= MIN_AGREE


def _select(x: np.ndarray, frames: np.ndarray, hop: int) -> np.ndarray:
    """Concatenate the chosen frames of x (padded with zeros if x is short)."""
    n = len(frames)
    h = hop if len(x) >= hop else max(1, len(x))
    need = n * h
    if len(x) < need:
        x = np.pad(x, (0, need - len(x)))
    return x[:need].reshape(n, h)[frames].reshape(-1)


def _fit(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    return np.pad(x, (0, n - len(x))) if len(x) < n else x[:n]


def correlation(a: Any, b: Any) -> float:
    """Absolute Pearson correlation of two mono signals (cut to the shorter)."""
    x, y = _samples(a), _samples(b)
    n = min(len(x), len(y))
    if n < 2:
        return 0.0
    x, y = x[:n].astype(np.float64), y[:n].astype(np.float64)
    x, y = x - x.mean(), y - y.mean()
    d = float(np.sqrt(np.dot(x, x) * np.dot(y, y)))
    return 0.0 if d <= 0 else abs(float(np.dot(x, y)) / d)


def _median(values: Sequence[float]) -> float:
    return float(np.median(np.asarray(values, dtype=np.float64)))


class Scorer:
    """The Quality_Scorer: median of three listeners.

    `score(kind, gained=..., stem=...)` returns `Scores`. Any listener that
    raises, or any non-finite value, gives `Scores(None, None)` so that
    `decide_quality` reports `score-unavailable`. The listener splits of the
    last Gained_Original are cached, so scoring many candidates of one record
    splits the record once.
    """

    def __init__(self, listeners: Optional[Sequence[Listener]] = None, *,
                 listener_factory: Optional[Callable[[], Sequence[Listener]]] = None) -> None:
        if listeners is None and listener_factory is None:
            raise ValueError("give listeners or a listener_factory")
        self._listeners: Optional[Tuple[Listener, ...]] = tuple(listeners) if listeners is not None else None
        self._factory = listener_factory
        self._cache_key: Optional[bytes] = None
        self._cache: Optional[Tuple[Tuple[np.ndarray, np.ndarray], ...]] = None

    @classmethod
    def from_weights(cls, weights_folder: "str | Path", models_json: "str | Path | None" = None) -> "Scorer":
        """A Scorer with the three real listeners, loaded lazily on first use."""
        return cls(listener_factory=lambda: default_listeners(weights_folder, models_json))

    def listeners(self) -> Tuple[Listener, ...]:
        if self._listeners is None:
            assert self._factory is not None
            self._listeners = tuple(self._factory())
        if len(self._listeners) != 3:
            raise ValueError("the Scorer needs exactly three listeners")
        return self._listeners

    def close(self) -> None:
        """Drop cached splits and ask each listener to free its model."""
        self._cache_key, self._cache = None, None
        for ls in self._listeners or ():
            fn = getattr(ls, "close", None)
            if callable(fn):
                fn()

    def _split_all(self, audio: np.ndarray) -> Tuple[Tuple[np.ndarray, np.ndarray], ...]:
        out = []
        for ls in self.listeners():
            v, nv = ls.split(audio)
            out.append((_fit(v, len(audio)), _fit(nv, len(audio))))
        return tuple(out)

    def _gained_splits(self, gained: np.ndarray) -> Tuple[Tuple[np.ndarray, np.ndarray], ...]:
        key = gained.tobytes()
        if self._cache_key != key or self._cache is None:
            self._cache = self._split_all(gained)
            self._cache_key = key
        return self._cache

    def score(self, kind: str, gained: Any = None, stem: Any = None) -> Scores:
        if kind in UNSCORED_KINDS:
            return Scores()
        try:
            return self._score(kind, gained, stem)
        except Exception:  # noqa: BLE001 - a failed listener means no median
            return Scores(None, None)

    def _score(self, kind: str, gained: Any, stem: Any) -> Scores:
        if stem is None:
            raise ValueError("stem is required")
        s = _samples(stem)
        hop = _frame_len()
        g = _samples(gained) if gained is not None else None
        if g is not None:
            s = _fit(s, len(g))
        g_splits = self._gained_splits(g) if g is not None else None
        s_splits = self._split_all(s)

        sung = sung_frames([v for v, _ in g_splits], hop) if g_splits is not None else None
        if sung is None or not sung.any():
            sung = loud_frames(s, hop)  # instrumental: the stem's own loud frames

        leaks, kepts = [], []
        for i, (s_voc, s_nov) in enumerate(s_splits):
            sel_stem = _select(s, sung, hop)
            unwanted = s_nov if kind == "voice" else s_voc
            share_db = 20 * np.log10(_rms(_select(unwanted, sung, hop)) / _rms(sel_stem))
            leaks.append(float(-share_db))
            if kind == "voice" and g_splits is not None:
                k = _rms(_select(s_voc, sung, hop)) / _rms(_select(g_splits[i][0], sung, hop))
                kepts.append(float(min(1.0, max(0.0, k))))
        if not all(np.isfinite(leaks)) or not all(np.isfinite(kepts)):
            return Scores(None, None)
        kept = _median(kepts) if len(kepts) == 3 else None
        return Scores(_median(leaks), kept, tuple(leaks), tuple(kepts))


# --- real listeners --------------------------------------------------------

def _resample(x: np.ndarray, src: int, dst: int) -> np.ndarray:
    if src == dst:
        return x
    import torch
    import torchaudio.functional as F

    y = F.resample(torch.from_numpy(np.ascontiguousarray(x, dtype=np.float32)), src, dst)
    return y.numpy()


def _device() -> str:
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


class DemucsListener:
    """htdemucs_ft or htdemucs_6s, two stems (vocals / everything else), from the HF cache only."""

    def __init__(self, model_name: str) -> None:
        self.name = model_name
        self._model: Any = None

    def _load(self) -> Any:
        if self._model is None:
            os.environ["HF_HUB_OFFLINE"] = "1"
            try:
                import huggingface_hub.constants as hc

                hc.HF_HUB_OFFLINE = True
            except Exception:  # noqa: BLE001
                pass
            from demucs.pretrained import get_model

            m = get_model(self.name)  # hf_hub_download resolves from the local cache when offline
            m.to(_device())
            m.eval()
            self._model = m
        return self._model

    def split(self, audio: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        import torch
        from demucs.apply import apply_model

        model = self._load()
        n = len(audio)
        sr = int(model.samplerate)
        mono = _resample(np.asarray(audio, dtype=np.float32), SCORE_RATE, sr)
        wav = torch.from_numpy(mono)[None].repeat(2, 1)
        ref = wav.mean(0)
        mean, std = ref.mean(), ref.std() + 1e-8
        wav = (wav - mean) / std
        with torch.no_grad():
            out = apply_model(model, wav[None], shifts=0, split=True, overlap=0.25,
                              device=_device(), progress=False)[0]
        out = out * std + mean
        vi = list(model.sources).index("vocals")
        vocals = out[vi]
        rest = out.sum(0) - vocals
        res = []
        for t in (vocals, rest):
            res.append(_fit(_resample(t.mean(0).float().cpu().numpy(), sr, SCORE_RATE), n))
        return res[0], res[1]

    def close(self) -> None:
        self._model = None
        _free_gpu()


class KimListener:
    """Kim's Mel-Band RoFormer through audio-separator; weights from the weights folder, SHA-256 checked."""

    name = "kim"

    def __init__(self, weights_folder: "str | Path", models_json: "str | Path | None" = None) -> None:
        self._weights = Path(weights_folder)
        self._models_json = Path(models_json) if models_json else Path(__file__).with_name("models.json")
        self._model: Any = None
        self._sep: Any = None
        self._tmp: Any = None

    def _load(self) -> Any:
        if self._model is None:
            import tempfile

            from . import models as models_mod

            entry = models_mod.load(self._models_json).find(KIM_MODEL_NAME)
            paths = models_mod.verify_model(self._weights, entry)  # raises ModelError
            ckpt = paths[KIM_CKPT]
            from audio_separator.separator import Separator

            self._tmp = tempfile.TemporaryDirectory(prefix="gramophantom-kim-")
            sep = Separator(model_file_dir=str(ckpt.parent), output_dir=self._tmp.name,
                            sample_rate=44100, log_level=40)
            sep.load_model(ckpt.name)
            self._sep, self._model = sep, sep.model_instance
        return self._model

    def split(self, audio: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        n = len(audio)
        model = self._load()
        x = _resample(np.asarray(audio, dtype=np.float32), SCORE_RATE, 44100)
        stems = model.demix(np.stack([x, x]))
        vocals = novocals = None
        for key, y in stems.items():
            if "voc" in key.lower() and "no" not in key.lower().replace("voc", ""):
                vocals = np.asarray(y).mean(axis=0)
            else:
                novocals = np.asarray(y).mean(axis=0)
        if vocals is None:
            raise RuntimeError("Kim model returned no vocals stem")
        if novocals is None:
            novocals = x[: len(vocals)] - vocals
        return (_fit(_resample(vocals.astype(np.float32), 44100, SCORE_RATE), n),
                _fit(_resample(novocals.astype(np.float32), 44100, SCORE_RATE), n))

    def close(self) -> None:
        self._model = self._sep = None
        if self._tmp is not None:
            self._tmp.cleanup()
            self._tmp = None
        _free_gpu()


def _free_gpu() -> None:
    try:
        import gc

        gc.collect()
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001
        pass


_LISTENER_CACHE: dict = {}


def default_listeners(weights_folder: "str | Path", models_json: "str | Path | None" = None) -> Tuple[Listener, ...]:
    """The three real listeners (ft, 6s, kim), one set per weights folder per process.

    The models load on the first split and stay loaded. Call `release_listeners()`
    to free them (and GPU memory).
    """
    key = (str(Path(weights_folder).resolve()), str(models_json) if models_json else None)
    if key not in _LISTENER_CACHE:
        _LISTENER_CACHE[key] = (DemucsListener("htdemucs_ft"), DemucsListener("htdemucs_6s"),
                                KimListener(weights_folder, models_json))
    return _LISTENER_CACHE[key]


def release_listeners() -> None:
    for ls_set in _LISTENER_CACHE.values():
        for ls in ls_set:
            ls.close()
    _LISTENER_CACHE.clear()
