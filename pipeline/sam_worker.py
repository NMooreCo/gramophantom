"""Sam_Worker: runs SAM Audio for every instrument of one Side (design section 8).

Start it as ``<samPython> -E -m pipeline.sam_worker`` with the repo root as the
working directory (``-P`` would stop ``-m`` finding the package). It reads one
``gramophantom-sam-request/1`` JSON document on standard input and prints
exactly one ``gramophantom-sam-reply/1`` document on standard output. Everything
else goes to standard error. Audio travels in WAV files named in the request.

Importing this module loads only the standard library, numpy, ``pipeline.chunks``
and ``pipeline.models``. torch, soundfile and sam_audio are imported inside
``run`` once a request has been read. It reads the band only, never the
Original, and never uses SAM Audio's residual.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from pipeline import chunks, models

REQUEST_FORMAT = "gramophantom-sam-request/1"
REPLY_FORMAT = "gramophantom-sam-reply/1"
MODEL_NAME = "sam-audio-large"
MODELS_JSON_NAME = "SAM Audio large (Meta)"
WEIGHTS_FILE = "model.safetensors"  # a lossless conversion of Meta's checkpoint.pt
RATE = 48000

MODEL_MISSING = "model-missing"
MODEL_CHECKSUM_MISMATCH = "model-checksum-mismatch"
CUDA_ERROR = "cuda-error"
WORKER_ERROR = "worker-error"

_KIND_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
_SIDE_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,99}$")


class WorkerError(Exception):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


# --------------------------------------------------------------------------
# Request

class Request:
    def __init__(self, doc: object) -> None:
        if not isinstance(doc, dict) or doc.get("format") != REQUEST_FORMAT:
            raise WorkerError(WORKER_ERROR, "bad request format")

        def text(key: str) -> str:
            v = doc.get(key)
            if not isinstance(v, str) or not v:
                raise WorkerError(WORKER_ERROR, f"bad request key {key}")
            return v

        def number(key: str) -> float:
            v = doc.get(key)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
                raise WorkerError(WORKER_ERROR, f"bad request key {key}")
            return float(v)

        self.side = text("side")
        if not _SIDE_RE.match(self.side):
            raise WorkerError(WORKER_ERROR, "bad request key side")
        self.model_dir = text("modelDir")
        self.band_path = text("bandPath")
        self.out_dir = text("outDir")
        self.chunk_sec = number("chunkSec")
        self.crossfade_sec = number("crossfadeSec")
        self.silence_floor_db = number("silenceFloorDb")
        self.activity_floor_db = number("activityFloorDb")
        retry = doc.get("retryLimit")
        if isinstance(retry, bool) or not isinstance(retry, int) or retry < 0:
            raise WorkerError(WORKER_ERROR, "bad request key retryLimit")
        self.retry_limit = retry
        items = doc.get("instruments")
        if not isinstance(items, list):
            raise WorkerError(WORKER_ERROR, "bad request key instruments")
        self.instruments: list[tuple[str, str]] = []
        seen: set[str] = set()
        for it in items:
            kind = it.get("kind") if isinstance(it, dict) else None
            prompt = it.get("prompt") if isinstance(it, dict) else None
            if not (isinstance(kind, str) and _KIND_RE.match(kind)
                    and isinstance(prompt, str) and prompt.strip()) or kind in seen:
                raise WorkerError(WORKER_ERROR, "bad request key instruments")
            seen.add(kind)
            self.instruments.append((kind, prompt))


# --------------------------------------------------------------------------
# Stubs (as stem-test/sam_setup.py does)

class _TorchcodecUnavailable:
    def __init__(self, *args: object, **kwargs: object) -> None:
        raise RuntimeError("torchcodec isn't available here: pass audio to SAM Audio as tensors.")


class _AttentionBias:
    """Stand-in type so perception_models' type hints still resolve."""


def _xformers_unavailable(*args: object, **kwargs: object) -> None:
    raise RuntimeError("xformers isn't installed here: use a non-xformers attention mode.")


def install_stubs() -> None:
    """Install stand-ins for torchcodec and xformers before sam_audio is imported."""
    import importlib.machinery
    import types

    import transformers.utils.import_utils  # noqa: F401  (records torchcodec as missing first)

    root = types.ModuleType("torchcodec")
    decoders = types.ModuleType("torchcodec.decoders")
    encoders = types.ModuleType("torchcodec.encoders")
    for m in (root, decoders, encoders):
        m.__spec__ = importlib.machinery.ModuleSpec(m.__name__, None)
    decoders.AudioDecoder = decoders.VideoDecoder = _TorchcodecUnavailable
    encoders.AudioEncoder = _TorchcodecUnavailable
    root.decoders, root.encoders = decoders, encoders
    sys.modules.setdefault("torchcodec", root)
    sys.modules.setdefault("torchcodec.decoders", decoders)
    sys.modules.setdefault("torchcodec.encoders", encoders)

    xroot = types.ModuleType("xformers")
    ops = types.ModuleType("xformers.ops")
    ops.AttentionBias = _AttentionBias
    ops.fmha = types.SimpleNamespace(memory_efficient_attention=_xformers_unavailable)
    for m in (xroot, ops):
        m.__spec__ = importlib.machinery.ModuleSpec(m.__name__, None)
    xroot.ops = ops
    sys.modules.setdefault("xformers", xroot)
    sys.modules.setdefault("xformers.ops", ops)


