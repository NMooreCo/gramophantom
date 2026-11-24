"""Publish finished stems to the local catalog: `python -m pipeline.publish [--require-review]`.

The stems come from `pipeline/work/<side>/`, the manifest is built here and handed to the catalog's
own `npm run catalog:publish` through `catalog_runner.Runner`. This command can only publish
locally: it has no `--remote` flag and builds its Runner with `remote=False`, so every `cf` data
command the Publisher runs carries `--local`.

Without `--require-review` the manifest is the one a Night_Run builds (`manifest_out`): the stems the
scorer published, in their default (raw) rendering. With it, the manifest holds only the stems the
owner approved in `pipeline/review/decisions.json`, each in the rendering the owner chose, whatever
the scorer said (see `review_gate.select_for_publish`). Rejected and undecided stems are left out.
Nothing is ever withdrawn from the catalog by this command.

`--side <side-id>` (repeatable, only with `--require-review`) narrows the reviewed manifest to the
approved stems of the named sides. Every other side is ignored: it is not read for decisions and
not reported as left out. A side id with no `pipeline/work/<side>/state.json` (or one that is not a
plain id) is a bad argument, and so is `--side` without `--require-review`; in both cases nothing is
published and the Runner is never built or called.

Exit codes: 0 published (or nothing to publish); 1 a refusal or a failure; 3 bad argument
(including `--side` without `--require-review` or with an unknown side), Settings or decisions file.
"""

from __future__ import annotations

import argparse
import copy
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional, Sequence

from . import manifest_out, review_gate, versions
from . import settings as settings_mod
from . import store
from .catalog_runner import PublishResult, Runner

PIPELINE_ROOT = Path(__file__).resolve().parent
USAGE = (
    "usage: python -m pipeline.publish [--require-review [--side <side-id> ...]] [--settings <path>]\n"
    "  --side <side-id>  publish only the approved stems of this side (repeatable; needs --require-review)"
)

_SIDE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")

ERR_CHANGED = manifest_out.ERR_CHANGED
ERR_MISSING = manifest_out.ERR_MISSING
ERR_INCOMPLETE = manifest_out.ERR_INCOMPLETE


def _rel(side: str, version: str, kind: str, fmt: str) -> str:
    base = f"pipeline/work/{side}"
    return f"{base}/{kind}.{fmt}" if version == versions.RAW else f"{base}/versions/{version}/{kind}.{fmt}"


def candidates(states: Sequence[store.SideState], root: Path) -> list[review_gate.StemCandidate]:
    out = []
    for st in states:
        recorded = versions.load(root, st.side)
        for kind, stem in sorted(st.stems.items()):
            if not stem.files:  # nothing was written (for example a Sam_Worker failure)
                out.append(review_gate.StemCandidate(st.side, kind, stem.status, frozenset()))
                continue
            out.append(review_gate.StemCandidate(st.side, kind, stem.status, versions.available(root, st.side, kind, recorded)))
    return out


def build_reviewed_manifest(
    states: Sequence[store.SideState],
    decisions: dict[review_gate.Key, review_gate.ReviewDecision],
    root: Path,
    repo_root: Path,
) -> tuple[dict[str, Any], list[tuple[str, str]], list[review_gate.Problem]]:
    """The manifest of the approved stems, the (side, error) pairs left out and the unusable approvals."""
    by_side = {s.side: s for s in states}
    chosen, problems = review_gate.select_for_publish(candidates(states, root), decisions, True)
    files: list[dict[str, Any]] = []
    errors: list[tuple[str, str]] = []
    for sel in chosen:
        st = by_side[sel.side]
        stem = st.stems[sel.kind]
        if not st.finished:
            errors.append((sel.side, ERR_INCOMPLETE))
            continue
        info = versions.load(root, sel.side).get(sel.kind, {}).get(sel.version, {})
        recorded_files = stem.files if sel.version == versions.RAW else info.get("files", {})
        entries: list[dict[str, Any]] = []
        bad: Optional[str] = None
        for fmt in manifest_out.FORMATS:
            rel = _rel(sel.side, sel.version, sel.kind, fmt)
            disk = repo_root / rel
            if not disk.is_file():
                bad = ERR_MISSING
                break
            sha, size = manifest_out._hash_file(disk)
            want = recorded_files.get(fmt)
            want_sha = getattr(want, "sha256", None) if not isinstance(want, dict) else want.get("sha256")
            if want_sha is None or sha != str(want_sha).lower():
                bad = ERR_CHANGED
                break
            entries.append({"fmt": fmt, "rel": rel, "sha": sha, "size": size})
        if bad is not None:
            errors.append((sel.side, bad))
            continue

        settings = copy.deepcopy(stem.settings)
        if sel.version != versions.RAW:
            settings.update(
                masterGainDb=info.get("gainDb"), peakBeforeDbfs=info.get("peakBeforeDbfs"),
                wavPeakDbfs=info.get("wavPeakDbfs"), mp3PeakDbfs=info.get("mp3PeakDbfs"),
                restore=copy.deepcopy(info.get("restore")),
            )
        settings["audioVersion"] = sel.version
        quality = manifest_out._quality(stem)
        decision = decisions[(sel.side, sel.kind)]
        quality["ownerApproved"] = True
        quality["approvedAt"] = decision.at
        if sel.override:
            quality["scorerStatus"] = stem.status
            quality["scorerReasons"] = list(stem.reasons)
        optional: dict[str, Any] = {}
        if st.tempo_map is not None:
            optional["tempoMap"] = st.tempo_map
        if st.musical_key is not None:
            optional["musicalKey"] = st.musical_key
        if st.loop_points is not None:
            optional["loopPoints"] = st.loop_points
        if st.duration_sec is not None:
            optional["durationSec"] = st.duration_sec
        for e in entries:
            row: dict[str, Any] = {
                "side": sel.side, "kind": sel.kind, "format": e["fmt"], "path": e["rel"],
                "sha256": e["sha"], "bytes": e["size"],
                "kbps": manifest_out.MP3_KBPS if e["fmt"] == "mp3" else None,
                "sourceUrl": st.source_url, "model": stem.model, "version": stem.version,
                "settings": copy.deepcopy(settings), "quality": copy.deepcopy(quality), "status": "published",
            }
            row.update(copy.deepcopy(optional))
            files.append(row)
    files.sort(key=lambda f: (f["side"], f["kind"], f["format"]))
    return {"format": manifest_out.MANIFEST_FORMAT, "files": files}, errors, problems


