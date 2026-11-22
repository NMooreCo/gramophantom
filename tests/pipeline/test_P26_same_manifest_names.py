# Feature: pipeline, Property 3: P26 processing a recording twice gives the same manifest names
"""P26 (R6.1; Requirement 15 criterion 8): a Side processed twice, once into a
fresh Work_Folder and once again over the state and files the first run left
(the re-run reuses finished steps), gives manifests that list the same sides,
kinds, formats and file names in the same order.

Task 3 later extends P26 to the full `night.run` with the fake Catalog_Runner;
this file covers the pure flow with a test-local `process_side`.
"""

from __future__ import annotations

import hashlib
import re
import shutil
import tempfile
from pathlib import Path

import numpy as np
from hypothesis import given, settings, strategies as st

from pipeline import manifest_out, mixes
from pipeline.scorer import Scores, Thresholds, apply_decision, decide_quality
from pipeline.separator import Audio, ChunkSettings, InstrumentRequest
from pipeline.store import SideState, StemFile, StemState, StepState

from .fakes import FakeScorer, FakeScores, FakeSeparator
from .synthetic import SyntheticRecord, make_record

RATE = 48000
SIDE = "p26-side"
TAGS = mixes.Tags(
    artist="Test Artist",
    title="Test Title",
    date="1925",
    credit="UCSB Library, Discography of American Historical Recordings",
)
THRESHOLDS = Thresholds(
    leak_db={"voice": 40.0, "band": 30.0, "instrument": 30.0},
    kept={"voice": 0.9},
)
LOW = FakeScores(leak_db=10.0, kept=0.1)
REQUIRED = [
    "side", "kind", "format", "path", "sha256", "bytes", "kbps", "sourceUrl",
    "model", "version", "settings", "quality", "status",
]
_PERSONNEL = re.compile(r"\(instrumentalist\s*:\s*([^)]+)\)")


def copy_encoder(wav: Path, mp3: Path, tags: mixes.Tags) -> None:
    shutil.copyfile(wav, mp3)


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _requests(personnel: str) -> list[InstrumentRequest]:
    seen: dict[str, InstrumentRequest] = {}
    for m in _PERSONNEL.finditer(personnel):
        name = m.group(1).strip().lower()
        slug = re.sub(r"[^a-z0-9]+", "-", name).strip("-")
        if slug and slug not in seen:
            seen[slug] = InstrumentRequest(kind=slug, prompt=name)
    return list(seen.values())


def _step_ok(root: Path, state: SideState, name: str) -> bool:
    step = state.steps.get(name)
    if step is None or not step.done:
        return False
    return all((root / rel).is_file() and _sha(root / rel) == sha for rel, sha in step.outputs.items())


def _rel(folder: str, side: str, kind: str, fmt: str) -> str:
    return f"pipeline/{folder}/{side}/{kind}.{fmt}"


def _record_files(root: Path, state: SideState, kind: str, folder: str = "work") -> dict[str, str]:
    """Hash the files of a Stem; return {relative path: sha256}."""
    out = {}
    for fmt in ("wav", "mp3"):
        rel = _rel(folder, state.side, kind, fmt)
        out[rel] = _sha(root / rel)
    return out