# --------------------------------------------------------------------------
# Work

def _check_weights(model_dir: str) -> str:
    """SHA-256 check of the SAM files; returns the version (12 hex digits)."""
    try:
        mf = models.load(Path(__file__).with_name("models.json"))
        model = mf.find(MODELS_JSON_NAME)
        models.verify_model(model_dir, model)
    except models.ModelError as e:
        raise WorkerError(e.code, e.code) from None
    ckpt = next((f for f in model.files if f.file.endswith(WEIGHTS_FILE)), None)
    if ckpt is None:
        raise WorkerError(MODEL_MISSING, MODEL_MISSING)
    return ckpt.sha256[:12]


def _log(msg: str) -> None:
    print(f"[sam_worker] {msg}", file=sys.stderr, flush=True)


def run(req: Request) -> dict:
    import soundfile as sf

    from pipeline import lowmem  # lazy: keeps the import-time surface to chunks, models, numpy

    t0 = time.time()
    version = _check_weights(req.model_dir)
    _log(f"weights verified in {time.time() - t0:.0f} s")

    data, rate = sf.read(req.band_path, dtype="float32", always_2d=False)
    if rate != RATE or data.ndim != 1:
        raise WorkerError(WORKER_ERROR, "band must be 48 kHz mono")
    band = np.ascontiguousarray(data, dtype=np.float32)
    out_dir = Path(req.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    results: list[dict] = []
    if req.instruments and band.size:
        plan = chunks.plan(band.size, RATE, req.chunk_sec, req.crossfade_sec)
    else:
        plan = None
    floors = SimpleNamespace(
        silence_floor_db=req.silence_floor_db, activity_floor_db=req.activity_floor_db
    )

    model = processor = torch = None
    try:
        if plan is not None:
            install_stubs()
            import torch  # noqa: F811

            model, processor = load_model(str(Path(req.model_dir) / MODEL_NAME))
        _run_instruments(req, band, plan, floors, model, processor, torch, out_dir, results, sf)
    finally:
        # One Side per worker: give the GPU back at the end of every request.
        del model, processor
        lowmem.free_gpu()
        _log_stats("end", torch)

    return {"format": REPLY_FORMAT, "ok": True, "model": MODEL_NAME,
            "version": version, "results": results}


def _log_stats(label: str, torch: object | None) -> None:
    from pipeline import lowmem

    mem = lowmem.process_memory()
    stats = {k: round(v / 2**30, 2) for k, v in mem.items()}
    if torch is not None and torch.cuda.is_available():  # type: ignore[attr-defined]
        stats["gpuPeakAllocatedGiB"] = round(torch.cuda.max_memory_allocated() / 2**30, 2)  # type: ignore[attr-defined]
        stats["gpuAllocatedGiB"] = round(torch.cuda.memory_allocated() / 2**30, 2)  # type: ignore[attr-defined]
    _log(f"memory {label} (GiB): {json.dumps(stats)}")


def _codec_in_float32(torch: object, codec: object) -> None:
    """Keep the DAC-VAE codec (0.4 GiB) in float32 and outside autocast: it
    sets the sound quality, and it costs little memory."""
    forward, decode = codec.forward, codec.decode  # type: ignore[attr-defined]

    def fwd(x):  # noqa: ANN001, ANN202
        with torch.autocast("cuda", enabled=False):  # type: ignore[attr-defined]
            return forward(x.float())

    def dec(z):  # noqa: ANN001, ANN202
        with torch.autocast("cuda", enabled=False):  # type: ignore[attr-defined]
            return decode(z.float())

    codec.forward, codec.decode = fwd, dec  # type: ignore[attr-defined]


def load_model(sam_dir: str):  # noqa: ANN201
    """Load sam-audio-large on CUDA without a second copy in system RAM.

    Built on the meta device, weights opened with safe_open and streamed one tensor
    at a time from safetensors, cast to bfloat16 (the codec stays float32), assigned in place.
    The T5 text encoder is not in the checkpoint: it is built normally from the
    local Hugging Face cache (offline).
    """
    import torch
    import importlib

    from sam_audio import SAMAudio, SAMAudioProcessor

    from pipeline import lowmem

    # `sam_audio.model.model` as an attribute chain is shadowed by the package's own names.
    model_mod = importlib.import_module("sam_audio.model.model")

    if not torch.cuda.is_available():
        raise WorkerError(CUDA_ERROR, "CUDA is not available")
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
    t1 = time.time()
    doc = json.loads((Path(sam_dir) / "config.json").read_text(encoding="utf-8"))
    for key in ("visual_ranker", "text_ranker", "span_predictor"):  # separation only
        doc[key] = None
    cfg = SAMAudio.config_cls(**doc)

    text_encoder = model_mod.T5TextEncoder(cfg.text_encoder)  # small, real, CPU
    original = model_mod.T5TextEncoder
    model_mod.T5TextEncoder = lambda _cfg: text_encoder  # type: ignore[assignment]
    try:
        with lowmem.meta_init():
            model = SAMAudio(cfg)
    finally:
        model_mod.T5TextEncoder = original  # type: ignore[assignment]

    state = lowmem.open_checkpoint(Path(sam_dir) / WEIGHTS_FILE)
    report = lowmem.load_checkpoint(
        model, state, "cuda",
        lambda key, _t: torch.float32 if key.startswith("audio_codec.") else torch.bfloat16,
        allow_missing=r"^(text_encoder|visual_ranker|text_ranker|span_predictor)",
        after_batch=lowmem.trim_working_set,
    )
    state.close()
    del state
    text_encoder.to(dtype=torch.bfloat16)
    lowmem.finish(model, "cuda")
    model.eval()
    _codec_in_float32(torch, model.audio_codec)
    lowmem.trim_working_set()
    processor = SAMAudioProcessor.from_pretrained(sam_dir)
    _log(f"model loaded in {time.time() - t1:.0f} s: {report.n_tensors} tensors, "
         f"{report.n_bytes / 2**30:.1f} GiB on cuda, none on meta")
    _log_stats("after load", torch)
    return model, processor


def _run_instruments(req, band, plan, floors, model, processor, torch, out_dir, results, sf) -> None:  # noqa: ANN001
    for kind, prompt in req.instruments:
        if plan is None:
            audio = np.zeros(band.size, dtype=np.float32)
            status, draws = "ok", []
        else:
            def draw(start: int, end: int, chunk: int, try_no: int,
                     _prompt: str = prompt, _kind: str = kind) -> np.ndarray:
                # The only source of randomness: seed right before the draw.
                seed = chunks.draw_seed(req.side, _kind, chunk, try_no)
                torch.manual_seed(seed)
                torch.cuda.manual_seed_all(seed)
                wav = torch.from_numpy(band[start:end].copy()).unsqueeze(0)
                batch = processor(descriptions=[_prompt], audios=[wav]).to("cuda")
                with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
                    res = model.separate(batch, predict_spans=False, reranking_candidates=1)
                piece = res.target[0].float().cpu().numpy().reshape(-1)[: end - start]
                if piece.size < end - start:
                    piece = np.pad(piece, (0, end - start - piece.size))
                return piece.astype(np.float32)

            t2 = time.time()
            r = chunks.generate(None, plan, floors, req.retry_limit, source=band, seeded_draw=draw)
            audio, draws = r.audio, list(r.draws)
            status = chunks.SILENT_CHUNK if r.withheld else "ok"
            _log(f"{kind}: {time.time() - t2:.0f} s, draws {draws}, status {status}")
            torch.cuda.empty_cache()
        path = out_dir / f"{kind}.f32.wav"
        sf.write(str(path), audio, RATE, subtype="FLOAT")
        results.append({"kind": kind, "status": status, "path": str(path), "draws": draws})


def _failure(exc: BaseException) -> dict:
    if isinstance(exc, WorkerError):
        code = exc.code
    elif "CUDA" in type(exc).__name__ or "CUDA" in str(exc) or "out of memory" in str(exc).lower():
        code = CUDA_ERROR
    else:
        code = WORKER_ERROR
    lines = [ln.strip() for ln in str(exc).splitlines() if ln.strip()]
    first = lines[0] if lines else type(exc).__name__
    return {"format": REPLY_FORMAT, "ok": False, "code": code, "error": first[:300]}


def main() -> int:
    # Keep the real standard output for the one reply; send every other write,
    # including native ones on file descriptor 1, to standard error.
    real = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
    try:
        os.dup2(2, 1)
    except OSError:
        pass
    sys.stdout = sys.stderr
    try:
        req = Request(json.loads(sys.stdin.read()))
        reply, code = run(req), 0
    except BaseException as exc:  # noqa: BLE001 - every failure becomes a reply
        import traceback

        traceback.print_exc(file=sys.stderr)
        reply, code = _failure(exc), 1
    real.write(json.dumps(reply))
    real.write("\n")
    real.flush()
    return code


if __name__ == "__main__":
    sys.exit(main())
