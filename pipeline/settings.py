"""Settings_File reader (Requirement 2, design section 9).

Standard library only. `load` reads one file, chosen by `--settings`, then the
environment variable, then the default path, with no fallback after a failed
read. Every problem is reported as one message per key that names the key and
never the value.
"""

from __future__ import annotations

import json
import math
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Tuple

ENV_VAR = "GRAMOPHANTOM_PIPELINE_SETTINGS"
DEFAULT_PATH = Path(r"C:\Nick\Kiroween\pipeline-settings\settings.json")
FILE_KEY = "settingsFile"
REPO_ROOT = Path(__file__).resolve().parent.parent

PATH_KEYS_FOLDER = ("weightsFolder",)
PATH_KEYS_FILE = (
    "originalsManifest",
    "termList",
    "catalogFile",
    "npmPath",
    "ffmpegPath",
    "samPython",
)


class SettingsError(Exception):
    """One or more Settings keys are bad. `keys` lists them, `messages` has one line per key."""

    def __init__(self, keys: Tuple[str, ...], messages: Optional[Tuple[str, ...]] = None):
        self.keys = tuple(keys)
        self.messages = tuple(messages) if messages is not None else tuple(
            f"settings: {k} is missing, has the wrong type or is out of range" for k in keys
        )
        super().__init__("\n".join(self.messages))


@dataclass(frozen=True)
class Settings:
    weights_folder: Path
    originals_manifest: Path
    term_list: Path
    catalog_file: Path
    npm_path: Path
    ffmpeg_path: Path
    sam_python: Path
    retry_limit: int
    queue_timeout_sec: float
    sam_timeout_sec: float
    beats_per_bar: int
    silence_floor_db: float
    activity_floor_db: float
    chunk_sec: float
    crossfade_sec: float
    correlation_limit: float
    voice_leak_db: float
    voice_kept: float
    band_leak_db: float
    instrument_leak_db: float


