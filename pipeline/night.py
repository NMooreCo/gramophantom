"""Night_Run entry point: `python -m pipeline.night [--remote] [--settings <path>]`.

`main(argv)` parses the command line and calls `run(...)`. `run` takes every
collaborator as an injectable keyword argument, so tests use fakes and start no
npm process, no model and no network.

Exit codes: 0 success; 1 queue, publish or internal failure; 2 a live lock
blocks the run (no report); 3 bad argument, Settings, GPU, catalog path or
lock-file I/O.

The pipeline decides nothing about rights. It reads the Catalog_File only for
each side's title, performers, personnel, `vocal` flag, dates and credit.
Importing this module loads no heavy package: torch is imported only inside
`default_gpu_available`.
"""

from __future__ import annotations

import argparse
import dataclasses
import inspect
import io
import json
import os
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, NamedTuple, Optional, Sequence

import numpy as np

from . import audio_io
from . import decisions as decisions_mod
from . import lock as lock_mod
from . import manifest_out
from . import mixes
from . import models as models_mod
from . import originals as originals_mod
from . import personnel
from . import queue_io
from . import report as report_mod
from . import scorer as scorer_mod
from . import screen as screen_mod
from . import settings as settings_mod
from . import store
from . import tempo as tempo_mod
from .catalog_runner import PublishResult, Runner
from .sam_client import SamWorkerError
from .separator import SAMPLE_RATE, Audio

PIPELINE_ROOT = Path(__file__).resolve().parent
MODELS_JSON = PIPELINE_ROOT / "models.json"
CATALOG_FORMAT = "gramophantom-catalog/1"

USAGE = "usage: python -m pipeline.night [--remote] [--settings <path>]"

VOICE_MODEL = ("gramophantom-voice-ensemble", "1")
CLEAN_MODEL = ("gramophantom-clean", "1")
DUST_MODEL = ("gramophantom-dust-residual", "1")
SAM_MODEL_NAME = "sam-audio-large"
SAM_ROLE_NAME = "SAM Audio large"
BAND_MODEL_PREFIX = "gramophantom-band-"
DAHR = "UCSB Library, Discography of American Historical Recordings"

TMP = "_tmp"
STEPS = store.STEP_NAMES


# --------------------------------------------------------------------------
# Public seams and data types
# --------------------------------------------------------------------------


class TempoAnalysis(NamedTuple):
    """What an injected `analyse_tempo` returns (a plain tuple also works).

    `beats` are seconds (unsanitised); `key` is `<tonic> <mode> <+|-><n>c` or
    None; `strength[i]` is the low-band onset strength at beat i (used for the
    downbeat phase); `rms[i]` is the band RMS at beat i (defaults to strength).
    """

    beats: Sequence[float] = ()
    key: Optional[str] = None
    strength: Sequence[float] = ()
    rms: Optional[Sequence[float]] = None


def default_analyse_tempo(
    band: Audio, rate: int, beats_per_bar: int, duration_sec: float
) -> TempoAnalysis:
    """Placeholder until the librosa analysis of task 5: no beats, no key."""
    return TempoAnalysis()


def default_restore(gained: Audio) -> "tuple[Audio, dict[str, Any]]":
    """Placeholder for declick + denoise: returns the audio unchanged and says so."""
    return gained, {"algorithm": "passthrough", "declick": False, "denoise": False}


def default_gpu_available() -> bool:
    """`torch.cuda.is_available()`. torch is imported here and nowhere else."""
    try:
        import torch  # noqa: PLC0415 - lazy by design
    except Exception:  # noqa: BLE001
        return False
    return bool(torch.cuda.is_available())


def default_clock() -> datetime:
    return datetime.now(timezone.utc)


def _no_transcriber() -> Any:
    raise screen_mod.WhisperModelMissing(screen_mod.ERR_WHISPER_MODEL_MISSING)


@dataclass(frozen=True)
class CatalogSide:
    """The few Catalog_File fields the pipeline reads for one side."""

    id: str
    title: str = ""
    performers: str = ""
    personnel: tuple[str, ...] = ()
    vocal: bool = False
    recorded: str = ""
    issue_year: str = ""
    credit: str = ""


class CatalogFileInvalid(Exception):
    pass


def read_catalog_file(path: "str | os.PathLike[str]") -> dict[str, CatalogSide]:
    """Read `discs[].sides[]` of the Catalog_File. Read-only. Raises CatalogFileInvalid."""
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        raise CatalogFileInvalid("unreadable") from None
    if not isinstance(doc, dict) or doc.get("format") != CATALOG_FORMAT or not isinstance(doc.get("discs"), list):
        raise CatalogFileInvalid("format")
    out: dict[str, CatalogSide] = {}
    for disc in doc["discs"]:
        if not isinstance(disc, dict):
            continue
        year = disc.get("issueYear")
        year_text = str(year.get("value")) if isinstance(year, dict) and year.get("value") is not None else ""
        for s in disc.get("sides") or []:
            if not isinstance(s, dict) or not isinstance(s.get("id"), str):
                continue
            people = s.get("personnel")
            out[s["id"]] = CatalogSide(
                id=s["id"],
                title=str(s.get("title") or ""),
                performers=str(s.get("performers") or ""),
                personnel=tuple(p for p in people if isinstance(p, str)) if isinstance(people, list) else (),
                vocal=s.get("vocal") is True,
                recorded=str(s.get("recorded") or ""),
                issue_year=year_text,
                credit=str(s.get("credit") or ""),
            )
    return out


