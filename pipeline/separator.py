"""Separator interface and the real separator (`RealSeparator`).

The types and the Protocol need no models. `RealSeparator` (task 5.3) imports
torch, audio-separator and demucs lazily, inside the methods that run them, so
this module still imports without torch (tests/pipeline/test_import_guard.py).
tests.pipeline.fakes.FakeSeparator exposes the same three methods.
"""

from __future__ import annotations

import hashlib
import sys
import tempfile
import types
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

import numpy as np

from . import models as models_mod
from . import voice_ensemble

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
        side: str | None = None,
    ) -> list[InstrumentResult]: ...


# ---------------------------------------------------------------------------
# RealSeparator (task 5.3). Nothing below imports torch, demucs or
# audio-separator at module level.
# ---------------------------------------------------------------------------

MODELS_JSON = Path(__file__).with_name("models.json")
DEMUCS_MODEL = "htdemucs_ft"
PRECISION = "fp32"


@dataclass(frozen=True)
class VoiceModelSpec:
    """One of the four voice-ensemble models.

    `kind` "vocal": the model's vocals stem is the voice track and its other
    stem is the band. `kind` "instrumental": its instrumental stem is the band
    and the voice track is the Gained_Original minus that band.
    """

    tag: str  # rof, revive, resinst, fv7z
    name: str  # name in models.json
    kind: str  # "vocal" or "instrumental"

    @property
    def band_name(self) -> str:
        return f"{self.tag}_band"


# The ensemble order of the design (and of the stem test's ROFORMER_VOICES).
VOICE_MODELS: tuple[VoiceModelSpec, ...] = (
    VoiceModelSpec("rof", "BS-RoFormer ep_317 (viperx)", "vocal"),
    VoiceModelSpec("revive", "BS-RoFormer vocals revive v3e (unwa)", "vocal"),
    VoiceModelSpec("resinst", "BS-RoFormer instrumental Resurrection (unwa)", "instrumental"),
    VoiceModelSpec("fv7z", "Mel-Band RoFormer instrumental fv7z (Gabox)", "instrumental"),
)


@runtime_checkable
class StemRunner(Protocol):
    """Runs one RoFormer model. Mono 48 kHz float32 in; (vocal stem, non-vocal stem) out."""

    def split(self, spec: VoiceModelSpec, ckpt: Path, audio: np.ndarray) -> "tuple[np.ndarray, np.ndarray]": ...

    def close(self) -> None: ...


@runtime_checkable
class DemucsRunner(Protocol):
    """`split(audio)` returns (vocals, no_vocals); `close()` frees the model."""

    def split(self, audio: np.ndarray) -> "tuple[np.ndarray, np.ndarray]": ...

    def close(self) -> None: ...


def _stub_onnxruntime_if_missing() -> None:
    """audio-separator imports onnxruntime at the top; RoFormer needs only torch.

    onnxruntime is installed in pipeline/.venv, so normally nothing is stubbed.
    torchcodec and xformers are imported only by SAM Audio, which runs in its
    own interpreter, so they are not stubbed here.
    """
    import importlib.util

    if "onnxruntime" in sys.modules or importlib.util.find_spec("onnxruntime") is not None:
        return
    sys.modules["onnxruntime"] = types.SimpleNamespace(  # type: ignore[assignment]
        get_available_providers=lambda: ["CPUExecutionProvider"]
    )


def free_gpu() -> None:
    """Collect garbage and return cached CUDA memory (no-op without torch)."""
    import gc

    gc.collect()
    if "torch" not in sys.modules:
        return
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.synchronize()
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001
        pass


def _seed_deterministic() -> None:
    import torch

    torch.manual_seed(0)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(0)
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False