def process_side(
    root: Path,
    record: SyntheticRecord,
    scorer: FakeScorer,
    separator: FakeSeparator,
    *,
    side: str = SIDE,
    state: SideState | None = None,
) -> SideState:
    """The real flow for one Side (P26, R6.1) over the existing modules.

    Steps: separate (voice, band, instruments, written with the shared gain),
    mixes (clean and dust, dust from the files read back), score (fake scorer,
    decide_quality, apply_decision, withheld files copied to
    pipeline/review/<side>/). A step already done whose files are on disk with
    the recorded SHA-256 is skipped. `root` stands in for the repo root.
    """
    work = root / "pipeline" / "work" / side
    review = root / "pipeline" / "review" / side
    gain = mixes.shared_gain(record.mix)
    gained = mixes.apply_gain(record.mix, gain)
    if state is None:
        state = SideState(
            side=side,
            original_sha256=hashlib.sha256(record.mix.tobytes()).hexdigest(),
            source_url="https://example.invalid/p26",
        )
    state.shared_gain_db = gain
    state.duration_sec = None
    settings_obj = {"sharedGainDb": round(gain, 6)}

    def new_stem(kind: str) -> StemState:
        return StemState(kind=kind, model="fake-separator", version="0", settings=dict(settings_obj))

    def record_stem_files(stem: StemState) -> None:
        for fmt in ("wav", "mp3"):
            p = work / f"{stem.kind}.{fmt}"
            stem.files[fmt] = StemFile(_sha(p), p.stat().st_size)

    # decode: the synthetic record is already 48 kHz mono float32
    state.steps["decode"] = StepState(done=True)

    # separate
    if not _step_ok(root, state, "separate"):
        state.steps.pop("score", None)
        original = Audio(record.mix)
        vocal = record.voice is not None
        voice = separator.voice(original, vocal=vocal)
        band = separator.band(original, voice).audio
        requests = _requests(record.personnel)
        results = separator.instruments(band, requests, ChunkSettings()) if requests else []
        stems = {}
        if voice is not None:
            stems["voice"] = mixes.apply_gain(voice.samples, gain)
        stems["band"] = mixes.apply_gain(band.samples, gain)
        for r in results:
            stems[f"instrument-{r.kind}"] = mixes.apply_gain(r.audio.samples, gain)
        mixes.write_stems(work, stems, TAGS, copy_encoder)
        outputs: dict[str, str] = {}
        for kind in stems:
            state.stems[kind] = new_stem(kind)
            record_stem_files(state.stems[kind])
            outputs.update(_record_files(root, state, kind))
        state.steps["separate"] = StepState(done=True, outputs=outputs)
        state.steps.pop("mixes", None)

    # mixes: clean (the gained original, restoration faked) and dust
    if not _step_ok(root, state, "mixes"):
        state.steps.pop("score", None)
        written = {
            k: mixes.WrittenStem(k, work / f"{k}.wav", work / f"{k}.mp3")
            for k in ("voice", "band")
            if (work / f"{k}.wav").is_file()
        }
        extra = {"clean": gained, "dust": mixes.dust(gained, written)}
        mixes.write_stems(work, extra, TAGS, copy_encoder)
        outputs = {}
        for kind in extra:
            state.stems[kind] = new_stem(kind)
            record_stem_files(state.stems[kind])
            outputs.update(_record_files(root, state, kind))
        state.steps["mixes"] = StepState(done=True, outputs=outputs)

    # score
    if not _step_ok(root, state, "score"):
        outputs = {}
        for kind, stem in sorted(state.stems.items()):
            fs = scorer.score(kind)
            scores = None if fs is None else Scores(leak_db=fs.leak_db, kept=fs.kept)
            decided = apply_decision({"kind": kind}, decide_quality(kind, scores, THRESHOLDS))
            stem.status = decided["status"]
            stem.reasons = list(decided["reasons"])
            stem.quality = decided["quality"]
            if decided["review_copy"]:
                review.mkdir(parents=True, exist_ok=True)
                for fmt in ("wav", "mp3"):
                    shutil.copyfile(work / f"{kind}.{fmt}", review / f"{kind}.{fmt}")
                outputs.update(_record_files(root, state, kind, "review"))
        state.steps["score"] = StepState(done=True, outputs=outputs)

    state.finished = True
    return state


def names(manifest: dict) -> list[tuple[str, str, str, str]]:
    return [(f["side"], f["kind"], f["format"], f["path"]) for f in manifest["files"]]


@st.composite
def cases(draw):
    rec = make_record(
        seed=draw(st.integers(0, 2**31 - 1)),
        duration_sec=1.0,
        n_parts=draw(st.integers(1, 4)),
        with_voice=draw(st.booleans()),
        rate=RATE,
    )
    low = draw(st.lists(st.booleans(), min_size=6, max_size=6))
    kinds = ["voice", "band"] + [f"instrument-{r.kind}" for r in _requests(rec.personnel)]
    scripted = {k: LOW for k, flag in zip(kinds, low) if flag}
    return rec, scripted


