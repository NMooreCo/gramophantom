"""Sam_Worker protocol tests (task 5.5). No model: a tiny fake worker script
speaks the protocol, and the real worker is only run on requests that fail
before any model import."""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pytest

from pipeline.sam_client import ProcessSamClient, SamClient, SamWorkerError
from pipeline.separator import Audio, ChunkSettings, InstrumentRequest

REPO = Path(__file__).resolve().parents[2]

FAKE = r'''
import json, sys, os, time
import numpy as np, soundfile as sf
mode = sys.argv[1]
req = json.loads(sys.stdin.read())
if mode == "hang":
    time.sleep(600)
if mode == "exit":
    sys.stderr.write("Traceback (most recent call last):\n  File \"C:\\\\x\\\\y.py\", line 1\nRuntimeError: boom at C:\\\\secret\\\\dir\\\\f.wav\n")
    sys.exit(7)
if mode == "fail":
    print(json.dumps({"format": "gramophantom-sam-reply/1", "ok": False, "code": "model-missing", "error": "model-missing"}))
    sys.exit(1)
if mode == "badjson":
    print("not json at all")
    sys.exit(0)
if mode == "badjson_exit":
    print("{oops")
    sys.exit(3)
band, rate = sf.read(req["bandPath"], dtype="float32")
results = []
for i, ins in enumerate(req["instruments"]):
    p = os.path.join(req["outDir"], ins["kind"] + ".f32.wav")
    n = len(band) + (5 if mode == "wronglen" else 0)
    sf.write(p, np.resize(band, n) * 0.5, rate, subtype="FLOAT")
    results.append({"kind": ins["kind"], "status": "silent-chunk" if i else "ok",
                    "path": p, "draws": [1, 2] if i else [1]})
print(json.dumps({"format": "gramophantom-sam-reply/1", "ok": True, "model": "sam-audio-large",
                  "version": "ca55418b1d23", "results": results, "echo": req}))
'''


@pytest.fixture()
def fake(tmp_path: Path):
    script = tmp_path / "fake_worker.py"
    script.write_text(FAKE, encoding="utf-8")

    def make(mode: str, timeout: float = 60.0) -> ProcessSamClient:
        return ProcessSamClient(
            command=[sys.executable, str(script), mode], timeout_sec=timeout,
            weights_folder="W", temp_root=tmp_path,
        )
    return make


BAND = Audio(np.sin(np.linspace(0, 200, 4800)).astype(np.float32) * 0.5)
REQS = [InstrumentRequest("instrument-banjo", "banjo"), InstrumentRequest("instrument-piano", "piano")]
SETTINGS = ChunkSettings(retry_limit=2)


def test_client_is_a_sam_client(fake) -> None:
    assert isinstance(fake("ok"), SamClient)


def test_success_reply(fake) -> None:
    res = fake("ok").generate(BAND, REQS, SETTINGS)
    assert [r.kind for r in res] == ["instrument-banjo", "instrument-piano"]
    assert [r.status for r in res] == ["ok", "silent-chunk"]
    assert [r.draws for r in res] == [[1], [1, 2]]
    for r in res:
        assert r.audio.samples.dtype == np.float32
        assert r.audio.n_samples == BAND.n_samples
        assert np.allclose(r.audio.samples, BAND.samples * 0.5, atol=1e-6)


def test_no_requests_starts_nothing() -> None:
    c = ProcessSamClient(command=["definitely-not-a-program"])
    assert c.generate(BAND, [], SETTINGS) == []


def test_request_document_matches_the_format(fake, tmp_path: Path) -> None:
    # The fake echoes the request it received into its reply; capture it via _run.
    c = fake("ok")
    seen: dict = {}
    real = c._run

    def spy(request: dict):
        seen.update(request)
        return real(request)

    c._run = spy  # type: ignore[method-assign]
    c.generate(BAND, REQS, SETTINGS)
    assert seen["format"] == "gramophantom-sam-request/1"
    assert seen["modelDir"] == "W"
    assert seen["chunkSec"] == 20.0 and seen["crossfadeSec"] == 2.0 and seen["retryLimit"] == 2
    assert seen["silenceFloorDb"] == -60.0 and seen["activityFloorDb"] == -50.0
    assert seen["instruments"] == [{"kind": "instrument-banjo", "prompt": "banjo"},
                                   {"kind": "instrument-piano", "prompt": "piano"}]
    assert Path(seen["bandPath"]).parent == Path(seen["outDir"])


def test_failure_reply_maps_to_exit_and_error(fake) -> None:
    with pytest.raises(SamWorkerError) as ei:
        fake("fail").generate(BAND, REQS, SETTINGS)
    assert ei.value.detail == "exit 1: model-missing"
    assert ei.value.code == "sam-worker-failed"