class SideFailure(Exception):
    """A per-Side failure; `code` goes to the Report_File `failed` list."""

    def __init__(self, code: str, detail: Optional[str] = None) -> None:
        super().__init__(code)
        self.code = code
        self.detail = detail


# --------------------------------------------------------------------------
# Command line
# --------------------------------------------------------------------------


class _ArgError(Exception):
    pass


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> "Any":  # argparse would exit 2, which means "live lock"
        raise _ArgError(message)

    def exit(self, status: int = 0, message: Optional[str] = None) -> "Any":
        raise _ArgError(message or "")


def parse_args(argv: Sequence[str]) -> argparse.Namespace:
    p = _Parser(prog="python -m pipeline.night", add_help=False, allow_abbrev=False)
    p.add_argument("--remote", action="store_true")
    p.add_argument("--settings", default=None)
    return p.parse_args(list(argv))


def main(argv: Optional[Sequence[str]] = None) -> int:
    """Parse arguments (any bad one: exit 3 before the lock) and run one Night_Run."""
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
    except _ArgError:
        print(USAGE, file=sys.stderr)
        return 3
    return run(remote=bool(args.remote), settings_path=args.settings)


# --------------------------------------------------------------------------
# run()
# --------------------------------------------------------------------------


def run(
    *,
    remote: bool = False,
    settings_path: Optional[str] = None,
    pipeline_root: "str | os.PathLike[str] | None" = None,
    settings: Optional[settings_mod.Settings] = None,
    load_settings: Callable[[Optional[str]], settings_mod.Settings] = settings_mod.load,
    acquire_lock: Callable[..., Any] = lock_mod.acquire,
    release_lock: Callable[[Any, int], None] = lock_mod.release,
    pid_running: Callable[[int], bool] = lock_mod.default_pid_running,
    gpu_available: Callable[[], bool] = default_gpu_available,
    runner: Any = None,
    runner_factory: Optional[Callable[[settings_mod.Settings, bool], Any]] = None,
    read_catalog: Callable[[Any], Mapping[str, CatalogSide]] = read_catalog_file,
    originals: Any = None,
    separator: Any = None,
    scorer: Any = None,
    transcriber: Any = None,
    isolate_voice: Optional[Callable[[screen_mod.ScreenSide], Audio]] = None,
    read_terms: Callable[[Any], Any] = screen_mod.read_term_list,
    decode: Callable[[Any, Any], np.ndarray] = audio_io.decode_to_mono48k,
    make_encoder: Callable[[Any], mixes.Mp3Encoder] = audio_io.make_mp3_encoder,
    analyse_tempo: Callable[..., Any] = default_analyse_tempo,
    restore: Callable[[Audio], Any] = default_restore,
    models: Optional[models_mod.ModelsFile] = None,
    clock: Callable[[], datetime] = default_clock,
) -> int:
    """One Night_Run with injectable collaborators. Returns the exit code.

    `pipeline_root` is the `pipeline/` folder (a tmp folder in tests); the
    repo root, which manifest paths are relative to, is its parent.
    `runner` is an object with `queue() -> bool` and `publish(path) ->
    PublishResult`; without it `runner_factory(settings, remote)` or the real
    `Runner` is used. `originals` is an `OriginalsManifest`-like object
    (`find(side) -> Original`). `separator` is the Separator Protocol; `None`
    fails every Side with `separation-failed`. `scorer.score(kind, [gained=],
    stem=)` returns an object with `leak_db` and `kept` (or None); `None`
    leaves every scored Stem `score-unavailable`. `transcriber` is a
    Transcriber or a loader (default: fails with `whisper-model-missing`).
    """
    root = Path(pipeline_root) if pipeline_root is not None else PIPELINE_ROOT
    started = clock()
    rep = report_mod.Report(started_at=report_mod.utc_iso(started), ended_at=report_mod.utc_iso(started), remote=bool(remote))
    lock_path = root / "run.lock"

    try:
        taken = acquire_lock(lock_path, pid_running)
    except lock_mod.LockIOError:
        print("pipeline: the lock file cannot be read or written", file=sys.stderr)
        return 3
    if isinstance(taken, lock_mod.Blocked):
        print(f"pipeline: another run holds the lock (pid {taken.pid})", file=sys.stderr)
        return 2

    rep.stale_lock_replaced = bool(taken.replaced)
    rep.replaced_stale_pid = taken.replaced_pid
    night = _Night(
        root=root, rep=rep, started=started, remote=bool(remote), settings=settings,
        settings_path=settings_path, load_settings=load_settings, gpu_available=gpu_available,
        runner=runner, runner_factory=runner_factory, read_catalog=read_catalog, originals=originals,
        separator=separator, scorer=scorer, transcriber=transcriber, isolate_voice=isolate_voice,
        read_terms=read_terms, decode=decode, make_encoder=make_encoder, analyse_tempo=analyse_tempo,
        restore=restore, models=models,
    )
    code = 1
    try:
        try:
            code = night.execute()
        except Exception as exc:  # noqa: BLE001 - the report and the release must still run
            rep.stopped = {"error": "internal-error", "detail": type(exc).__name__}
            code = 1
        rep.exit_code = code
        end = clock()
        rep.ended_at = report_mod.utc_iso(max(end, started))
        try:
            report_mod.write_at(rep, night.runs_folder(), night.sequence())
        except Exception as exc:  # noqa: BLE001
            print(f"report not written: {report_mod.clean_detail(type(exc).__name__)}", file=sys.stderr)
            if code == 0:
                code = 1
    finally:
        try:
            release_lock(lock_path, os.getpid())
        except lock_mod.LockIOError:
            print("pipeline: the lock file cannot be deleted", file=sys.stderr)
            code = 3
    return code