@settings(max_examples=100, deadline=None)
@given(case=cases())
def test_P26_same_manifest_names_after_rerun_R6_1(case):
    """P26 / R6.1 (Requirement 15 criterion 8): the re-run over the first run's
    state and files lists the same sides, kinds, formats and file names in the
    same order, and does no separation or scoring work."""
    rec, scripted = case
    tmp = tempfile.mkdtemp(prefix="p26-")
    try:
        root = Path(tmp)
        sep1, sc1 = FakeSeparator(rec), FakeScorer(scripted)
        state = process_side(root, rec, sc1, sep1)
        m1, e1 = manifest_out.build_with_errors([state], root)

        sep2, sc2 = FakeSeparator(rec), FakeScorer(scripted)
        state2 = process_side(root, rec, sc2, sep2, state=state)
        m2, e2 = manifest_out.build_with_errors([state2], root)

        assert e1 == [] and e2 == []
        assert m1["files"], "manifest lists files"
        assert names(m1) == names(m2)
        assert sep2.calls == [] and sc2.calls == [], "re-run reuses finished steps"
        withheld = {f["kind"] for f in m1["files"] if f["status"] == "withheld"}
        assert withheld == {k for k in scripted if k in state.stems}
        assert all(f["path"].startswith(f"pipeline/review/{SIDE}/")
                   for f in m1["files"] if f["status"] == "withheld")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_P26_rerun_redoes_a_step_whose_file_went_missing_R6_1(tmp_path):
    """A deleted band file is redone on the re-run; the names stay the same."""
    rec = make_record(1, duration_sec=1.0, n_parts=2, with_voice=True, rate=RATE)
    state = process_side(tmp_path, rec, FakeScorer({"band": LOW}), FakeSeparator(rec))
    m1 = manifest_out.build([state], tmp_path)
    (tmp_path / "pipeline/work" / SIDE / "band.wav").unlink()
    sep = FakeSeparator(rec)
    state2 = process_side(tmp_path, rec, FakeScorer({"band": LOW}), sep, state=state)
    assert sep.calls, "the separate step ran again"
    assert names(manifest_out.build([state2], tmp_path)) == names(m1)


def test_P26_manifest_ordering_by_side_kind_format_R6_1(tmp_path):
    """Files sort by side, kind, format whatever the order the states come in."""
    rec = make_record(2, duration_sec=1.0, n_parts=2, with_voice=True, rate=RATE)
    states = [
        process_side(tmp_path, rec, FakeScorer(), FakeSeparator(rec), side=s)
        for s in ("p26-b", "p26-a")
    ]
    m = manifest_out.build(states, tmp_path)
    keys = [(f["side"], f["kind"], f["format"]) for f in m["files"]]
    assert keys == sorted(keys)
    assert manifest_out.build(list(reversed(states)), tmp_path) == m
    assert {k[0] for k in keys} == {"p26-a", "p26-b"}


def test_P26_file_without_optional_fields_is_valid_R6_1(tmp_path):
    """No tempo, key, loop or duration: the files carry exactly the 13 required
    fields in order. With them set, the optional ones follow and are not null."""
    rec = make_record(3, duration_sec=1.0, n_parts=1, with_voice=False, rate=RATE)
    state = process_side(tmp_path, rec, FakeScorer(), FakeSeparator(rec))
    plain = manifest_out.build([state], tmp_path)
    assert plain["files"] and all(list(f) == REQUIRED for f in plain["files"])
    state.tempo_map = {"medianBpm": 100.0, "beats": [0.1, 0.7]}
    state.duration_sec = 1.0
    rich = manifest_out.build([state], tmp_path)
    assert names(rich) == names(plain)
    for f in rich["files"]:
        assert list(f)[:13] == REQUIRED and list(f)[13:] == ["tempoMap", "durationSec"]