def test_non_zero_exit_uses_error_line_without_paths(fake) -> None:
    with pytest.raises(SamWorkerError) as ei:
        fake("exit").generate(BAND, REQS, SETTINGS)
    assert ei.value.detail.startswith("exit 7: RuntimeError: boom at ")
    assert "secret" not in ei.value.detail and ":\\" not in ei.value.detail


@pytest.mark.parametrize("mode,code", [("badjson", 0), ("wronglen", 0), ("badjson_exit", 3)])
def test_bad_reply(fake, mode: str, code: int) -> None:
    with pytest.raises(SamWorkerError) as ei:
        fake(mode).generate(BAND, REQS, SETTINGS)
    assert ei.value.detail == f"exit {code}: bad-reply"


def test_timeout_kills_the_worker(fake) -> None:
    t = time.time()
    with pytest.raises(SamWorkerError) as ei:
        fake("hang", timeout=2.0).generate(BAND, REQS, SETTINGS)
    assert ei.value.detail == "timeout"
    assert time.time() - t < 30


def test_missing_interpreter_is_a_worker_error(tmp_path: Path) -> None:
    c = ProcessSamClient(command=[str(tmp_path / "nope.exe")], temp_root=tmp_path)
    with pytest.raises(SamWorkerError) as ei:
        c.generate(BAND, REQS, SETTINGS)
    assert ei.value.detail.startswith("exit -1:")
    assert str(tmp_path) not in ei.value.detail


def test_temp_files_are_removed(fake, tmp_path: Path) -> None:
    before = set(tmp_path.glob("gramophantom-sam-*"))
    fake("ok").generate(BAND, REQS, SETTINGS)
    assert set(tmp_path.glob("gramophantom-sam-*")) == before


# --- the real worker, on requests that fail before any model import -------

def _run_real(stdin: str, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-E", "-m", "pipeline.sam_worker", *args], input=stdin,
        capture_output=True, text=True, cwd=REPO, timeout=120,
    )


def test_import_loads_no_heavy_module() -> None:
    code = ("import sys, pipeline.sam_worker; "
            "bad = [m for m in ('torch','soundfile','sam_audio','transformers') if m in sys.modules]; "
            "sys.exit(1 if bad else 0)")
    assert subprocess.run([sys.executable, "-E", "-c", code], cwd=REPO).returncode == 0


def test_real_worker_bad_request_gives_one_json_document() -> None:
    p = _run_real("this is not json")
    assert p.returncode == 1
    doc = json.loads(p.stdout)  # the whole of stdout is exactly one document
    assert doc["format"] == "gramophantom-sam-reply/1" and doc["ok"] is False
    assert doc["code"] == "worker-error"
    assert p.stdout.count("\n") == 1
    assert "Traceback" in p.stderr


def test_real_worker_missing_weights_is_model_missing(tmp_path: Path) -> None:
    req = {"format": "gramophantom-sam-request/1", "modelDir": str(tmp_path),
           "bandPath": str(tmp_path / "b.wav"), "outDir": str(tmp_path),
           "chunkSec": 20, "crossfadeSec": 2, "retryLimit": 1,
           "silenceFloorDb": -60, "activityFloorDb": -50,
           "instruments": [{"kind": "instrument-banjo", "prompt": "banjo"}]}
    p = _run_real(json.dumps(req))
    assert p.returncode == 1
    doc = json.loads(p.stdout)
    assert doc["ok"] is False and doc["code"] == "model-missing"


def test_stray_prints_go_to_stderr_and_stdout_is_one_document() -> None:
    """The model call is replaced by a stub that prints on stdout, writes on
    file descriptor 1 and raises nothing: stdout must still be one JSON line."""
    code = (
        "import os, sys, pipeline.sam_worker as w\n"
        "def run(req):\n"
        "    print('stray print')\n"
        "    os.write(1, b'native write\\n')\n"
        "    return {'format': w.REPLY_FORMAT, 'ok': True, 'model': w.MODEL_NAME,\n"
        "            'version': 'x', 'results': []}\n"
        "w.run = run\n"
        "sys.exit(w.main())\n"
    )
    req = {"format": "gramophantom-sam-request/1", "modelDir": "m", "bandPath": "b",
           "outDir": "o", "chunkSec": 20, "crossfadeSec": 2, "retryLimit": 1,
           "silenceFloorDb": -60, "activityFloorDb": -50, "instruments": []}
    p = subprocess.run([sys.executable, "-E", "-c", code], input=json.dumps(req),
                       capture_output=True, text=True, cwd=REPO, timeout=120)
    assert p.returncode == 0
    assert json.loads(p.stdout)["ok"] is True and p.stdout.count("\n") == 1
    assert "stray print" in p.stderr and "native write" in p.stderr