def _fit(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    return np.pad(x, (0, n - x.shape[0])) if x.shape[0] < n else x[:n]


class AudioSeparatorRunner:
    """Runs one RoFormer checkpoint through audio-separator, fp32, from the weights folder.

    The model is loaded for one `split` call and released after it.
    """

    def split(self, spec: VoiceModelSpec, ckpt: Path, audio: np.ndarray) -> "tuple[np.ndarray, np.ndarray]":
        _stub_onnxruntime_if_missing()
        import torch
        from audio_separator.separator import Separator

        _seed_deterministic()
        sep = model = stems = None
        with tempfile.TemporaryDirectory(prefix="gramophantom-sep-", ignore_cleanup_errors=True) as tmp:
            try:
                sep = Separator(model_file_dir=str(ckpt.parent), output_dir=tmp,
                                sample_rate=SAMPLE_RATE, log_level=40)
                sep.load_model(ckpt.name)
                model = sep.model_instance
                mix = np.stack([audio, audio]).astype(np.float32)
                with torch.no_grad():
                    stems = model.demix(mix)  # unnormalized, like the stem test
                vocal = nonvocal = None
                for key, y in stems.items():
                    arr = np.asarray(y, dtype=np.float32).mean(axis=0)
                    if "voc" in key.lower():
                        vocal = arr
                    else:
                        nonvocal = arr
                if vocal is None or nonvocal is None:
                    raise RuntimeError(f"unexpected stems: {sorted(stems)}")
                n = audio.shape[0]
                return _fit(vocal, n), _fit(nonvocal, n)
            finally:
                del sep, model, stems
                free_gpu()

    def close(self) -> None:
        free_gpu()


class RealSeparator:
    """The real Separator: audio-separator voice ensemble, band candidates, SAM Audio worker.

    Public API (the `Separator` Protocol plus run records):
      voice(gained, *, vocal=True) -> Audio | None
      band(gained, voice) -> BandChoice
      instruments(band, kinds, settings) -> list[InstrumentResult]
      run_info() -> dict    model names, versions and settings of the last runs
      release() -> None     free every model and cached output (GPU and RAM)

    Raises `models.ModelError` (`model-missing`, `model-checksum-mismatch`) before
    any weight is read by a model; other failures propagate as ordinary
    exceptions for night.py to map to `separation-failed`. `SamWorkerError`
    propagates from `instruments`.
    """

    def __init__(
        self,
        settings: Any = None,
        *,
        weights_folder: "str | Path | None" = None,
        models_json: "str | Path | None" = None,
        scorer: Any = None,
        sam_client: Any = None,
        runner: "StemRunner | None" = None,
        demucs: "DemucsRunner | None" = None,
    ) -> None:
        if weights_folder is None:
            if settings is None:
                raise ValueError("settings or weights_folder is required")
            weights_folder = settings.weights_folder
        self._settings = settings
        self._weights = Path(weights_folder)
        self._models_json = Path(models_json) if models_json else MODELS_JSON
        self._scorer = scorer
        self._sam = sam_client
        self._runner: StemRunner = runner if runner is not None else AudioSeparatorRunner()
        self._demucs = demucs
        self._models_file: "models_mod.ModelsFile | None" = None
        self._verified: "dict[str, Path] | None" = None
        # cache of the last Gained_Original's runs
        self._key: "tuple[int, str] | None" = None
        self._voice_tracks: dict[str, np.ndarray] = {}
        self._model_bands: dict[str, np.ndarray] = {}
        self._used_demucs = False
        self._last_band: "str | None" = None
        self._sam_info: "dict[str, str] | None" = None

    # -- weights ---------------------------------------------------------
    def _checked(self) -> "dict[str, Path]":
        """Verify the four voice models' files once; {model tag: ckpt path}."""
        if self._verified is None:
            mf = models_mod.load(self._models_json)
            self._models_file = mf
            ckpts: dict[str, Path] = {}
            for spec in VOICE_MODELS:
                entry = mf.find(spec.name)  # ModelError model-missing
                paths = models_mod.verify_model(self._weights, entry)
                ckpts[spec.tag] = paths[entry.files[0].file]
            self._verified = ckpts
        return self._verified

    def _versions(self) -> "dict[str, str]":
        mf = self._models_file or models_mod.load(self._models_json)
        return {s.tag: mf.find(s.name).files[0].sha256[:12] for s in VOICE_MODELS}

    # -- the four voice tracks ------------------------------------------------
    @staticmethod
    def _key_of(g: np.ndarray) -> "tuple[int, str]":
        return g.shape[0], hashlib.sha256(np.ascontiguousarray(g).tobytes()).hexdigest()

    def _ensure_runs(self, gained: Audio) -> None:
        g = gained.samples
        key = self._key_of(g)
        if self._key == key and len(self._voice_tracks) == len(VOICE_MODELS):
            return
        ckpts = self._checked()
        self._voice_tracks, self._model_bands, self._used_demucs = {}, {}, False
        self._key = None
        n = g.shape[0]
        try:
            for spec in VOICE_MODELS:
                vocal, band = self._runner.split(spec, ckpts[spec.tag], g)
                band = _fit(band, n)
                self._voice_tracks[spec.tag] = (
                    _fit(vocal, n) if spec.kind == "vocal" else (g - band).astype(np.float32)
                )
                self._model_bands[spec.band_name] = band
                self._runner.close()  # one model on the GPU at a time
        except BaseException:
            self._voice_tracks, self._model_bands = {}, {}
            raise
        finally:
            free_gpu()
        self._key = key

    def voice(self, gained: Audio, *, vocal: bool = True) -> "Audio | None":
        if not vocal:
            return None
        self._ensure_runs(gained)
        tracks = [self._voice_tracks[s.tag] for s in VOICE_MODELS]
        return Audio(voice_ensemble.ensemble_voice(tracks))

    # -- band --------------------------------------------------------------
    def _get_scorer(self) -> Any:
        if self._scorer is None:
            from .scorer import Scorer

            self._scorer = Scorer.from_weights(self._weights, self._models_json)
        return self._scorer

    def _get_demucs(self) -> "DemucsRunner":
        if self._demucs is None:
            from .scorer import DemucsListener

            self._demucs = DemucsListener(DEMUCS_MODEL)
        return self._demucs

    def band(self, gained: Audio, voice: "Audio | None") -> BandChoice:
        from . import bands

        if voice is None:
            # Non-vocal Side: no candidates. night.py passes only the Gained_Original here.
            self._last_band = bands.CLEAN_BAND_NAME
            return bands.nonvocal_band(gained)
        try:
            self._ensure_runs(gained)
            n = gained.n_samples
            demucs = self._get_demucs()
            _, no_vocals = demucs.split(gained.samples)
            self._used_demucs = True
            demucs.close()
            free_gpu()
            model_bands = dict(self._model_bands)
            model_bands["demucs_band"] = _fit(no_vocals, n)
            tracks = [self._voice_tracks[s.tag] for s in VOICE_MODELS]
            candidates = bands.make_candidates(gained, model_bands, tracks)
            scorer = self._get_scorer()

            def score(name: str, samples: np.ndarray) -> "tuple[float | None, float | None]":
                s = scorer.score("band", gained=gained, stem=Audio(samples))
                return getattr(s, "leak_db", None), getattr(s, "kept", None)

            choice = bands.choose_band(candidates, score)
            self._last_band = choice.name
            return choice
        finally:
            self.release()

    # -- instruments ---------------------------------------------------------
    def instruments(
        self, band: Audio, kinds: "list[InstrumentRequest]", settings: ChunkSettings,
        side: "str | None" = None,
    ) -> "list[InstrumentResult]":
        self.release()  # the Sam_Worker needs the GPU
        if self._sam is None:
            from .sam_client import ProcessSamClient

            if self._settings is None:
                raise ValueError("settings are required to start the Sam_Worker")
            self._sam = ProcessSamClient.from_settings(self._settings)
        extra = {} if side is None else {"side": side}
        results = self._sam.generate(band, kinds, settings, **extra)
        version = getattr(self._sam, "last_version", None)
        if isinstance(version, str) and version:
            self._sam_info = {"name": "sam-audio-large", "version": version}
        return results

    # -- records and cleanup ----------------------------------------------------
    def run_info(self) -> "dict[str, Any]":
        """Model names, versions (first 12 hex of the weight SHA-256) and settings of the voice and band runs."""
        versions = self._versions()
        models = [{"name": s.name, "version": versions[s.tag], "role": f"{s.tag} ({s.kind})"}
                  for s in VOICE_MODELS]
        info: dict[str, Any] = {
            "models": models,
            "settings": {
                "precision": PRECISION,
                "deterministic": True,
                "seed": 0,
                "sampleRate": SAMPLE_RATE,
                "ensemble": {
                    "rule": "quietest per cell; second quietest where one track is 20 dB under the others' median",
                    "nFft": voice_ensemble.N_FFT,
                    "hop": voice_ensemble.HOP,
                    "gapDb": voice_ensemble.GAP_DB,
                },
            },
            "band": self._last_band,
        }
        if self._used_demucs:
            info["models"].append({"name": DEMUCS_MODEL, "version": "hf-cache", "role": "demucs_band"})
        if self._sam_info is not None:
            info["sam"] = dict(self._sam_info)  # name and the version the worker reported
        return info

    def release(self) -> None:
        """Drop every loaded model and cached output; return GPU memory."""
        self._voice_tracks, self._model_bands, self._key = {}, {}, None
        for obj in (self._runner, self._demucs, self._scorer):
            fn = getattr(obj, "close", None)
            if callable(fn):
                try:
                    fn()
                except Exception:  # noqa: BLE001
                    pass
        free_gpu()