# --------------------------------------------------------------------------
# The run itself
# --------------------------------------------------------------------------


@dataclass
class _Ctx:
    """Working data of one Side."""

    state: store.SideState
    cat: CatalogSide
    original: originals_mod.Original
    work: Path
    tmp: Path
    tags: mixes.Tags
    instruments_failed: bool = False
    review_failed: bool = False


def _fit(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    if x.shape[0] == n:
        return x
    if x.shape[0] > n:
        return x[:n].copy()
    return np.pad(x, (0, n - x.shape[0]))


def _save_npy(path: Path, arr: np.ndarray) -> None:
    buf = io.BytesIO()
    np.save(buf, np.asarray(arr, dtype=np.float32), allow_pickle=False)
    store.atomic_write(path, buf.getvalue())


def _load_npy(path: Path) -> np.ndarray:
    return np.load(path, allow_pickle=False)


def _save_json(path: Path, doc: Any) -> None:
    store.atomic_write(path, (json.dumps(doc, indent=2) + "\n").encode("utf-8"))


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _abs_corr(a: np.ndarray, b: np.ndarray) -> float:
    n = min(a.shape[0], b.shape[0])
    x = a[:n].astype(np.float64)
    y = b[:n].astype(np.float64)
    x -= x.mean() if n else 0.0
    y -= y.mean() if n else 0.0
    denom = float(np.sqrt(np.sum(x * x) * np.sum(y * y)))
    if n == 0 or denom <= 0.0:
        return 0.0
    return abs(float(np.sum(x * y)) / denom)


def _as_analysis(raw: Any) -> TempoAnalysis:
    if isinstance(raw, TempoAnalysis):
        return raw
    items = tuple(raw)
    return TempoAnalysis(*items[:4])


class _Night:
    def __init__(self, **kw: Any) -> None:
        self.__dict__.update(kw)
        self.root: Path
        self.rep: report_mod.Report
        self.repo_root: Path = self.root.parent
        self._sequence: Optional[int] = None
        self._encoder: Optional[mixes.Mp3Encoder] = None
        self._models_file: Optional[models_mod.ModelsFile] = self.models
        self.catalog: Mapping[str, CatalogSide] = {}
        self.runs_date = self.started.astimezone(timezone.utc).date()

    # ---- report helpers ----

    def runs_folder(self) -> Path:
        return store.runs_dir(self.root, self.runs_date)

    def sequence(self) -> int:
        if self._sequence is None:
            self._sequence = report_mod.next_sequence(self.runs_folder())
        return self._sequence

    def fail(self, side: str, code: str, detail: Optional[str] = None) -> None:
        entry: dict[str, Any] = {"side": side, "error": code}
        if detail:
            entry["detail"] = detail
        if entry not in self.rep.failed:
            self.rep.failed.append(entry)

    def stop(self, error: str, detail: str, code: int) -> int:
        self.rep.stopped = {"error": error, "detail": detail}
        return code

    # ---- the steps ----

    def execute(self) -> int:
        rep = self.rep
        # 2. Settings
        try:
            self.settings = self.settings or self.load_settings(self.settings_path)
        except settings_mod.SettingsError as exc:
            for line in exc.messages:
                print(line, file=sys.stderr)
            return self.stop("settings-invalid", "keys: " + ", ".join(exc.keys), 3)
        s = self.settings

        # 3. GPU check
        try:
            gpu = bool(self.gpu_available())
        except Exception:  # noqa: BLE001
            gpu = False
        if not gpu:
            print("pipeline: GPU check failed: torch.cuda.is_available() is false", file=sys.stderr)
            return self.stop("gpu-unavailable", "torch.cuda.is_available() is false", 3)

        # 4. temp cleanup
        store.cleanup_temp(store.cleanup_roots(self.root))

        # inputs read from Settings paths
        try:
            self.catalog = self.read_catalog(s.catalog_file)
        except CatalogFileInvalid as exc:
            return self.stop("catalog-file-invalid", str(exc), 3)
        if self.originals is None:
            try:
                self.originals = originals_mod.OriginalsManifest.load(s.originals_manifest)
            except originals_mod.OriginalsError as exc:
                return self.stop("settings-invalid", exc.code, 3)

        # 5. queue
        if self.runner is None:
            factory = self.runner_factory or self._real_runner
            self.runner = factory(s, self.remote)
        try:
            queued = bool(self.runner.queue())
        except Exception:  # noqa: BLE001
            queued = False
        if not queued:
            return self.stop("queue-failed", "catalog:queue failed", 1)
        try:
            queue = queue_io.read(self.root / "queue.json")
        except queue_io.QueueError as exc:
            return self.stop(exc.code, exc.code, 1)

        # 6. content screen
        self._screen_phase(queue.transcripts)

        # 7. separation
        awaiting = self._awaiting_sides()
        queued_ids = [e.side for e in queue.separate]
        todo = queued_ids + [x for x in awaiting if x not in queued_ids]
        for side in todo:
            self._separate_side(side)

        # 8-10. decisions, manifest, publish
        return self._finish()

    @staticmethod
    def _real_runner(s: settings_mod.Settings, remote: bool) -> Runner:
        return Runner(str(s.npm_path), remote=remote, queue_timeout=s.queue_timeout_sec)

    # ---- content screen ----

    def _screen_phase(self, pending: Sequence[queue_io.QueueEntry]) -> None:
        if not pending:
            return
        s = self.settings
        screen_path = self.root / "review" / "screen.json"
        try:
            entries = {e.side: e for e in screen_mod.read_screen_file(screen_path)}
            screen_ok = True
        except screen_mod.ScreenError:
            entries, screen_ok = {}, False
        try:
            terms = self.read_terms(s.term_list)
            terms_ok = True
        except screen_mod.TermListInvalid:
            terms, terms_ok = [], False

        isolate = self.isolate_voice or self._default_isolate
        cs = screen_mod.ContentScreen(
            self.transcriber if self.transcriber is not None else _no_transcriber,
            terms,
            isolate_voice=isolate,
            screen_path=screen_path,
        )
        for entry in pending:
            side = entry.side
            try:
                original = self.originals.find(side)
                sha = originals_mod.verify(original)
                if not screen_ok:
                    self.fail(side, screen_mod.ERR_SCREEN_FAILED)
                    continue
                existing = entries.get(side)
                if existing is not None and existing.original_sha256 == sha:
                    continue
                if not terms_ok:
                    self.fail(side, screen_mod.ERR_TERM_LIST_INVALID)
                    continue
                raw = self._decode(original)
                gained = mixes.apply_gain(raw, mixes.shared_gain(raw))
                cs.run_checked(screen_mod.ScreenSide(side, sha, Audio(gained)))
                self.rep.processed.append({"side": side, "work": "screen"})
            except originals_mod.OriginalsError as exc:
                self.fail(side, exc.code)
            except SideFailure as exc:
                self.fail(side, exc.code, exc.detail)
            except screen_mod.ScreenError as exc:
                self.fail(side, exc.code)
            except Exception as exc:  # noqa: BLE001
                self.fail(side, "internal-error", type(exc).__name__)

    def _default_isolate(self, side: screen_mod.ScreenSide) -> Audio:
        if self.separator is None:
            raise screen_mod.ScreenFailed("no separator")
        voice = self.separator.voice(side.record, vocal=True)
        if voice is None:
            raise screen_mod.ScreenFailed("no voice")
        return voice

    def _decode(self, original: originals_mod.Original) -> np.ndarray:
        try:
            raw = self.decode(str(self.settings.ffmpeg_path), original.path)
        except audio_io.AudioIOError as exc:
            raise SideFailure(exc.code) from None
        except Exception:  # noqa: BLE001
            raise SideFailure(audio_io.DECODE_FAILED) from None
        return np.asarray(raw, dtype=np.float32)

    # ---- Side_State discovery ----

    def _load_state(self, side: str) -> Optional[store.SideState]:
        try:
            return store.load_side_state(self.root, side)
        except store.SideStateInvalid:
            store.discard_work(side, self.root)
            return None

    def _work_sides(self) -> list[str]:
        work = self.root / "work"
        if not work.is_dir():
            return []
        return sorted(p.name for p in work.iterdir() if p.is_dir() and (p / "state.json").is_file())

    def _awaiting_sides(self) -> list[str]:
        out = []
        for side in self._work_sides():
            st = self._load_state(side)
            if st is not None and not st.confirmed:
                out.append(side)
        return out

    def _all_states(self) -> list[store.SideState]:
        states = []
        for side in self._work_sides():
            st = self._load_state(side)
            if st is not None:
                states.append(st)
        return states

    # ---- separation of one Side ----

    def _separate_side(self, side: str) -> None:
        cat = self.catalog.get(side)
        if cat is None:
            self.fail(side, "side-not-in-catalog")
            return
        try:
            self._models()
            original = self.originals.find(side)
            state = self._load_state(side)
            listed = original.sha256.strip().lower()
            if state is not None and state.confirmed and state.finished and state.original_sha256 == listed:
                return  # confirmed published and the Original has not changed
            sha = originals_mod.verify(original)
            if state is not None and state.original_sha256 != sha:
                store.discard_work(side, self.root)
                state = None
            fresh = state is None
            if state is None:
                state = store.SideState(side=side, original_sha256=sha, source_url=original.source_url)
            ctx = _Ctx(
                state=state, cat=cat, original=original,
                work=store.work_dir(self.root, side), tmp=store.tmp_dir(self.root, side),
                tags=self._tags(cat, original),
            )
            did_work = self._run_steps(ctx, fresh)
            if did_work:
                self.rep.processed.append({"side": side, "work": "separate"})
            self._report_side(state)
        except originals_mod.OriginalsError as exc:
            self.fail(side, exc.code)
        except models_mod.ModelError as exc:
            self.fail(side, exc.code)
        except SideFailure as exc:
            self.fail(side, exc.code, exc.detail)
        except (store.StoreError, mixes.FileWriteFailed):
            self.fail(side, store.FILE_WRITE_FAILED)
        except audio_io.AudioIOError as exc:
            self.fail(side, exc.code)
        except Exception as exc:  # noqa: BLE001 - one Side never stops the run
            self.fail(side, "internal-error", type(exc).__name__)

    def _report_side(self, state: store.SideState) -> None:
        for kind, stem in sorted(state.stems.items()):
            if stem.status == "withheld":
                for reason in stem.reasons:
                    self.rep.withheld.append({"side": state.side, "stem": kind, "reason": reason})
        for note in state.notes:
            self.rep.notes.append({"side": state.side, "note": note})

    def _tags(self, cat: CatalogSide, original: originals_mod.Original) -> mixes.Tags:
        credit = f"{cat.credit} Transfer: {DAHR}, {original.source_url}".strip()
        return mixes.Tags(
            artist=cat.performers, title=cat.title, date=cat.recorded or cat.issue_year, credit=credit
        )

    def _models(self) -> models_mod.ModelsFile:
        if self._models_file is None:
            self._models_file = models_mod.load(MODELS_JSON)
        return self._models_file

    def _model_refs(self, kind: str) -> list[dict[str, str]]:
        refs = []
        for m in self._models().models:
            if kind == "instrument":
                wanted = m.name.startswith(SAM_ROLE_NAME)
            else:
                wanted = m.role.startswith("voice ensemble")
            if wanted and m.files:
                refs.append({"name": m.name, "sha256": m.files[0].sha256})
        return refs

    def _sam_version(self) -> Optional[str]:
        for m in self._models().models:
            if m.name.startswith(SAM_ROLE_NAME) and m.files:
                return m.files[0].sha256[:12]
        return None

    def _run_steps(self, ctx: _Ctx, fresh: bool) -> bool:
        state = ctx.state
        if fresh:
            start = 0
        else:
            first = store.first_invalid_step(state, self.root)
            if first is None:
                return False
            start = STEPS.index(first)
        for name in STEPS[start:]:
            state.steps.pop(name, None)
        if start <= STEPS.index("score"):
            state.stems = {}
        state.tempo_map = state.musical_key = state.loop_points = None
        state.notes = []
        state.finished = False
        state.confirmed = False
        store.save_side_state(self.root, state)
        for name in STEPS[start:]:
            getattr(self, f"_step_{name}")(ctx)
            store.save_side_state(self.root, state)
        state.finished = True
        store.save_side_state(self.root, state)
        return True

    def _done(self, ctx: _Ctx, name: str, paths: Sequence[Path]) -> None:
        outputs = {p.relative_to(ctx.work).as_posix(): store.sha256_file(p) for p in paths}
        ctx.state.steps[name] = store.StepState(done=True, outputs=outputs)

    def _has_output(self, ctx: _Ctx, step: str, rel: str) -> bool:
        st = ctx.state.steps.get(step)
        return st is not None and rel in st.outputs

    def _gained(self, ctx: _Ctx) -> np.ndarray:
        return _load_npy(ctx.tmp / "gained.npy")

    def _sep(self, call: Callable[[], Any]) -> Any:
        if self.separator is None:
            raise SideFailure("separation-failed", "no-separator")
        try:
            return call()
        except (SideFailure, SamWorkerError):
            raise
        except models_mod.ModelError as exc:
            raise SideFailure(exc.code) from None
        except Exception as exc:  # noqa: BLE001
            raise SideFailure("separation-failed", type(exc).__name__) from None

    # decode + shared gain
    def _step_decode(self, ctx: _Ctx) -> None:
        raw = self._decode(ctx.original)
        gain = mixes.shared_gain(raw)
        gained = mixes.apply_gain(raw, gain)
        ctx.state.shared_gain_db = gain
        ctx.state.duration_sec = raw.shape[0] / SAMPLE_RATE
        _save_npy(ctx.tmp / "gained.npy", gained)
        self._done(ctx, "decode", [ctx.tmp / "gained.npy"])

    def _step_voice(self, ctx: _Ctx) -> None:
        paths: list[Path] = []
        if ctx.cat.vocal:
            gained = Audio(self._gained(ctx))
            voice = self._sep(lambda: self.separator.voice(gained, vocal=True))
            if voice is not None:
                p = ctx.tmp / "voice.npy"
                _save_npy(p, voice.samples)
                paths.append(p)
        self._done(ctx, "voice", paths)

    def _step_band(self, ctx: _Ctx) -> None:
        gained = Audio(self._gained(ctx))
        vp = ctx.tmp / "voice.npy"
        voice = Audio(_load_npy(vp)) if self._has_output(ctx, "voice", "_tmp/voice.npy") else None
        choice = self._sep(lambda: self.separator.band(gained, voice))
        _save_npy(ctx.tmp / "band.npy", choice.audio.samples)
        _save_json(
            ctx.tmp / "band.json",
            {"name": choice.name, "leak": dict(choice.leak_scores), "kept": dict(choice.kept_scores)},
        )
        self._done(ctx, "band", [ctx.tmp / "band.npy", ctx.tmp / "band.json"])

    def _step_instruments(self, ctx: _Ctx) -> None:
        requests = personnel.instrument_requests(ctx.cat.personnel)
        if not requests:
            self._done(ctx, "instruments", [])
            return
        if self._sam_version() is None:
            self.fail(ctx.state.side, "model-missing")
            ctx.instruments_failed = True
            return
        band = Audio(_load_npy(ctx.tmp / "band.npy"))
        try:
            results = self._sep(
                lambda: self.separator.instruments(band, requests, settings_mod.chunk_settings(self.settings))
            )
        except SamWorkerError as exc:
            self.fail(ctx.state.side, exc.code, exc.detail or None)
            ctx.instruments_failed = True
            return  # step stays not-done, so a later run tries again
        wanted = {r.kind for r in requests}
        meta, paths, seen = [], [], set()
        for r in results:
            if r.kind not in wanted or r.kind in seen:
                continue
            seen.add(r.kind)
            p = ctx.tmp / f"instrument-{r.kind}.npy"
            _save_npy(p, r.audio.samples)
            paths.append(p)
            meta.append({"kind": r.kind, "status": r.status, "draws": list(r.draws)})
        _save_json(ctx.tmp / "instruments.json", meta)
        self._done(ctx, "instruments", paths + [ctx.tmp / "instruments.json"])

    def _instrument_meta(self, ctx: _Ctx) -> list[dict[str, Any]]:
        if not self._has_output(ctx, "instruments", "_tmp/instruments.json"):
            return []
        return list(_load_json(ctx.tmp / "instruments.json"))

    def _step_mixes(self, ctx: _Ctx) -> None:
        gained = Audio(self._gained(ctx))
        out = self.restore(gained)
        clean, settings = out
        samples = clean.samples if isinstance(clean, Audio) else np.asarray(clean, dtype=np.float32)
        _save_npy(ctx.tmp / "clean.npy", samples)
        _save_json(ctx.tmp / "clean.json", dict(settings))
        self._done(ctx, "mixes", [ctx.tmp / "clean.npy", ctx.tmp / "clean.json"])

    def _step_export(self, ctx: _Ctx) -> None:
        if self._encoder is None:
            self._encoder = self.make_encoder(str(self.settings.ffmpeg_path))
        gained = self._gained(ctx)
        n = gained.shape[0]
        parts: dict[str, np.ndarray] = {}
        if self._has_output(ctx, "voice", "_tmp/voice.npy"):
            parts["voice"] = _fit(_load_npy(ctx.tmp / "voice.npy"), n)
        parts["band"] = _fit(_load_npy(ctx.tmp / "band.npy"), n)
        for m in sorted(self._instrument_meta(ctx), key=lambda m: m["kind"]):
            parts[f"instrument-{m['kind']}"] = _fit(_load_npy(ctx.tmp / f"instrument-{m['kind']}.npy"), n)
        parts["clean"] = _fit(_load_npy(ctx.tmp / "clean.npy"), n)
        written = mixes.write_stems(ctx.work, parts, ctx.tags, self._encoder)
        residual = mixes.dust(gained, {k: v for k, v in written.items() if k in ("voice", "band")})
        written.update(mixes.write_stems(ctx.work, {"dust": residual}, ctx.tags, self._encoder))
        paths = []
        for kind in sorted(written):
            paths += [written[kind].wav_path, written[kind].mp3_path]
        self._done(ctx, "export", paths)

    def _model_for(self, ctx: _Ctx, kind: str, sam_draws: Mapping[str, list[int]]) -> tuple[str, str, dict[str, Any]]:
        s = self.settings
        base: dict[str, Any] = {"sharedGainDb": ctx.state.shared_gain_db}
        if kind == "voice":
            return VOICE_MODEL[0], VOICE_MODEL[1], {**base, "models": self._model_refs("voice")}
        if kind == "band":
            name = _load_json(ctx.tmp / "band.json")["name"]
            return (
                BAND_MODEL_PREFIX + name, "1",
                {**base, "candidate": name, "models": self._model_refs("voice")},
            )
        if kind == "clean":
            return CLEAN_MODEL[0], CLEAN_MODEL[1], {**base, **_load_json(ctx.tmp / "clean.json")}
        if kind == "dust":
            return DUST_MODEL[0], DUST_MODEL[1], {**base}
        return (
            SAM_MODEL_NAME, self._sam_version() or "",
            {
                **base, "chunkSec": s.chunk_sec, "crossfadeSec": s.crossfade_sec,
                "retryLimit": s.retry_limit, "draws": list(sam_draws.get(kind, [])),
                "models": self._model_refs("instrument"),
            },
        )

    def _score(self, kind: str, gained: Audio, stem: Audio) -> "tuple[Optional[scorer_mod.Scores], Any]":
        if kind in scorer_mod.UNSCORED_KINDS or self.scorer is None:
            return None, None
        try:
            fn = self.scorer.score
            kwargs: dict[str, Any] = {"stem": stem}
            try:
                if "gained" in inspect.signature(fn).parameters:
                    kwargs["gained"] = gained
            except (TypeError, ValueError):
                pass
            raw = fn(kind, **kwargs)
        except Exception:  # noqa: BLE001 - a failed listener means score-unavailable
            return None, None
        if raw is None:
            return None, None
        scores = scorer_mod.Scores(
            leak_db=getattr(raw, "leak_db", None),
            kept=getattr(raw, "kept", None),
            listener_leak=tuple(getattr(raw, "listener_leak", ()) or ()),
            listener_kept=tuple(getattr(raw, "listener_kept", ()) or ()),
        )
        return scores, raw

    def _step_score(self, ctx: _Ctx) -> None:
        state = ctx.state
        export = state.steps["export"].outputs
        kinds = sorted(rel[: -len(".wav")] for rel in export if rel.endswith(".wav"))
        gained = Audio(self._gained(ctx))
        audio = {k: mixes.read_back(ctx.work / f"{k}.wav") for k in kinds}
        sam = {m["kind"]: m for m in self._instrument_meta(ctx)}
        thresholds = settings_mod.thresholds(self.settings)

        stems: dict[str, store.StemState] = {}
        for kind in kinds:
            scores, raw = self._score(kind, gained, Audio(audio[kind]))
            decision = scorer_mod.decide_quality(kind, scores, thresholds)
            meta = sam.get(kind[len("instrument-"):]) if kind.startswith("instrument-") else None
            if meta is not None and meta["status"] == "silent-chunk":
                decision = dataclasses.replace(
                    decision, scored=True, publish=False, reasons=("silent-chunk",) + decision.reasons
                )
            applied = scorer_mod.apply_decision({"kind": kind}, decision)
            quality = dict(applied["quality"])
            listeners = getattr(raw, "listeners", None)
            if isinstance(listeners, dict) and quality.get("scored"):
                quality["listeners"] = listeners
            model, version, settings = self._model_for(
                ctx, kind, {f"instrument-{slug}": m["draws"] for slug, m in sam.items()}
            )
            stems[kind] = store.StemState(
                kind=kind, status=applied["status"], reasons=list(applied["reasons"]), quality=quality,
                model=model, version=version, settings=settings,
                files={
                    fmt: store.StemFile(
                        sha256=export[f"{kind}.{fmt}"], bytes=(ctx.work / f"{kind}.{fmt}").stat().st_size
                    )
                    for fmt in ("wav", "mp3")
                },
            )

        # instrument correlation check: voice, then band, then other instruments alphabetically
        limit = self.settings.correlation_limit
        for kind in kinds:
            if not kind.startswith("instrument-"):
                continue
            others = [k for k in ("voice", "band") if k in audio]
            others += sorted(k for k in kinds if k.startswith("instrument-") and k != kind)
            for other in others:
                if _abs_corr(audio[kind], audio[other]) > limit:
                    st = stems[kind]
                    reason = f"correlated-with-{other}"
                    if reason not in st.reasons:
                        st.reasons.append(reason)
                    st.status = "withheld"
                    break

        # withheld Stems go to the Review_Folder
        for kind, st in stems.items():
            if st.status != "withheld":
                continue
            try:
                store.copy_to_review(
                    self.root, state.side, kind, ctx.work / f"{kind}.wav", ctx.work / f"{kind}.mp3",
                    st.reasons, st.quality.get("leakDb"), st.quality.get("keptScore"),
                )
            except store.StoreError as exc:
                self.fail(state.side, exc.code, kind)
                st.status = "failed"
                ctx.review_failed = True
        state.stems = stems
        if ctx.review_failed:
            return  # the step stays not-done so the next run copies again
        state.steps["score"] = store.StepState(done=True, outputs={})

    def _step_tempo(self, ctx: _Ctx) -> None:
        state = ctx.state
        duration = float(state.duration_sec or 0.0)
        band = Audio(mixes.read_back(ctx.work / "band.wav"))
        try:
            analysis = _as_analysis(
                self.analyse_tempo(band, SAMPLE_RATE, self.settings.beats_per_bar, duration)
            )
            raw_beats = [float(b) for b in analysis.beats]
        except Exception:  # noqa: BLE001 - tempo never fails a Side
            analysis, raw_beats = TempoAnalysis(), []
        notes: list[str] = []
        tm = tempo_mod.build_tempo_map(raw_beats, duration)
        if tm is None:
            notes.append("no-tempo-map")
        else:
            state.tempo_map = tempo_mod.tempo_map_to_dict(tm)
            index: dict[float, int] = {}
            for i, b in enumerate(raw_beats):
                index.setdefault(round(b, 3), i)

            def pick(seq: Optional[Sequence[float]]) -> list[float]:
                seq = list(seq or [])
                return [
                    float(seq[index[b]]) if b in index and index[b] < len(seq) else 0.0 for b in tm.beats
                ]

            strength = pick(analysis.strength)
            rms = pick(analysis.rms) if analysis.rms is not None else None
            loops = tempo_mod.choose_loops(tm.beats, self.settings.beats_per_bar, strength, rms)
            if loops:
                state.loop_points = [tempo_mod.loop_to_dict(lp) for lp in loops]
            else:
                notes.append("no-loop-points")
        if analysis.key is not None and tempo_mod.is_valid_key_text(analysis.key):
            state.musical_key = analysis.key
        else:
            notes.append("no-key")
        state.notes = notes
        state.steps["tempo"] = store.StepState(done=True, outputs={})

    # ---- decisions, manifest, publish ----

    def _finish(self) -> int:
        rep = self.rep

        # 8. decisions
        dec = decisions_mod.read(self.root / "review" / "decisions.json")
        states = {st.side: st for st in self._all_states()}
        outcome = decisions_mod.apply(dec, states, self.root)
        rep.decisions_applied = [
            {"side": d.side, "stem": d.stem, "decision": d.decision} for d in outcome.applied
        ]
        rep.decision_problems = [
            {"side": p.side, "stem": p.stem, "reason": p.reason} for p in outcome.problems
        ]
        for side in outcome.changed_sides:  # a changed Stem must be sent again
            st = states[side]
            st.confirmed = False
            for stem in st.stems.values():
                stem.confirmed = False
            store.save_side_state(self.root, st)

        # 9. manifest
        states_list = self._all_states()
        manifest, errors = manifest_out.build_with_errors(states_list, self.repo_root)
        already = {f["side"] for f in rep.failed}
        for side, err in errors:
            if side not in already:
                self.fail(side, err)
        files = manifest["files"]
        pub = rep.publish
        if not files:
            decisions_mod.finalize(outcome, self.root)
            return self._skip_publish()
        manifest_path = self.runs_folder() / report_mod.name_for(self.sequence(), "manifest")
        manifest_out.write(manifest, manifest_path)
        decisions_mod.finalize(outcome, self.root)

        # 10. SHA-256 recheck, then publish
        changed: set[str] = set()
        for f in files:
            try:
                if store.sha256_file(self.repo_root / f["path"]) != f["sha256"]:
                    changed.add(f["side"])
            except OSError:
                changed.add(f["side"])
        if changed:
            for side in sorted(changed):
                self.fail(side, manifest_out.ERR_CHANGED)
            manifest["files"] = files = [f for f in files if f["side"] not in changed]
            if files:
                manifest_out.write(manifest, manifest_path)
            else:
                try:
                    manifest_path.unlink()
                except OSError:
                    pass
                return self._skip_publish()

        try:
            result = self.runner.publish(str(manifest_path))
        except Exception:  # noqa: BLE001
            result = PublishResult(manifest_refused="unparsed-output", exit_code=-1)
        pub.ran = True
        pub.exit_code = result.exit_code
        pub.accepted = result.accepted
        pub.refused = [{"side": r.side, "kind": r.kind, "reason": r.reason} for r in result.refused]
        pub.manifest_refused = result.manifest_refused
        pub.manifest = manifest_path.relative_to(self.repo_root).as_posix()
        for r in result.refused:
            self.fail(r.side, r.reason, f"kind {r.kind}")

        ok = result.exit_code == 0 and not result.refused and result.manifest_refused is None
        if ok:
            sent = {f["side"] for f in files}
            for st in self._all_states():
                if st.side in sent:
                    st.confirmed = True
                    for stem in st.stems.values():
                        if stem.status in manifest_out.LISTED_STATUSES:
                            stem.confirmed = True
                    store.save_side_state(self.root, st)
        return 0 if ok else 1

    def _skip_publish(self) -> int:
        self.rep.notes.append({"side": None, "note": "publish-skipped-no-files"})
        self.rep.publish.skipped = True
        return 0


if __name__ == "__main__":
    sys.exit(main())