def all_states(root: Path) -> list[store.SideState]:
    work = root / "work"
    out = []
    for p in sorted(work.iterdir()) if work.is_dir() else []:
        if not (p / "state.json").is_file():
            continue
        try:
            st = store.load_side_state(root, p.name)
        except store.SideStateInvalid:
            continue
        if st is not None:
            out.append(st)
    return out


def publish_local(
    settings: settings_mod.Settings,
    *,
    require_review: bool,
    root: Path = PIPELINE_ROOT,
    runner: Any = None,
    now: Optional[datetime] = None,
    out: Any = print,
    sides: Optional[Sequence[str]] = None,
) -> int:
    """Build the manifest, publish it to the local catalog and (default mode) mark the stems sent.

    `sides` (reviewed mode only) limits the manifest to those sides; any other side is ignored."""
    repo_root = root.parent
    states = all_states(root)
    if sides:
        if not require_review:
            print("pipeline: --side needs --require-review; nothing was published", file=sys.stderr)
            return 3
        wanted = list(dict.fromkeys(sides))
        have = {s.side for s in states}
        unknown = [s for s in wanted if not _SIDE_ID.match(s) or not (root / "work" / s / "state.json").is_file() or s not in have]
        if unknown:
            print(f"pipeline: unknown side {', '.join(unknown)} (no readable pipeline/work/<side>/state.json); nothing was published", file=sys.stderr)
            return 3
        states = [s for s in states if s.side in set(wanted)]
    stamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    folder = store.runs_dir(root, stamp.date())
    name = f"publish-{stamp.strftime('%H%M%S')}{'-reviewed' if require_review else ''}.manifest.json"
    problems: list[review_gate.Problem] = []

    if require_review:
        try:
            decisions = review_gate.read_decisions(root / "review" / "decisions.json")
        except review_gate.DecisionsFileInvalid:
            print("pipeline: decisions.json is not a valid decisions file; nothing was published", file=sys.stderr)
            return 3
        manifest, errors, problems = build_reviewed_manifest(states, decisions, root, repo_root)
    else:
        manifest, errors = manifest_out.build_with_errors(states, repo_root)
    for side, err in errors:
        out(f"left out {side}: {err}")
    for p in problems:
        out(f"not published {p.side} {p.kind}: {p.reason}")
    files = manifest["files"]
    if not files:
        out("nothing to publish")
        return 0 if not errors and not problems else 1
    manifest_path = folder / name
    manifest_out.write(manifest, manifest_path)
    out(f"manifest {manifest_path.relative_to(repo_root).as_posix()}: {len(files)} file(s) from {len({f['side'] for f in files})} side(s)")

    # Local only: no remote flag exists here, and the Runner is built with remote=False.
    run = runner if runner is not None else Runner(str(settings.npm_path), remote=False, queue_timeout=settings.queue_timeout_sec)
    try:
        result: PublishResult = run.publish(str(manifest_path))
    except Exception:  # noqa: BLE001
        result = PublishResult(manifest_refused="unparsed-output", exit_code=-1)
    out(f"published {result.accepted} file(s), refused {len(result.refused)}, exit {result.exit_code}")
    for r in result.refused:
        out(f"refused {r.side} {r.kind}: {r.reason}")
    if result.manifest_refused:
        out(f"manifest refused: {result.manifest_refused}")
    ok = result.exit_code == 0 and not result.refused and result.manifest_refused is None
    if ok and not require_review:
        sent = {f["side"] for f in files}
        for st in states:
            if st.side not in sent:
                continue
            inst = st.steps.get("instruments")
            st.confirmed = bool(inst is not None and inst.done)
            for stem in st.stems.values():
                if stem.status in manifest_out.LISTED_STATUSES and stem.files:
                    stem.confirmed = True
            store.save_side_state(root, st)
    return 0 if ok and not errors and not problems else 1


def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(prog="python -m pipeline.publish", add_help=False, allow_abbrev=False)
    p.add_argument("--require-review", action="store_true")
    p.add_argument("--settings", default=None)
    p.add_argument("--side", action="append", default=None)
    try:
        args = p.parse_args(list(sys.argv[1:] if argv is None else argv))
    except SystemExit:
        print(USAGE, file=sys.stderr)
        return 3
    if args.side and not args.require_review:
        print("pipeline: --side needs --require-review; nothing was published", file=sys.stderr)
        return 3
    try:
        settings = settings_mod.load(args.settings)
    except settings_mod.SettingsError as exc:
        for line in exc.messages:
            print(line, file=sys.stderr)
        return 3
    return publish_local(settings, require_review=bool(args.require_review), sides=args.side)


if __name__ == "__main__":
    sys.exit(main())
