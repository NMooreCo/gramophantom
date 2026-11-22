# Feature: pipeline, Property 3: P26 processing a recording twice gives the same manifest names
"""P26 (R6.1; Requirement 15 criterion 8) at the `night.run` level.

The same record is processed twice by the whole Night_Run, with the fake
Catalog_Runner:

* run 1 into a fresh root, whose publish is refused, so the Side stays
  unconfirmed and keeps its state and files;
* run 2 over that left state, whose publish is accepted (it reuses every
  finished step and does no separation or scoring);
* run 3 into another fresh root, accepted.

All three manifests must list the same sides, kinds, formats and file names
in the same order.
"""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from hypothesis import given, settings, strategies as st

from pipeline.catalog_runner import PublishResult
from pipeline.personnel import instrument_requests

from .fakes import FakeScores
from .night_env import Env, go, names
from .synthetic import INSTRUMENTS

LOW = FakeScores(leak_db=10.0, kept=0.1)
REFUSED = PublishResult(manifest_refused="refused-for-the-test", exit_code=1)


@st.composite
def cases(draw):
    n_parts = draw(st.integers(1, 4))
    vocal = draw(st.booleans())
    seed = draw(st.integers(0, 2**31 - 1))
    low = draw(st.lists(st.booleans(), min_size=6, max_size=6))
    return seed, n_parts, vocal, low


@settings(max_examples=100, deadline=None)
@given(case=cases())
def test_P26_night_run_twice_lists_the_same_manifest_names_R6_1(case) -> None:
    """P26 / R6.1: night.run over the same inputs twice (second over the left
    state, and again into a fresh root) writes manifests with identical sides,
    kinds, formats and file names."""
    seed, n_parts, vocal, low = case
    tmp = tempfile.mkdtemp(prefix="p26-night-")
    try:
        people = [f"P (instrumentalist : {INSTRUMENTS[i]})" for i in range(n_parts)]
        wanted = ["voice", "band"] + [f"instrument-{r.kind}" for r in instrument_requests(people)]

        def make(name: str) -> Env:
            scripted = {k: LOW for k, flag in zip(wanted, low) if flag}
            return Env(Path(tmp) / name, n_parts=n_parts, vocal=vocal, seed=seed, duration=0.25, scripted=scripted)

        first = make("first")
        assert go(first, publish=[REFUSED]) == 1
        m1 = first.manifest(first.report())
        assert m1["files"], "the manifest lists files"

        first.fresh()
        assert go(first) == 0
        assert first.separator.calls == [] and first.scorer.calls == [], "the re-run reuses finished steps"
        rep2 = first.report()
        assert rep2["sequence"] == 2
        m2 = first.manifest(rep2)

        second = make("second")
        assert go(second) == 0
        m3 = second.manifest(second.report())

        assert names(m1) == names(m2) == names(m3)
        assert [(f["status"], f["sha256"]) for f in m1["files"]] == [(f["status"], f["sha256"]) for f in m2["files"]]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
