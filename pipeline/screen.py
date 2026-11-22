"""Content_Screen (Requirement 6, design sections 4 and 5).

Transcribes the voice track and the whole record of a Pending_Vocal_Side,
matches the Term_List as whole words and records only side id, Original
SHA-256, category, times and source in `pipeline/review/screen.json`.

Never written or logged: a term, a transcript, a rating. Transcript text lives
in memory inside `_find` only, and no exception raised here carries it.
The module writes nothing except the Screen_File and never touches
`data/catalog/`.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, List, Optional, Protocol, Sequence, Union, runtime_checkable

from .separator import Audio
from .store import StoreError, atomic_write

SCREEN_FORMAT = "gramophantom-screen/1"
TERMS_FORMAT = "gramophantom-terms/1"

ERR_WHISPER_MODEL_MISSING = "whisper-model-missing"
ERR_SCREEN_FAILED = "screen-failed"
ERR_TERM_LIST_INVALID = "term-list-invalid"

SOURCES = ("voice", "record")

_SHA_RE = re.compile(r"^[0-9a-f]{64}$")

PathLike = Union[str, "Path"]


# ---- errors (messages never hold a term or transcript text) ----


class ScreenError(Exception):
    """Base error; `code` is the Report_File failure code."""

    code = ERR_SCREEN_FAILED


class WhisperModelMissing(ScreenError):
    """Raised by a transcriber loader when the Whisper files are not in the
    Hugging Face cache. Nothing is downloaded."""

    code = ERR_WHISPER_MODEL_MISSING


class ScreenFailed(ScreenError):
    code = ERR_SCREEN_FAILED


class TermListInvalid(ScreenError):
    code = ERR_TERM_LIST_INVALID


# ---- seams ----


@dataclass(frozen=True)
class Segment:
    """One transcript segment. Same shape as the test fake's Segment."""

    start: float
    end: float
    text: str

    def __repr__(self) -> str:  # keep transcript text out of any log line
        return f"Segment(start={self.start}, end={self.end})"


@runtime_checkable
class Transcriber(Protocol):
    def transcribe(self, audio: Audio) -> Sequence[Any]:
        """Return segments with `.start`, `.end` and `.text`."""
        ...


TranscriberLoader = Callable[[], Transcriber]
VoiceIsolator = Callable[["ScreenSide"], Audio]


# ---- data ----


@dataclass(frozen=True)
class Term:
    term: str
    category: str

    def __repr__(self) -> str:
        return f"Term(category={self.category!r})"


@dataclass(frozen=True)
class ScreenSide:
    """A Pending_Vocal_Side handed to the screen: id, current Original
    SHA-256 and the decoded whole record."""

    side: str
    original_sha256: str
    record: Audio


@dataclass(frozen=True)
class ScreenTerm:
    category: str
    start_sec: float
    end_sec: float
    source: str  # "voice" or "record"


@dataclass
class ScreenEntry:
    side: str
    original_sha256: str
    terms: List[ScreenTerm] = field(default_factory=list)


@dataclass
class ScreenOutcome:
    """Result of one Side in `run_all`: an entry, or an error code."""

    side: str
    entry: Optional[ScreenEntry] = None
    error: Optional[str] = None
    skipped: bool = False  # entry already present for this Original


# ---- Term_List reader ----


def _term_pattern(term: str) -> "re.Pattern[str]":
    body = r"\s+".join(re.escape(w) for w in term.split())
    return re.compile(r"(?<![\w'])" + body + r"(?![\w'])", re.IGNORECASE)


