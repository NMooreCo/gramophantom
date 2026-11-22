"""Settings_File reader tests (Requirement 2)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from pipeline import settings as S
from pipeline.settings import SettingsError

SECRET = "SECRET-VALUE-123"

PATH_KEYS = {
    "weightsFolder": True,  # folder
    "originalsManifest": False,
    "termList": False,
    "catalogFile": False,
    "npmPath": False,
    "ffmpegPath": False,
    "samPython": False,
}


@pytest.fixture
def doc(tmp_path: Path) -> dict:
    (tmp_path / "weights").mkdir()
    for name in ("originals.json", "terms.txt", "catalog.json", "npm.cmd", "ffmpeg.exe", "python.exe"):
        (tmp_path / name).write_text("x", encoding="utf-8")
    text = S.render_new(
        weights_folder=str(tmp_path / "weights"),
        originals_manifest=str(tmp_path / "originals.json"),
        term_list=str(tmp_path / "terms.txt"),
        catalog_file=str(tmp_path / "catalog.json"),
        npm_path=str(tmp_path / "npm.cmd"),
        ffmpeg_path=str(tmp_path / "ffmpeg.exe"),
        sam_python=str(tmp_path / "python.exe"),
    )
    return json.loads(text)


def write(tmp_path: Path, d, name: str = "settings.json") -> str:
    p = tmp_path / name
    p.write_text(d if isinstance(d, str) else json.dumps(d), encoding="utf-8")
    return str(p)


def with_value(d: dict, dotted: str, value) -> dict:
    d = copy.deepcopy(d)
    parts = dotted.split(".")
    cur = d
    for p in parts[:-1]:
        cur = cur[p]
    if value is KeyError:
        del cur[parts[-1]]
    else:
        cur[parts[-1]] = value
    return d


def bad_keys(tmp_path: Path, d: dict) -> tuple:
    with pytest.raises(SettingsError) as ei:
        S.load(write(tmp_path, d))
    return ei.value.keys


def test_valid_document_loads(tmp_path, doc):
    s = S.load(write(tmp_path, doc))
    assert s.weights_folder == tmp_path / "weights"
    assert s.npm_path == tmp_path / "npm.cmd"


# (key, valid values, invalid values): each range edge, just inside and just outside.
RANGES = [
    ("retryLimit", [0, 1, 19, 20], [-1, 21]),
    ("queueTimeoutSec", [0.001, 1, 1e6], [0, -0.001]),
    ("samTimeoutSec", [0.001, 1, 1e6], [0, -0.001]),
    ("beatsPerBar", [1, 2, 12], [0, -1]),
    ("silenceFloorDb", [0, -0.001, -90], [0.001, 1]),
    ("activityFloorDb", [0, -0.001, -90], [0.001, 1]),
    ("chunkSec", [5, 5.001, 59.999, 60], [4.999, 60.001]),
    ("correlationLimit", [0.001, 0.999, 1], [0, 1.001]),
    ("thresholds.voice.leakDb", [0, 0.001, 119.999, 120], [-0.001, 120.001]),
    ("thresholds.voice.keptScore", [0.001, 0.999, 1], [0, 1.001]),
    ("thresholds.band.leakDb", [0, 0.001, 119.999, 120], [-0.001, 120.001]),
    ("thresholds.instrument.leakDb", [0, 0.001, 119.999, 120], [-0.001, 120.001]),
    ("crossfadeSec", [0.001, 9.999], [0, -1, 10, 10.001]),
]


@pytest.mark.parametrize("key,good,bad", RANGES)
def test_range_edges(tmp_path, doc, key, good, bad):
    for v in good:
        S.load(write(tmp_path, with_value(doc, key, v)))
    for v in bad:
        assert bad_keys(tmp_path, with_value(doc, key, v)) == (key,), (key, v)


def test_crossfade_tracks_chunk_length(tmp_path, doc):
    d = with_value(doc, "chunkSec", 5)
    assert bad_keys(tmp_path, with_value(d, "crossfadeSec", 2.5)) == ("crossfadeSec",)
    S.load(write(tmp_path, with_value(d, "crossfadeSec", 2.499)))


def test_int_keys_reject_fractions(tmp_path, doc):
    assert bad_keys(tmp_path, with_value(doc, "retryLimit", 2.5)) == ("retryLimit",)
    assert bad_keys(tmp_path, with_value(doc, "beatsPerBar", 4.0)) == ("beatsPerBar",)


ALL_KEYS = list(PATH_KEYS) + [k for k, _, _ in RANGES]


@pytest.mark.parametrize("key", ALL_KEYS)
def test_missing_key(tmp_path, doc, key):
    assert bad_keys(tmp_path, with_value(doc, key, KeyError)) == (key,)


@pytest.mark.parametrize("key", ALL_KEYS)
@pytest.mark.parametrize("value", [True, False, None, "5", [], {}, float("nan"), float("inf")])
def test_wrong_type(tmp_path, doc, key, value):
    d = with_value(doc, key, value)
    p = tmp_path / "s.json"
    p.write_text(json.dumps(d), encoding="utf-8")  # json.dumps writes NaN/Infinity literals
    with pytest.raises(SettingsError) as ei:
        S.load(str(p))
    assert ei.value.keys == (key,)


def test_missing_thresholds_group(tmp_path, doc):
    d = copy.deepcopy(doc)
    del d["thresholds"]
    assert set(bad_keys(tmp_path, d)) == {
        "thresholds.voice.leakDb",
        "thresholds.voice.keptScore",
        "thresholds.band.leakDb",
        "thresholds.instrument.leakDb",
    }


@pytest.mark.parametrize("key,is_folder", list(PATH_KEYS.items()))
def test_non_existent_path(tmp_path, doc, key, is_folder):
    assert bad_keys(tmp_path, with_value(doc, key, str(tmp_path / "nope"))) == (key,)


def test_path_kind_mismatch(tmp_path, doc):
    assert bad_keys(tmp_path, with_value(doc, "weightsFolder", doc["termList"])) == ("weightsFolder",)
    assert bad_keys(tmp_path, with_value(doc, "termList", doc["weightsFolder"])) == ("termList",)


def test_blank_path(tmp_path, doc):
    assert bad_keys(tmp_path, with_value(doc, "catalogFile", "  ")) == ("catalogFile",)


def test_one_message_per_bad_key_and_no_value_leak(tmp_path, doc):
    d = with_value(doc, "retryLimit", SECRET)
    d = with_value(d, "chunkSec", SECRET)
    d = with_value(d, "thresholds.band.leakDb", SECRET)
    d = with_value(d, "npmPath", SECRET)
    d = with_value(d, "termList", SECRET + "/x.txt")
    d = with_value(d, "ffmpegPath", [SECRET])
    d = with_value(d, "beatsPerBar", -123456789)
    with pytest.raises(SettingsError) as ei:
        S.load(write(tmp_path, d))
    e = ei.value
    expected = {
        "retryLimit",
        "chunkSec",
        "thresholds.band.leakDb",
        "npmPath",
        "termList",
        "ffmpegPath",
        "beatsPerBar",
    }
    assert set(e.keys) == expected
    assert len(e.keys) == len(e.messages) == len(expected)
    for k, m in zip(e.keys, e.messages):
        assert k in m
        assert "\n" not in m
    blob = str(e) + "".join(e.messages)
    assert SECRET not in blob
    assert "123456789" not in blob


def test_file_level_errors_do_not_leak(tmp_path):
    p = write(tmp_path, SECRET + "{")
    with pytest.raises(SettingsError) as ei:
        S.load(p)
    assert ei.value.keys == (S.FILE_KEY,)
    assert SECRET not in str(ei.value)
    with pytest.raises(SettingsError) as ei:
        S.load(write(tmp_path, [SECRET], "list.json"))
    assert ei.value.keys == (S.FILE_KEY,)
    assert SECRET not in str(ei.value)
    with pytest.raises(SettingsError) as ei:
        S.load(str(tmp_path / "absent.json"))
    assert ei.value.keys == (S.FILE_KEY,)
    assert len(ei.value.messages) == 1


def test_bom_file_loads(tmp_path, doc):
    p = tmp_path / "bom.json"
    p.write_text(json.dumps(doc), encoding="utf-8-sig")
    S.load(str(p))


# --- path precedence -------------------------------------------------------


def test_resolve_path_precedence(tmp_path):
    env = {S.ENV_VAR: "from-env.json"}
    assert S.resolve_path("arg.json", env) == Path("arg.json")
    assert S.resolve_path(None, env) == Path("from-env.json")
    assert S.resolve_path("", env) == Path("from-env.json")
    assert S.resolve_path(None, {}) == S.DEFAULT_PATH
    assert S.resolve_path(None, {S.ENV_VAR: ""}) == S.DEFAULT_PATH


def test_load_prefers_argument_over_env(tmp_path, doc):
    good = write(tmp_path, doc, "good.json")
    bad_env = {S.ENV_VAR: str(tmp_path / "absent.json")}
    S.load(good, bad_env)


def test_load_uses_env_when_no_argument(tmp_path, doc):
    good = write(tmp_path, doc, "good.json")
    S.load(None, {S.ENV_VAR: good})


def test_no_fallback_after_failed_read(tmp_path, doc, monkeypatch):
    good = write(tmp_path, doc, "good.json")
    # argument unreadable, env good: must fail, not fall through to env
    with pytest.raises(SettingsError) as ei:
        S.load(str(tmp_path / "absent.json"), {S.ENV_VAR: good})
    assert ei.value.keys == (S.FILE_KEY,)
    # argument invalid JSON, env good
    broken = write(tmp_path, "{nope", "broken.json")
    with pytest.raises(SettingsError):
        S.load(broken, {S.ENV_VAR: good})
    # env unreadable, default good
    default_good = write(tmp_path, doc, "default.json")
    monkeypatch.setattr(S, "DEFAULT_PATH", Path(default_good))
    with pytest.raises(SettingsError) as ei:
        S.load(None, {S.ENV_VAR: str(tmp_path / "absent.json")})
    assert ei.value.keys == (S.FILE_KEY,)
    # nothing set: default is used
    S.load(None, {})


# --- render_new ------------------------------------------------------------


def test_render_new_loads_with_starting_values(tmp_path, doc):
    text = S.render_new(
        weights_folder=doc["weightsFolder"],
        originals_manifest=doc["originalsManifest"],
        term_list=doc["termList"],
        catalog_file=doc["catalogFile"],
        npm_path=doc["npmPath"],
        ffmpeg_path=doc["ffmpegPath"],
        sam_python=doc["samPython"],
    )
    s = S.load(write(tmp_path, text, "new.json"))
    assert s.retry_limit == 4
    assert s.chunk_sec == 20
    assert s.crossfade_sec == 2
    assert s.correlation_limit == 0.8
    assert s.voice_leak_db == 40
    assert s.band_leak_db == 30
    assert s.instrument_leak_db == 30
    assert s.voice_kept == 0.90
    assert s.queue_timeout_sec == 600
    assert s.sam_timeout_sec == 5400
    assert s.beats_per_bar == 4
    assert s.silence_floor_db == -60
    assert s.activity_floor_db == -50


def test_render_new_has_every_documented_key(doc):
    assert set(doc) == set(PATH_KEYS) | {
        "retryLimit",
        "queueTimeoutSec",
        "samTimeoutSec",
        "beatsPerBar",
        "silenceFloorDb",
        "activityFloorDb",
        "chunkSec",
        "crossfadeSec",
        "correlationLimit",
        "thresholds",
    }
    assert set(doc["thresholds"]) == {"voice", "band", "instrument"}


# --- mappings --------------------------------------------------------------


def test_thresholds_mapping(tmp_path, doc):
    d = with_value(doc, "thresholds.voice.leakDb", 41)
    d = with_value(d, "thresholds.voice.keptScore", 0.75)
    d = with_value(d, "thresholds.band.leakDb", 31)
    d = with_value(d, "thresholds.instrument.leakDb", 32)
    t = S.thresholds(S.load(write(tmp_path, d)))
    assert t.leak_db == {"voice": 41.0, "band": 31.0, "instrument": 32.0}
    assert t.kept == {"voice": 0.75}


def test_chunk_settings_mapping(tmp_path, doc):
    d = with_value(doc, "chunkSec", 30)
    d = with_value(d, "crossfadeSec", 3)
    d = with_value(d, "retryLimit", 7)
    d = with_value(d, "silenceFloorDb", -61)
    d = with_value(d, "activityFloorDb", -51)
    c = S.chunk_settings(S.load(write(tmp_path, d)))
    assert c.chunk_sec == 30
    assert c.crossfade_sec == 3
    assert c.retry_limit == 7
    assert c.silence_floor_db == -61
    assert c.activity_floor_db == -51
