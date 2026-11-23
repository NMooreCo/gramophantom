"""Remaster from cache: `python -m pipeline.remaster [--only <side,...>] [--no-publish]`.

Runs only the stages after separation for every Side that has a Work_Folder: restore, master,
encode, score and publish. The separated stems are read from `pipeline/work/<side>/_tmp/*.npy`,
where the Night_Run left them at the shared gain, before any clipping.

What it does not do: it never runs a separator, a listener or Whisper and never imports torch, so
the GPU stays untouched. The score stage therefore re-decides with the listener scores recorded in
Side_State (a stem's signal is the same; only its gain changes) and re-runs the CPU-only
correlation check on the new files. A stem with no recorded score stays withheld, as before.

Per Side:
  restore  the clean mix is restored again from the Gained_Original (declick, denoise);
           for the Sides of the restoration study every separated stem is also rendered restored.
  master   each file gets the smallest gain that keeps its WAV and MP3 at or under -1 dBFS
           (`master.py`); the gains are recorded in `_tmp/master.json` and in the stem's settings.
  encode   WAV 24-bit mono and the 160 kbps MP3, written atomically.
  score    quality decision from the recorded scores, silent-chunk and correlation rules.
  publish  local only: there is no remote flag, the Runner is built with remote=False.

Exit codes: 0 done; 1 a Side failed or the publish was refused; 2 another run holds the lock;
3 bad argument or Settings.
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping, Optional, Sequence

import numpy as np

from . import audio_io, master as master_mod, mixes, personnel, restoration_study, versions
from . import lock as lock_mod
from . import publish as publish_mod
from . import restore as restore_mod
from . import scorer as scorer_mod
from . import settings as settings_mod
from . import store
from .night import (
    CatalogSide, DAHR, _abs_corr, _fit, _finite_or_none, _load_json, _load_npy, _save_json, _save_npy,
    read_catalog_file,
)

PIPELINE_ROOT = Path(__file__).resolve().parent
RATE = mixes.SAMPLE_RATE
USAGE = "usage: python -m pipeline.remaster [--only <side,...>] [--no-publish] [--settings <path>]"

# The three Sides of the restoration study (owner's list): each stem is rendered raw and restored.
COMPARE_SIDES = (
    "columbia-14093-d-down-home-blues",
    "columbia-15035-d-drunkards-dream",
    "columbia-405-d-silver-threads-among-the-gold",
)
SEPARATED = ("voice", "band")  # plus every instrument-*
CACHE_MISSING = "cache-missing"


class RemasterFailure(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


def _is_separated(kind: str) -> bool:
    return kind in SEPARATED or kind.startswith("instrument-")


def folder_peaks(folder: Path, peak_reader: Any = mixes.read_peak_dbfs) -> dict[str, float]:
    """Peak in dBFS of every `.wav` and `.mp3` directly in `folder` (the MP3 as decoded to float)."""
    out: dict[str, float] = {}
    for p in sorted(folder.glob("*")):
        if p.suffix in (".wav", ".mp3") and p.is_file():
            out[p.name] = round(float(peak_reader(p)), 3)
    return out


def _has(state: store.SideState, step: str, rel: str) -> bool:
    st = state.steps.get(step)
    return st is not None and rel in st.outputs


def load_cache(root: Path, state: store.SideState) -> tuple[np.ndarray, dict[str, np.ndarray], list[dict[str, Any]]]:
    """The Gained_Original, the separated stems (voice, band, instrument-*) and the instrument notes."""
    tmp = store.tmp_dir(root, state.side)
    try:
        gained = _load_npy(tmp / "gained.npy")
        n = gained.shape[0]
        parts: dict[str, np.ndarray] = {}
        if _has(state, "voice", "_tmp/voice.npy"):
            parts["voice"] = _fit(_load_npy(tmp / "voice.npy"), n)
        parts["band"] = _fit(_load_npy(tmp / "band.npy"), n)
        meta: list[dict[str, Any]] = []
        if _has(state, "instruments", "_tmp/instruments.json"):
            meta = list(_load_json(tmp / "instruments.json"))
            for m in sorted(meta, key=lambda m: m["kind"]):
                parts[f"instrument-{m['kind']}"] = _fit(_load_npy(tmp / f"instrument-{m['kind']}.npy"), n)
    except (OSError, ValueError, KeyError) as exc:
        raise RemasterFailure(CACHE_MISSING, type(exc).__name__) from None
    return gained, parts, meta


def _sha_rel(work: Path, rel: str) -> str:
    return store.sha256_file(work / rel)


def write_reference(work: Path, tmp: Path, gained: np.ndarray, tags: mixes.Tags, encoder: mixes.Mp3Encoder) -> None:
    """`work/<side>/reference.mp3`: the Gained_Original, for the A/B switch of the ear review.

    Only an MP3. It keeps the shared gain (and is lowered only if the MP3 would pass -1 dBFS), so it
    plays at the level of the stems. It is never published.
    """
    scratch = tmp / "_reference"
    shutil.rmtree(scratch, ignore_errors=True)
    try:
        m = master_mod.write_mastered(scratch, "reference", gained, tags, encoder)
        os.replace(m.mp3_path, work / "reference.mp3")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def render_restored(
    root: Path,
    side: str,
    gained: np.ndarray,
    parts: Mapping[str, np.ndarray],
    tags: mixes.Tags,
    encoder: mixes.Mp3Encoder,
) -> dict[str, Any]:
    """Render every separated stem restored (and the dust that goes with them), measure it.

    Files go to `work/<side>/versions/restored/`. Returns the study numbers by stem.
    """
    folder = versions.version_dir(root, side, versions.RESTORED)
    restored: dict[str, np.ndarray] = {}
    used: dict[str, Any] = {}
    for kind, x in parts.items():
        y, u = restore_mod.restore(x, RATE)
        restored[kind] = y
        used[kind] = u
    mastered = master_mod.master_side(folder, gained, restored, tags, encoder)
    recorded = versions.load(root, side)
    study: dict[str, Any] = {}
    for kind, m in mastered.items():
        info = {
            **m.as_json(),
            "files": {
                "wav": {"sha256": store.sha256_file(m.wav_path), "bytes": m.wav_path.stat().st_size},
                "mp3": {"sha256": store.sha256_file(m.mp3_path), "bytes": m.mp3_path.stat().st_size},
            },
        }
        if kind in used:
            info["restore"] = used[kind]
        recorded.setdefault(kind, {})[versions.RESTORED] = info
        if kind in parts:
            study[kind] = restoration_study.compare(parts[kind], restored[kind])
            study[kind]["clicksRepaired"] = used[kind]["declick"]["clicksRepaired"]
            # Which stage does the removing? The declick alone, against the raw stem.
            only, _n = restore_mod.declick_only(parts[kind], RATE)
            c = restoration_study.compare(parts[kind], only)
            study[kind]["declickOnly"] = {
                "removedRmsReStemDb": c["removed"]["rmsReStemDb"],
                "hf6ChangeDb": c["hf6"]["changeDb"],
                "quietFrameChangeDb": c["quietFrameDb"]["changeDb"],
                "musicalDb": c["removed"]["musicalDb"],
            }
            study[kind]["denoiseProfileFrames"] = (
                used[kind]["denoise"].get("profileFramesUsed") if isinstance(used[kind]["denoise"], dict) else None
            )
    versions.save(root, side, recorded)
    return study


def remaster_side(
    root: Path,
    state: store.SideState,
    cat: CatalogSide,
    settings: settings_mod.Settings,
    encoder: mixes.Mp3Encoder,
    *,
    study: bool,
    out: Any = print,
) -> dict[str, Any]:
    """Restore, master, encode and score one Side from its cache, and save its Side_State."""
    side = state.side
    work, tmp = store.work_dir(root, side), store.tmp_dir(root, side)
    peaks_before = folder_peaks(work)
    gained, parts, meta = load_cache(root, state)
    tags = mixes.Tags(
        artist=cat.performers, title=cat.title, date=cat.recorded or cat.issue_year,
        credit=f"{cat.credit} Transfer: {DAHR}, {state.source_url}".strip(),
    )

    # restore: the clean mix again from the Gained_Original
    clean, used = restore_mod.restore(gained, RATE)
    _save_npy(tmp / "clean.npy", clean)
    _save_json(tmp / "clean.json", {"restore": used})
    all_parts = dict(parts)
    all_parts["clean"] = _fit(clean, gained.shape[0])

    # master + encode
    mastered = master_mod.master_side(work, gained, all_parts, tags, encoder)
    _save_json(tmp / "master.json", {k: m.as_json() for k, m in mastered.items()})
    write_reference(work, tmp, gained, tags, encoder)

    study_numbers: dict[str, Any] = {}
    if study:
        study_numbers = render_restored(root, side, gained, parts, tags, encoder)

    # score
    thresholds = settings_mod.thresholds(settings)
    sam = {m["kind"]: m for m in meta}
    audio = {k: mixes.read_back(m.wav_path) for k, m in mastered.items()}
    prev_stems = dict(state.stems)
    stems: dict[str, store.StemState] = {}
    for kind, m in sorted(mastered.items()):
        prev = prev_stems.get(kind)
        if kind in scorer_mod.UNSCORED_KINDS or (kind == "band" and not cat.vocal):
            scores = None
        else:
            q = prev.quality if prev is not None else {}
            scores = scorer_mod.Scores(leak_db=q.get("leakDb"), kept=q.get("keptScore"))
        decision = scorer_mod.decide_quality(kind, scores, thresholds, vocal=cat.vocal)
        info = sam.get(kind[len("instrument-"):]) if kind.startswith("instrument-") else None
        if info is not None and info.get("status") == "silent-chunk":
            decision = dataclasses.replace(decision, scored=True, publish=False, reasons=("silent-chunk",) + decision.reasons)
        applied = scorer_mod.apply_decision({"kind": kind}, decision)
        quality = dict(applied["quality"])
        if prev is not None and isinstance(prev.quality.get("listeners"), dict) and quality.get("scored"):
            quality["listeners"] = prev.quality["listeners"]
        settings_doc = dict(prev.settings) if prev is not None else {"sharedGainDb": state.shared_gain_db}
        settings_doc.update(
            masterGainDb=m.gain_db, peakBeforeDbfs=m.peak_before_dbfs, wavPeakDbfs=m.wav_peak_dbfs,
            mp3PeakDbfs=m.mp3_peak_dbfs, ceilingDbfs=master_mod.CEILING_DBFS, audioVersion=versions.RAW,
        )
        if kind == "clean":
            settings_doc["restore"] = used
        stems[kind] = store.StemState(
            kind=kind, status=applied["status"], reasons=list(applied["reasons"]), quality=quality,
            model=prev.model if prev is not None else None, version=prev.version if prev is not None else None,
            settings=settings_doc,
            files={
                "wav": store.StemFile(store.sha256_file(m.wav_path), m.wav_path.stat().st_size),
                "mp3": store.StemFile(store.sha256_file(m.mp3_path), m.mp3_path.stat().st_size),
            },
        )
    limit = settings.correlation_limit
    for kind in sorted(k for k in stems if k.startswith("instrument-")):
        others = [k for k in ("voice", "band") if k in audio]
        others += sorted(k for k in stems if k.startswith("instrument-") and k != kind)
        for other in others:
            if _abs_corr(audio[kind], audio[other]) > limit:
                reason = f"correlated-with-{other}"
                if reason not in stems[kind].reasons:
                    stems[kind].reasons.append(reason)
                stems[kind].status = "withheld"
                break
    for kind, prev in prev_stems.items():  # stems with no files (a failed instrument step) stay as they were
        if kind not in stems and not prev.files:
            stems[kind] = prev

    # the Review_Folder holds copies of the withheld stems: refresh them, drop stale ones
    for kind, st in stems.items():
        if st.status == "withheld" and st.files:
            store.copy_to_review(
                root, side, kind, work / f"{kind}.wav", work / f"{kind}.mp3", st.reasons,
                st.quality.get("leakDb"), st.quality.get("keptScore"),
            )
        else:
            for ext in ("wav", "mp3", "review.json"):
                (store.review_dir(root, side) / f"{kind}.{ext}").unlink(missing_ok=True)

    # Side_State: new hashes, everything unconfirmed so the publish sends it again
    for step in ("band", "mixes"):
        outs = state.steps.get(step)
        if outs is not None:
            for rel in ("_tmp/clean.npy", "_tmp/clean.json"):
                if rel in outs.outputs or step == "mixes":
                    outs.outputs[rel] = _sha_rel(work, rel)
    export = {"_tmp/master.json": _sha_rel(work, "_tmp/master.json")}
    for kind in mastered:
        for ext in ("wav", "mp3"):
            export[f"{kind}.{ext}"] = _sha_rel(work, f"{kind}.{ext}")
    state.steps["export"] = store.StepState(done=True, outputs=export)
    state.steps["score"] = store.StepState(done=True, outputs={})
    state.stems = stems
    state.finished = True
    state.confirmed = False
    store.save_side_state(root, state)

    return {
        "side": side,
        "peaksBefore": peaks_before,
        "peaksAfter": folder_peaks(work),
        "gainsDb": {k: round(m.gain_db, 3) for k, m in mastered.items()},
        "status": {k: s.status for k, s in stems.items()},
        "restorationStudy": study_numbers,
    }


def run(
    settings: settings_mod.Settings,
    *,
    only: Optional[Sequence[str]] = None,
    publish: bool = True,
    root: Path = PIPELINE_ROOT,
    now: Optional[datetime] = None,
    out: Any = print,
    encoder: Optional[mixes.Mp3Encoder] = None,
    runner: Any = None,
) -> int:
    catalog = read_catalog_file(settings.catalog_file)
    enc = encoder or audio_io.make_mp3_encoder(str(settings.ffmpeg_path))
    sides = [p.name for p in sorted((root / "work").iterdir()) if (p / "state.json").is_file()]
    if only:
        sides = [s for s in sides if s in set(only)]
    started = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    report: dict[str, Any] = {"format": "gramophantom-remaster/1", "startedAt": started.strftime("%Y-%m-%dT%H:%M:%SZ"), "sides": [], "failed": []}
    failed = 0
    for i, side in enumerate(sides, 1):
        try:
            state = store.load_side_state(root, side)
            cat = catalog.get(side)
            if state is None or cat is None or not state.finished:
                raise RemasterFailure("side-not-ready", "no state, no catalog entry or not finished")
            result = remaster_side(root, state, cat, settings, enc, study=side in COMPARE_SIDES, out=out)
            report["sides"].append(result)
            worst_after = max(result["peaksAfter"].values(), default=float("-inf"))
            out(f"[{i}/{len(sides)}] {side}: worst peak {max(result['peaksBefore'].values(), default=float('-inf')):.2f} -> {worst_after:.2f} dBFS")
        except (RemasterFailure, master_mod.MasterError, mixes.FileWriteFailed, store.StoreError, audio_io.AudioIOError) as exc:
            failed += 1
            code = getattr(exc, "code", type(exc).__name__)
            report["failed"].append({"side": side, "error": code})
            out(f"[{i}/{len(sides)}] {side}: FAILED {code}")
    folder = store.runs_dir(root, started.date())
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"remaster-{started.strftime('%H%M%S')}.json"
    store.atomic_write(path, (json.dumps(report, indent=2) + "\n").encode("utf-8"))
    out(f"report {path.relative_to(root.parent).as_posix()}")
    code = 1 if failed else 0
    if publish and report["sides"]:
        pub = publish_mod.publish_local(settings, require_review=False, root=root, runner=runner, now=started, out=out)
        code = code or pub
    return code


def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(prog="python -m pipeline.remaster", add_help=False, allow_abbrev=False)
    p.add_argument("--only", default=None)
    p.add_argument("--no-publish", action="store_true")
    p.add_argument("--settings", default=None)
    try:
        args = p.parse_args(list(sys.argv[1:] if argv is None else argv))
    except SystemExit:
        print(USAGE, file=sys.stderr)
        return 3
    try:
        settings = settings_mod.load(args.settings)
    except settings_mod.SettingsError as exc:
        for line in exc.messages:
            print(line, file=sys.stderr)
        return 3
    lock_path = PIPELINE_ROOT / "run.lock"
    taken = lock_mod.acquire(lock_path, lock_mod.default_pid_running)
    if isinstance(taken, lock_mod.Blocked):
        print(f"pipeline: another run holds the lock (pid {taken.pid})", file=sys.stderr)
        return 2
    try:
        only = [s for s in args.only.split(",") if s] if args.only else None
        return run(settings, only=only, publish=not args.no_publish)
    finally:
        lock_mod.release(lock_path, os.getpid())


if __name__ == "__main__":
    sys.exit(main())