def resolve_path(path_arg: Optional[str] = None, environ: Optional[Mapping[str, str]] = None) -> Path:
    env = os.environ if environ is None else environ
    if path_arg:
        return Path(path_arg)
    if env.get(ENV_VAR):
        return Path(env[ENV_VAR])
    return DEFAULT_PATH


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _get(data: Mapping[str, Any], dotted: str) -> Any:
    cur: Any = data
    for part in dotted.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def load(path_or_none: Optional[str] = None, environ: Optional[Mapping[str, str]] = None) -> Settings:
    path = resolve_path(str(path_or_none) if path_or_none else None, environ)
    try:
        raw = Path(path).read_text(encoding="utf-8-sig")
    except OSError:
        raise SettingsError((FILE_KEY,), (f"settings: {FILE_KEY} cannot be read",))
    try:
        data = json.loads(raw)
    except ValueError:
        raise SettingsError((FILE_KEY,), (f"settings: {FILE_KEY} is not valid JSON",))
    if not isinstance(data, dict):
        raise SettingsError((FILE_KEY,), (f"settings: {FILE_KEY} is not a JSON object",))

    bad: List[str] = []
    out: Dict[str, Any] = {}

    def fail(key: str) -> None:
        if key not in bad:
            bad.append(key)

    for key in PATH_KEYS_FOLDER + PATH_KEYS_FILE:
        v = data.get(key)
        if not isinstance(v, str) or not v.strip():
            fail(key)
            continue
        p = Path(v)
        if not p.is_absolute():
            p = REPO_ROOT / p
        ok = p.is_dir() if key in PATH_KEYS_FOLDER else p.is_file()
        if not ok:
            fail(key)
        else:
            out[key] = p

    def num(key: str, ok_fn) -> None:
        v = _get(data, key)
        if _is_num(v) and ok_fn(v):
            out[key] = v
        else:
            fail(key)

    def integer(key: str, ok_fn) -> None:
        v = _get(data, key)
        if _is_int(v) and ok_fn(v):
            out[key] = v
        else:
            fail(key)

    integer("retryLimit", lambda v: 0 <= v <= 20)
    num("queueTimeoutSec", lambda v: v > 0)
    num("samTimeoutSec", lambda v: v > 0)
    integer("beatsPerBar", lambda v: v >= 1)
    num("silenceFloorDb", lambda v: v <= 0)
    num("activityFloorDb", lambda v: v <= 0)
    num("chunkSec", lambda v: 5 <= v <= 60)
    num("correlationLimit", lambda v: 0 < v <= 1)
    num("thresholds.voice.leakDb", lambda v: 0 <= v <= 120)
    num("thresholds.voice.keptScore", lambda v: 0 < v <= 1)
    num("thresholds.band.leakDb", lambda v: 0 <= v <= 120)
    num("thresholds.instrument.leakDb", lambda v: 0 <= v <= 120)

    cf = _get(data, "crossfadeSec")
    if _is_num(cf) and cf > 0:
        if "chunkSec" in out and not cf < out["chunkSec"] / 2:
            fail("crossfadeSec")
        else:
            out["crossfadeSec"] = cf
    else:
        fail("crossfadeSec")

    if bad:
        raise SettingsError(
            tuple(bad),
            tuple(f"settings: {k} is missing, has the wrong type or is out of range" for k in bad),
        )

    return Settings(
        weights_folder=out["weightsFolder"],
        originals_manifest=out["originalsManifest"],
        term_list=out["termList"],
        catalog_file=out["catalogFile"],
        npm_path=out["npmPath"],
        ffmpeg_path=out["ffmpegPath"],
        sam_python=out["samPython"],
        retry_limit=out["retryLimit"],
        queue_timeout_sec=float(out["queueTimeoutSec"]),
        sam_timeout_sec=float(out["samTimeoutSec"]),
        beats_per_bar=out["beatsPerBar"],
        silence_floor_db=float(out["silenceFloorDb"]),
        activity_floor_db=float(out["activityFloorDb"]),
        chunk_sec=float(out["chunkSec"]),
        crossfade_sec=float(out["crossfadeSec"]),
        correlation_limit=float(out["correlationLimit"]),
        voice_leak_db=float(out["thresholds.voice.leakDb"]),
        voice_kept=float(out["thresholds.voice.keptScore"]),
        band_leak_db=float(out["thresholds.band.leakDb"]),
        instrument_leak_db=float(out["thresholds.instrument.leakDb"]),
    )


def render_new(
    *,
    weights_folder: str,
    originals_manifest: str,
    term_list: str,
    catalog_file: str,
    npm_path: str,
    ffmpeg_path: str,
    sam_python: str,
) -> str:
    """Return the text of a new Settings_File with the Requirement 2.7 starting values."""
    doc = {
        "weightsFolder": weights_folder,
        "originalsManifest": originals_manifest,
        "termList": term_list,
        "catalogFile": catalog_file,
        "npmPath": npm_path,
        "ffmpegPath": ffmpeg_path,
        "samPython": sam_python,
        "retryLimit": 4,
        "queueTimeoutSec": 600,
        "samTimeoutSec": 5400,
        "beatsPerBar": 4,
        "silenceFloorDb": -60,
        "activityFloorDb": -50,
        "chunkSec": 20,
        "crossfadeSec": 2,
        "correlationLimit": 0.8,
        "thresholds": {
            "voice": {"leakDb": 40, "keptScore": 0.9},
            "band": {"leakDb": 30},
            "instrument": {"leakDb": 30},
        },
    }
    return json.dumps(doc, indent=2) + "\n"


def thresholds(s: Settings):
    """Map Settings to pipeline.scorer.Thresholds."""
    from pipeline.scorer import Thresholds

    return Thresholds(
        leak_db={"voice": s.voice_leak_db, "band": s.band_leak_db, "instrument": s.instrument_leak_db},
        kept={"voice": s.voice_kept},
    )


def chunk_settings(s: Settings):
    """Map Settings to pipeline.separator.ChunkSettings."""
    from pipeline.separator import ChunkSettings

    return ChunkSettings(
        chunk_sec=s.chunk_sec,
        crossfade_sec=s.crossfade_sec,
        retry_limit=s.retry_limit,
        silence_floor_db=s.silence_floor_db,
        activity_floor_db=s.activity_floor_db,
    )