def read_term_list(path: PathLike) -> List[Term]:
    """Read a `gramophantom-terms/1` file.

    A missing, unreadable, non-JSON, wrongly formatted or incomplete file
    raises TermListInvalid; the caller must never treat that as a clean screen.
    Messages name the problem only, never a term.
    """
    try:
        raw = Path(path).read_bytes()
    except OSError:
        raise TermListInvalid("term list cannot be read") from None
    try:
        doc = json.loads(raw.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        raise TermListInvalid("term list is not valid JSON") from None
    if not isinstance(doc, dict) or doc.get("format") != TERMS_FORMAT:
        raise TermListInvalid("term list has an unknown format")
    items = doc.get("terms")
    if not isinstance(items, list):
        raise TermListInvalid("term list has no terms array")
    out: List[Term] = []
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            raise TermListInvalid(f"term list item {i} is not an object")
        term, cat = item.get("term"), item.get("category")
        if not isinstance(term, str) or not term.strip():
            raise TermListInvalid(f"term list item {i} has no term")
        if not isinstance(cat, str) or not cat.strip():
            raise TermListInvalid(f"term list item {i} has no category")
        out.append(Term(term=term, category=cat))
    return out


# ---- Screen_File ----


def _entry_to_dict(e: ScreenEntry) -> dict:
    return {
        "side": e.side,
        "originalSha256": e.original_sha256,
        "terms": [
            {
                "category": t.category,
                "startSec": t.start_sec,
                "endSec": t.end_sec,
                "source": t.source,
            }
            for t in e.terms
        ],
    }


def _num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _entry_from_dict(raw: Any) -> ScreenEntry:
    if not isinstance(raw, dict):
        raise ScreenFailed("screen file entry is not an object")
    side, sha, terms = raw.get("side"), raw.get("originalSha256"), raw.get("terms")
    if not isinstance(side, str) or not isinstance(sha, str) or not isinstance(terms, list):
        raise ScreenFailed("screen file entry lacks a required field")
    out: List[ScreenTerm] = []
    for t in terms:
        if (
            not isinstance(t, dict)
            or not isinstance(t.get("category"), str)
            or not _num(t.get("startSec"))
            or not _num(t.get("endSec"))
            or t.get("source") not in SOURCES
        ):
            raise ScreenFailed("screen file term lacks a required field")
        out.append(ScreenTerm(t["category"], float(t["startSec"]), float(t["endSec"]), t["source"]))
    return ScreenEntry(side=side, original_sha256=sha, terms=out)


def read_screen_file(path: PathLike) -> List[ScreenEntry]:
    """Entries of the Screen_File. A missing file is no entries. An
    unreadable, non-JSON, wrong-format or incomplete file raises ScreenFailed
    and must be left untouched."""
    p = Path(path)
    try:
        raw = p.read_bytes()
    except FileNotFoundError:
        return []
    except OSError:
        raise ScreenFailed("screen file cannot be read") from None
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise ScreenFailed("screen file is not valid JSON") from None
    if not isinstance(doc, dict) or doc.get("format") != SCREEN_FORMAT:
        raise ScreenFailed("screen file has an unknown format")
    entries = doc.get("entries")
    if not isinstance(entries, list):
        raise ScreenFailed("screen file has no entries array")
    return [_entry_from_dict(e) for e in entries]


def screen_file_bytes(entries: Sequence[ScreenEntry]) -> bytes:
    """Canonical bytes: entries sorted by side, no timestamp."""
    doc = {
        "format": SCREEN_FORMAT,
        "entries": [_entry_to_dict(e) for e in sorted(entries, key=lambda e: e.side)],
    }
    return (json.dumps(doc, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def _r1(x: float) -> float:
    return round(float(x), 1)


# ---- Content_Screen ----


class ContentScreen:
    """`ContentScreen(transcriber, terms, isolate_voice=..., screen_path=...)`.

    `transcriber` is a Transcriber, or a zero-argument loader returning one
    (the loader may raise WhisperModelMissing; it is called only when a
    transcription is actually needed, and once). `terms` is the list from
    `read_term_list`. `isolate_voice(side) -> Audio` is injected.
    """

    def __init__(
        self,
        transcriber: Union[Transcriber, TranscriberLoader],
        terms: Sequence[Term],
        *,
        isolate_voice: VoiceIsolator,
        screen_path: PathLike,
    ) -> None:
        self._source = transcriber
        self._transcriber: Optional[Transcriber] = (
            transcriber if hasattr(transcriber, "transcribe") else None  # type: ignore[assignment]
        )
        self._patterns = [(t.category, _term_pattern(t.term)) for t in terms]
        self._isolate = isolate_voice
        self._path = Path(screen_path)

    def _get_transcriber(self) -> Transcriber:
        if self._transcriber is None:
            self._transcriber = self._source()  # type: ignore[operator]
        return self._transcriber

    def _find(self, audio: Audio, source: str) -> List[ScreenTerm]:
        found: List[ScreenTerm] = []
        for seg in self._get_transcriber().transcribe(audio):
            text = seg.text
            start, end = _r1(seg.start), _r1(seg.end)
            if end < start:
                end = start
            for category, pat in self._patterns:
                if pat.search(text):
                    found.append(ScreenTerm(category, start, end, source))
        return found

    def run(self, side: ScreenSide) -> ScreenEntry:
        """Screen one Side and write the Screen_File atomically.

        Returns the entry (existing one, with no transcription, when its
        Original SHA-256 matches). Raises WhisperModelMissing, ScreenFailed;
        in every error case no entry is written and the file is untouched.
        """
        return self.run_checked(side)[0]

    def run_checked(self, side: ScreenSide) -> "tuple[ScreenEntry, bool]":
        """Like `run`; also says whether the Side was skipped."""
        if not _SHA_RE.match(side.original_sha256 or ""):
            raise ScreenFailed("original SHA-256 is not 64 lowercase hex digits")
        entries = read_screen_file(self._path)  # unreadable -> ScreenFailed, untouched
        for e in entries:
            if e.side == side.side and e.original_sha256 == side.original_sha256:
                return e, True

        error: Optional[ScreenError] = None
        failed = False
        terms: List[ScreenTerm] = []
        try:
            voice = self._isolate(side)
            terms = self._find(voice, "voice") + self._find(side.record, "record")
        except WhisperModelMissing as exc:
            error = exc
        except ScreenError as exc:
            error = exc
        except Exception:  # message and context dropped: they could hold text
            failed = True
        if error is not None:
            raise type(error)(type(error).code)
        if failed:
            raise ScreenFailed("transcription or matching failed")

        unique = sorted(set(terms), key=lambda t: (t.start_sec, t.category, t.source, t.end_sec))
        entry = ScreenEntry(side=side.side, original_sha256=side.original_sha256, terms=unique)
        kept = [e for e in entries if e.side != side.side] + [entry]
        try:
            atomic_write(self._path, screen_file_bytes(kept))
        except StoreError:
            raise ScreenFailed("screen file cannot be written") from None
        return entry, False

    def run_all(self, sides: Sequence[ScreenSide]) -> List[ScreenOutcome]:
        """Run each Side; a failure of one is recorded and the rest continue."""
        out: List[ScreenOutcome] = []
        for s in sides:
            try:
                entry, skipped = self.run_checked(s)
                out.append(ScreenOutcome(s.side, entry=entry, skipped=skipped))
            except ScreenError as exc:
                out.append(ScreenOutcome(s.side, error=exc.code))
        return out


# ---- real transcriber: Whisper large-v3, offline ----

WHISPER_REPO = "openai/whisper-large-v3"
WHISPER_RATE = 16000
WHISPER_GENERATE_KWARGS = {
    "language": "en",
    "task": "transcribe",
    "temperature": (0.0, 0.2, 0.4, 0.6, 0.8, 1.0),
    "no_speech_threshold": 0.6,
    "compression_ratio_threshold": 2.4,
    "logprob_threshold": -1.0,
}
_WHISPER_REQUIRED = ("config.json", "model.safetensors", "tokenizer.json", "preprocessor_config.json")


def hf_hub_cache_dir() -> Path:
    """The Hugging Face hub cache folder, read from the environment only."""
    import os

    for var in ("HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE"):
        if os.environ.get(var):
            return Path(os.environ[var])
    if os.environ.get("HF_HOME"):
        return Path(os.environ["HF_HOME"]) / "hub"
    if os.environ.get("XDG_CACHE_HOME"):
        return Path(os.environ["XDG_CACHE_HOME"]) / "huggingface" / "hub"
    return Path.home() / ".cache" / "huggingface" / "hub"


def find_whisper_snapshot(cache_dir: Optional[PathLike] = None) -> Path:
    """Snapshot folder of openai/whisper-large-v3 in the cache.

    Looks at the cache folder only (no network). Raises WhisperModelMissing
    when the repo folder, its ref or any required file is absent.
    """
    root = Path(cache_dir) if cache_dir is not None else hf_hub_cache_dir()
    repo = root / ("models--" + WHISPER_REPO.replace("/", "--"))
    candidates: List[Path] = []
    try:
        ref = (repo / "refs" / "main").read_text(encoding="utf-8").strip()
        if ref:
            candidates.append(repo / "snapshots" / ref)
    except OSError:
        pass
    try:
        candidates += sorted(p for p in (repo / "snapshots").iterdir() if p.is_dir())
    except OSError:
        pass
    for snap in candidates:
        if all((snap / name).is_file() for name in _WHISPER_REQUIRED):
            return snap
    raise WhisperModelMissing(ERR_WHISPER_MODEL_MISSING)


def _to_16k(audio: Audio) -> Any:
    """48 kHz mono float32 -> 16 kHz mono float32 (soxr)."""
    import numpy as np
    import soxr

    x = np.ascontiguousarray(audio.samples, dtype=np.float32)
    return soxr.resample(x, audio.rate, WHISPER_RATE, quality="HQ").astype(np.float32)


class WhisperTranscriber:
    """Transcriber over a transformers ASR pipeline (or any callable with the
    same call shape, which tests inject).

    `pipe(dict(raw=float32 16 kHz, sampling_rate=16000), **kwargs)` must
    return `{"chunks": [{"timestamp": (start, end), "text": str}, ...]}`.
    The whole clip goes in one call with no `chunk_length_s`: for a clip over
    30 s the pipeline then runs Whisper's sequential long-form `generate`
    (temperature fallback, compression-ratio, log-prob and no-speech checks).
    Transcript text is returned to the caller only; it is never logged,
    printed or put into an exception message.
    """

    def __init__(self, pipe: Callable[..., Any]) -> None:
        self._pipe = pipe

    def transcribe(self, audio: Audio) -> List[Segment]:
        if audio.n_samples == 0:
            return []
        try:
            raw = _to_16k(audio)
            result = self._pipe(
                {"raw": raw, "sampling_rate": WHISPER_RATE},
                return_timestamps=True,  # no chunk_length_s: sequential long-form
                generate_kwargs=dict(WHISPER_GENERATE_KWARGS),
            )
            duration = audio.n_samples / float(audio.rate)
            out: List[Segment] = []
            for ch in result.get("chunks") or []:
                ts = ch.get("timestamp") or (None, None)
                start = float(ts[0]) if ts[0] is not None else 0.0
                end = float(ts[1]) if ts[1] is not None else duration
                # long-form may report a full 30 s window past the clip's end
                start = min(max(start, 0.0), duration)
                end = min(max(end, 0.0), duration)
                out.append(Segment(start=start, end=max(end, start), text=str(ch.get("text", ""))))
            return out
        except ScreenError:
            raise
        except Exception:  # drop message and context: they may hold text
            raise ScreenFailed("transcription failed") from None


_whisper_cache: Optional[WhisperTranscriber] = None


def load_whisper(cache_dir: Optional[PathLike] = None) -> WhisperTranscriber:
    """Zero-argument loader for ContentScreen (loaded once per process).

    Offline only: HF_HUB_OFFLINE=1 is set before transformers is imported, the
    model is read from the local snapshot folder with local_files_only=True and
    runs in fp16 on the GPU. Raises WhisperModelMissing, downloads nothing.
    """
    global _whisper_cache
    if _whisper_cache is not None and cache_dir is None:
        return _whisper_cache
    import os

    snap = find_whisper_snapshot(cache_dir)  # raises before any heavy import
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    try:
        import torch
        from transformers import (
            AutoProcessor,
            WhisperForConditionalGeneration,
            pipeline,
        )

        if not torch.cuda.is_available():
            raise ScreenFailed("no GPU available for Whisper")
        model = WhisperForConditionalGeneration.from_pretrained(
            str(snap), torch_dtype=torch.float16, local_files_only=True
        ).to("cuda")
        model.eval()
        proc = AutoProcessor.from_pretrained(str(snap), local_files_only=True)
        pipe = pipeline(
            "automatic-speech-recognition",
            model=model,
            tokenizer=proc.tokenizer,
            feature_extractor=proc.feature_extractor,
            torch_dtype=torch.float16,
            device="cuda",
        )
    except ScreenError:
        raise
    except OSError:
        raise WhisperModelMissing(ERR_WHISPER_MODEL_MISSING) from None
    except Exception:
        raise ScreenFailed("whisper model could not be loaded") from None
    tr = WhisperTranscriber(pipe)
    if cache_dir is None:
        _whisper_cache = tr
    return tr


def release_whisper() -> None:
    """Drop the process-wide Whisper model and return its GPU memory.

    Does nothing (and imports nothing) when no Whisper model was loaded.
    """
    global _whisper_cache
    tr, _whisper_cache = _whisper_cache, None
    if tr is None:
        return
    tr._pipe = None  # the pipeline holds the model, tokenizer and feature extractor
    del tr
    import gc
    import sys

    gc.collect()
    torch = sys.modules.get("torch")
    if torch is not None and torch.cuda.is_available():
        torch.cuda.synchronize()
        torch.cuda.empty_cache()


def term_list_failures(sides: Sequence[ScreenSide]) -> List[ScreenOutcome]:
    """Outcomes for when `read_term_list` raised: every Side failed with
    `term-list-invalid`, nothing is written."""
    return [ScreenOutcome(s.side, error=ERR_TERM_LIST_INVALID) for s in sides]
