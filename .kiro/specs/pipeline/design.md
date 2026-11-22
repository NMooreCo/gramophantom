# Design Document

## Overview

The pipeline is a Python 3.13 package, `pipeline/`, run from the repo root as `python -m pipeline.night [--remote] [--settings <path>]`. One Night_Run takes a lock, reads Settings, refreshes the work list through the catalog's own scripts, screens vocal records, splits and scores stems, applies the owner's decisions, writes a Pipeline_Manifest, hands it to `catalog:publish`, writes a report and releases the lock. It decides nothing about rights: it does only what `pipeline/queue.json` says, and the Publisher refuses anything the catalog's Policy does not allow.

This document is written for two readers: the implementer, and the Night Shift author, who builds against the file formats in the "Data Models" section without reading the Python.

### Decisions settled here

| Open item | Decision |
| --- | --- |
| Where `--remote` goes | After the `--` separator, so npm passes it to the script. Queue: `[npm, "run", "catalog:queue", "--", "--remote"]`. Publish: `[npm, "run", "catalog:publish", "--", "<manifest>", "--remote"]`. Without the flag the list has no `--` and no `--remote`. Reason: `src/catalog/cli/common.ts` reads flags with `util.parseArgs` from `process.argv`, and npm 7 or later treats a `--remote` before the `--` as an npm option and does not pass it on. |
| Finding refused files | The Publisher prints one summary line to standard output, `Published <n> file(s), refused <m>.`, and one line per refused file to standard error, `refused <side> <kind>: <reason>`. A refused manifest prints `manifest refused: <reason>` to standard error. The Catalog_Runner captures both streams and parses them with the regular expressions in "Publisher output" below. |
| Sam_Worker timeout default | 5400 seconds for one Sam_Worker process, which handles every instrument request of one Side. |
| Report name on the same date | `report.json`, then `report_002.json`, `report_003.json`, and so on. Sorting by name gives creation order. |
| Candidate bands | Nine, listed in "Band candidates". |
| Unscored kinds | `clean`, `dust` and the `band` of a Side that is not vocal are unscored. They are published without a Leak_Score or Kept_Score. The non-vocal band is the restored record itself, so scoring it against a threshold would only score the restoration; the Side carries the note `band-is-clean-record`. Instrument Stems of a non-vocal Side are still scored. |
| SAM determinism | Every SAM draw is seeded from `seed = int.from_bytes(sha256(f"{side}\|{kind}\|{chunk}\|{try}").digest()[:8], "big")`, with `chunk` the 0-based Chunk index and `try` 1 for the first draw and 2 to `retryLimit + 1` for Redraws. The Sam_Worker needs the Side id for this, so the request gains a `side` field. |
| Sam_Worker failure | The Side's Instrument_Stems are withheld with `sam-worker-failed`, the Side's `instruments` step stays not done and its instrument Stems not confirmed, and the next Night_Run retries them. Voice, band, clean and dust still publish. |
| Whisper long-form | Sequential long-form transcription of the whole clip: `return_timestamps=True`, no `chunk_length_s`. |
| `quality` of an unscored file | The catalog's parser refuses `quality: null` for every kind except `original`, so an unscored file carries `{"scored": false, ...}`, not `null`. |

### Alignment notes for requirements.md

The orchestrator should change these two places so that the requirements and this design agree.

1. **R9.8.** The text "unless the kind is defined in `design.md` as unscored" is correct. Add the names: "`clean` and `dust` are the unscored kinds; they have no Threshold, are not checked, and are published with `quality.scored = false`." Without this, criterion 8 would withhold every `clean` and `dust` file with the reason `no-threshold`.
2. **Glossary, Stale_Lock.** The glossary says a Stale_Lock is a Lock_File whose `pid` is not a running process. Requirement 3, criterion 4 also counts an empty file, a file that is not valid JSON, and a file with no positive integer `pid`. Make the glossary say the same as criterion 4.

## Architecture

```mermaid
flowchart TD
  CLI["python -m pipeline.night"] --> LOCK["lock.py: take run.lock"]
  LOCK --> SET["settings.py: read Settings"]
  SET --> GPU["GPU check: torch.cuda.is_available()"]
  GPU --> Q["catalog_runner.py: npm run catalog:queue"]
  Q --> QF["queue_io.py: read pipeline/queue.json"]
  QF --> SCR["screen.py: Content_Screen for each transcript Side"]
  SCR --> SEP["per Separation_Side: originals, decode, separate, mixes, score, tempo, export"]
  SEP --> DEC["decisions.py: apply decisions.json"]
  DEC --> MAN["manifest_out.py: write Pipeline_Manifest"]
  MAN --> PUB["catalog_runner.py: npm run catalog:publish"]
  PUB --> REP["report.py: write report"]
  REP --> REL["lock.py: release run.lock"]
  Q -. "child process, never a shell" .-> NPM[("npm.cmd, repo root")]
  PUB -. "same" .-> NPM
```

The pipeline runs overnight and is never in the request path. The web app streams the files the Publisher put into R2.

### Module layout

`pipeline/` is the Python package. Everything is plain modules beside `night.py`.

```
pipeline/
├── __init__.py            # empty: importing it loads no heavy package (the Sam_Worker imports it)
├── __main__.py            # calls night.main()
├── night.py               # entry point, argument parsing, step order, exit codes
├── settings.py            # Settings_File reader, validation, default values
├── lock.py                # Lock_File: link-based create, stale rule, pid probe, release
├── catalog_runner.py      # Catalog_Runner: argument lists, timeout, publisher output parser
├── queue_io.py            # Queue_File reader
├── originals.py           # Originals_Manifest reader, SHA-256 check
├── store.py               # atomic writes, Side_State, Work_Folder and Review_Folder layout, temp cleanup
├── models.py              # models.json reader, weight SHA-256 check
├── audio_io.py            # ffmpeg decode, 24-bit WAV, 160 kbps MP3, tags, shared gain
├── separator.py           # Separator Protocol and RealSeparator
├── voice_ensemble.py      # min-of-N and second-quietest cell combiner
├── bands.py               # band candidates and the choice among them
├── chunks.py              # pure: Chunk plan, crossfade, redraw loop, near-silence test
├── sam_client.py          # starts the Sam_Worker, sends one request, reads one reply
├── sam_worker.py          # the Sam_Worker script (runs in pipeline/.venv-sam)
├── personnel.py           # personnel text to instrument kinds
├── scorer.py              # Quality_Scorer and the pure threshold decision
├── restore.py             # clean mix: declick and spectral denoise (numpy and scipy only)
├── mixes.py               # clean mix, dust, shared gain, written-file checks
├── tempo.py               # tempo map, key estimate, loop points
├── screen.py              # Content_Screen, Transcriber Protocol, Term_List reader
├── decisions.py           # Decisions_File reader and applier
├── manifest_out.py        # builds and writes the Pipeline_Manifest
├── report.py              # Report_File model, naming, atomic write
├── requirements.txt       # constraints, torch and torchaudio 2.8.0+cu128
├── requirements-sam.txt   # for pipeline/.venv-sam
├── models.json            # already present
└── .venv/  .venv-sam/     # git-ignored
```

`tests/pipeline/` holds `fakes.py` (Fake_Separator, fake transcriber, fake Catalog_Runner, fake scorer, fake pid probe), `synthetic.py` (tone and noise records with known parts), and one test file per module and per property.

### Separator interface

```python
class Separator(Protocol):
    def voice(self, gained: Audio, *, vocal: bool) -> Audio | None: ...      # None when not vocal
    def band(self, gained: Audio, voice: Audio | None) -> BandChoice: ...    # chosen candidate
    def instruments(self, band: Audio, kinds: list[InstrumentRequest],
                    settings: ChunkSettings) -> list[InstrumentResult]: ...
```

`Audio` is a 48 kHz mono float32 array plus its sample count. `BandChoice` carries the audio, the name of the candidate, and the Leak_Score and Kept_Score of every candidate. `RealSeparator` runs audio-separator and the Sam_Worker. `Fake_Separator` (in `tests/pipeline/fakes.py`) returns known parts of a synthetic mix and can be told to return near-silent Chunks. Both expose these three methods, so Requirement 17, criterion 3 holds.

The redraw rule lives in `chunks.py`, not in the worker, and takes a `draw(start, end) -> ndarray` callable. The Sam_Worker supplies a draw that calls SAM Audio; the Fake_Separator supplies a scripted one. This is how P27 tests the real rule without a model.

### Sam_Worker

`pipeline/sam_worker.py` runs as `<samPython> -E -P -m pipeline.sam_worker` with the repo root as working directory. It imports only `pipeline.chunks`, `pipeline.models` and numpy, so `pipeline/__init__.py` must stay empty. It stubs `torchcodec` and `xformers` on import (as `stem-test\sam_setup.py` does), loads `sam-audio-large` once, and handles every instrument of one Side. It seeds each SAM draw from `sha256(side|kind|chunk index|try number)` (see "SAM determinism" in "Decisions settled here"; `side` comes from the request) by calling `torch.manual_seed` (and the CUDA seed) with that value immediately before the draw, so a re-run makes the same draws. The seed function `draw_seed(side, kind, chunk, try_no) -> int` is pure, lives in `chunks.py`, and is the one place the seed is made. It prints exactly one JSON document to standard output. Everything else it prints goes to standard error, because the worker rebinds `sys.stdout` to `sys.stderr` after saving the original handle.

### Band candidates

The candidates come from `stem-test\audit_bands.py` and `ensemble_band.py`, minus anything that depends on SAM Audio (`sam_band`, `samr_band`, `both*`, `trim*`: Requirement 8, criterion 11) and minus `kim_band`, because Kim's model is one of the three listeners and would score its own work. Nine remain:

| Name | How it is made |
| --- | --- |
| `rof_band` | Band output of BS-RoFormer ep_317 |
| `revive_band` | Band output of BS-RoFormer revive v3e |
| `resinst_band` | Instrumental output of BS-RoFormer Resurrection |
| `fv7z_band` | Instrumental output of Mel-Band RoFormer fv7z |
| `ens_band` | Quietest of the four above in each time-frequency cell |
| `demucs_band` | `no_vocals` of htdemucs_ft |
| `ens_all_band` | Quietest of the four RoFormer bands and `demucs_band` |
| `minus_voice` | Gained_Original minus the ensemble voice track |
| `minus_voice2` | Gained_Original minus the second-quietest voice track |

Each candidate is scored by the Quality_Scorer for the `band` kind. The highest Leak_Score wins; a tie goes to the higher Kept_Score, then to the earlier name in the table, so the choice is deterministic. For a record that is not vocal, no candidate is made: the band is the `clean` mix (Gained, restored), so dust is the noise that restoration removed. That band is not scored against a threshold (it is the restored record, not a separation); it is published unscored like `clean`, with `quality.scored = false`, and the Side gets the note `band-is-clean-record`.

### Voice ensemble

Four voice tracks go in: two vocal models (ep_317 and revive v3e) and the Gained_Original minus each of two instrumental models (Resurrection and fv7z). STFT with `n_fft` 4096, hop 1024 and a Hann window, at 48 kHz. In each cell the combiner keeps the quietest of the four, with its own phase (`ensemble_band.py`, rank 0). Where one model's magnitude is at least 20 dB below the median of the other three, it keeps the second quietest instead (rank 1). The 20 dB rule applies per cell. `minus_voice2` uses rank 1 in every cell.

### Quality_Scorer

Taken from `audit_bands.py` and `listener_floor.py`. It works on the Gained_Original and a Stem, both 48 kHz mono.

1. **Sung frames.** Cut the record into 0.5 s frames. Each listener splits the Gained_Original into `vocals` and `no_vocals`. A frame is "loud" for a listener when its `vocals` RMS is within 25 dB of that listener's 90th-percentile frame level. A frame is sung when at least two of the three listeners call it loud. If there are no sung frames (an instrumental), use the frames where the Stem itself is within 25 dB of its own 90th-percentile level.
2. **Listeners.** `htdemucs_ft` and `htdemucs_6s` through the demucs package with `--two-stems vocals`; Kim's Mel-Band RoFormer through audio-separator. Each splits the Stem into `vocals` and `no_vocals`. Models run in eval mode with float32, no shifts and no random input.
3. **Leak per listener.** Over the sung frames, `share_db = 20·log10(rms(unwanted) / rms(stem))`, where `unwanted` is the listener's `no_vocals` for a `voice` Stem and its `vocals` for a `band` or Instrument_Stem. `leak_db = -share_db`.
4. **Kept per listener (voice only).** `kept = rms(listener vocals of the Stem) / rms(listener vocals of the Gained_Original)` over the sung frames, clamped to 0 to 1.
5. **Median.** `Leak_Score` and `Kept_Score` are the medians of the three listener values. If any listener raises, there is no median and the Stem is withheld with `score-unavailable`.

The threshold decision is the pure function `decide_quality(kind, scores, thresholds) -> Decision`. A score equal to its Threshold passes. Reasons are listed `leak-below-threshold` first, then `kept-below-threshold`. `clean` and `dust` return `Decision(scored=False, publish=True)` without calling a listener. So does `band` when the caller passes `vocal=False` (`decide_quality(kind, scores, thresholds, *, vocal=True)`); for a vocal Side `band` is scored as before. Instrument kinds are scored whether or not the Side is vocal.

### Tempo, key and loops (`tempo.py`)

From `tempo_survey.py` and `beatlock.py`. Libraries: numpy, scipy and librosa (BSD or ISC). No GPL or LGPL package is imported.

- **Input.** The `band` file as written (or `clean` for a record that is not vocal), mixed to mono at 22.05 kHz.
- **Tempo.** Onset strength with hop 256. Global tempo from `librosa.feature.tempo(start_bpm=110)`, folded into 70 to 180. Beats from `librosa.beat.beat_track(bpm=tempo, tightness=30, units="time")`. Then the `clean` pass of `beatlock.py`: fill a beat the tracker skipped (a gap over 1.6 times the recent median), drop a doubled one (a gap under 0.6 times it), and smooth with a Savitzky-Golay filter of window 9 and order 2. Round each beat to 0.001 s. Drop any beat that is not strictly greater than the one before it, or that lies beyond the Side's duration. Fewer than two beats, more than 20,000 beats, or a `medianBpm` outside (0, 400] means no tempo map. `medianBpm` is the median of `60 / diff(beats)`, rounded to 0.01.
- **Key.** `librosa.estimate_tuning` gives the offset from A440 in cents, folded into -50 to +50 and rounded. Chroma from a CQT with that tuning, correlated with the Krumhansl-Schmuckler major and minor profiles, gives the tonic and mode. The text is `<tonic> <mode> <+|-><cents>c`, for example `F# major -8c`, matching `^[A-G]#? (major|minor) [+-]\d{1,2}c$`. If chroma is flat (energy under a floor) there is no key.
- **Loops.** With `B` = `beatsPerBar`, find the downbeat phase `p` in `0..B-1` whose beats carry the highest mean low-band onset strength (the kick test in `beatlock.py`). Candidate loops start on beat index `p + B·j` and span `n = B·k` beats for `k` from 1 to 8, with `start + n <= len(beats) - 1`. Score a candidate by the mean band-stem RMS over its span, favouring `k = 4`, then 2, 8, 1, 3, 5, 6, 7. Keep up to three loops, best first. The loop is stored as two beat markers (`startSec = beats[i]`, `endSec = beats[i + n]`), so the points are beat markers by construction.
- **Notes.** No tempo map: `no-tempo-map`, with no loops either. A tempo map but no loop that fits: `no-loop-points`. No key: `no-key`. None of these fails the Side.

### Catalog change (`src/catalog/`)

The change is in `manifest.ts`, `policy.ts` (where the Stem row is built from the file), `types.ts` (type only) and `publisher.ts`. No file under `src/rights/` or `tests/rights/` is touched. No migration: `migrations/0001_catalog.sql` already has `duration_sec`, `tempo_map_json`, `musical_key` and `loop_points_json`.

**`manifest.ts`.**

- Add `MANIFEST_OPTIONAL_KEYS = ["tempoMap", "musicalKey", "loopPoints", "durationSec"] as const`. `ManifestFile` gains optional `tempoMap?: {medianBpm: number; beats: number[]}`, `musicalKey?: string`, `loopPoints?: {startSec: number; endSec: number}[]`, `durationSec?: number`.
- Replace the check `keys.length !== 13` with: every one of the 13 required keys is present, and every other key is one of the four optional keys. Any other extra key gives `bad-file-field`.
- For each optional key that is present (including present with value `null`), validate it. `null` is invalid. Bounds:

| Field | Rule |
| --- | --- |
| `tempoMap` | plain object with exactly `medianBpm` and `beats`; `medianBpm` finite, `> 0`, `<= 400`; `beats` array of 2 to 20,000 finite numbers, each `>= 0`, strictly increasing |
| `musicalKey` | string of 1 to 64 characters that is not only whitespace |
| `loopPoints` | array of 1 to 16 plain objects with exactly `startSec` and `endSec`, finite, `0 <= startSec < endSec` |
| `durationSec` | finite number, `> 0`, `<= 3600` |

- A bad optional field returns `bad-file-field`; the Publisher already skips that file and goes on.

**`policy.ts`.** `decidePublish` copies the four optional values to the Stem row it returns (`StemRow` gains optional `tempoMapJson?: string`, `musicalKey?: string`, `loopPointsJson?: string`; `durationSec` already exists and is set from the file when present). `tempoMapJson` is `JSON.stringify({ medianBpm, beats })`, so the text begins `{"medianBpm":` followed by the number. (`JSON.stringify` writes no space; the reader in `src/worker/routes/tempo.ts` uses `JSON.parse`, so the space does not matter. Tests check the prefix `{"medianBpm":`.) `loopPointsJson` is `JSON.stringify(loopPoints)`.

**`publisher.ts`.** The upsert writes the four columns and keeps stored values when the file has none:

```sql
INSERT INTO stems (..., status, duration_sec, tempo_map_json, musical_key, loop_points_json)
VALUES (..., ?, ?, ?, ?, ?)
ON CONFLICT(side_id, kind, format) DO UPDATE SET
  ...,                        -- existing assignments
  duration_sec     = COALESCE(excluded.duration_sec,     stems.duration_sec),
  tempo_map_json   = COALESCE(excluded.tempo_map_json,   stems.tempo_map_json),
  musical_key      = COALESCE(excluded.musical_key,      stems.musical_key),
  loop_points_json = COALESCE(excluded.loop_points_json, stems.loop_points_json)
```

A file without an optional field binds `NULL` for it, so a new row gets `NULL` and an existing row keeps its value (R16.8). The same-row test (`rowSame`) also compares each optional value that the file carries against the stored column read from the raw row (`existingRow["tempo_map_json"]` and so on; `decodeStem` stays as it is). With an identical manifest nothing is written (R16.9). With the same audio SHA-256 and different optional values, `bytesStored` is true so there is no R2 `put`, `rowSame` is false so the upsert runs (R16.10). The change writes to the local D1 and R2 only; tests use the in-memory ports.

**Amendment to catalog-api, R6.1.** "Each manifest file lists exactly 13 fields" becomes "each manifest file lists the 13 required fields and may list `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`; any other field is refused." The existing test that expects a 14th key to be refused still passes with a key that is not one of the four.

### Data flow per step

1. **Take the lock** (`lock.py`). Argument errors exit 3 before this step. Exclusive create; a live lock exits 2 with no report.
2. **Settings** (`settings.py`). First path from `--settings`, `GRAMOPHANTOM_PIPELINE_SETTINGS`, then the default path of Requirement 2. No fallback after a failed read. Any invalid key exits 3 (a report is still written, with `stopped.error = "settings-invalid"`).
3. **GPU check.** `torch.cuda.is_available()`; false means `stopped.error = "gpu-unavailable"` and exit 3. Torch is imported only here, after Settings.
4. **Temp cleanup.** Delete `*.tmp-*` files under `pipeline/work/`, `pipeline/review/` and `pipeline/runs/`.
5. **Queue.** `catalog_runner.queue()`. Failure stops the run (`queue-failed`), exit 1. Then `queue_io.read()`; a bad file stops the run, exit 1.
6. **Content screen.** For each Pending_Vocal_Side not yet screened for its current Original SHA-256: check the Original, isolate the voice with the same four-model ensemble, transcribe voice and record with Whisper large-v3 (offline), match against the Term_List, write the Screen_File atomically after each Side.
7. **Separation.** For each Separation_Side (and each Side with unfinished Side_State): check the Original; decode and compute the Shared_Gain; voice; band; instruments (a Sam_Worker failure withholds the instrument Stems with `sam-worker-failed`, leaves this step not done, and the Side carries on); `clean` (restored); export WAV and MP3; dust from the files read back; score; correlation check; tempo, key, loops; copy withheld Stems to the Review_Folder. Each finished step is written to the Side_State.
8. **Decisions.** `decisions.py` reads `pipeline/review/decisions.json` and updates Side_State.
9. **Manifest.** `manifest_out.py` builds the manifest from the Side_State on disk and writes `pipeline/runs/<date>/manifest.json` (or `manifest_00N.json` with the report's sequence number) atomically. No file means no manifest and no publish.
10. **Publish.** Verify each file's SHA-256 again, then run `catalog:publish`. Exit 0 marks the listed Sides confirmed. Non-zero leaves them unconfirmed and records the refused files.
11. **Report, release.** `report.py` writes the report atomically, then the lock is deleted if it still holds this `pid`. Exit code per Requirement 1, criterion 12.

### Publisher output

The Catalog_Runner reads the child's standard output and standard error as UTF-8 text and applies these patterns line by line:

| Pattern | Meaning |
| --- | --- |
| `^Published (\d+) file\(s\), refused (\d+)\.$` | accepted count and refused count |
| `^refused (\S+) (\S+): (\S+)$` | one refused file: side id, kind, reason |
| `^manifest refused: (\S+)$` | the whole manifest was refused |

Side ids match `^[a-z0-9][a-z0-9-]{0,99}$` and kinds contain no space, so `\S+` is exact. If exit is 0 and the summary line is missing, `accepted` is the number of files in the manifest. If exit is non-zero and no pattern matched, the Report_File lists `publish.refused = []` and `publish.manifestRefused = "unparsed-output"`. By Requirement 13, criterion 9, a non-zero exit leaves every listed Side unconfirmed even if only some files were refused; the next run lists them again, and the Publisher's idempotence leaves already-stored files unchanged.

### Work_Folder, Review_Folder and Side_State

```
pipeline/work/<side id>/
├── state.json                 # Side_State
├── clean.wav  clean.mp3
├── dust.wav   dust.mp3
├── voice.wav  voice.mp3       # vocal Sides only
├── band.wav   band.mp3
├── instrument-<name>.wav  instrument-<name>.mp3
└── _tmp/                      # decoded and intermediate audio; may be deleted any time
pipeline/review/
├── decisions.json             # written by a person
├── screen.json                # written by the Content_Screen
└── <side id>/
    ├── <kind>.wav  <kind>.mp3 # copies of withheld Stems
    └── <kind>.review.json     # side, kind, reasons, leakDb, keptScore
pipeline/runs/<UTC date>/
├── report.json  report_002.json ...
└── manifest.json  manifest_002.json ...
```

All temporary files are named `<final name>.tmp-<pid>` in the same folder, written, flushed, then moved with `os.replace`. `_tmp/` is not covered by that rule and is always safe to delete.

## Components and Interfaces

| Module | Public interface | Notes |
| --- | --- | --- |
| `night.py` | `main(argv) -> int` | Arguments: `--remote`, `--settings <path>`. Any other argument gives exit 3 (argparse's own exit code 2 is overridden, because 2 means a live lock). |
| `lock.py` | `acquire(path, pid_running=...) -> LockResult`, `release(path, pid)` | `LockResult` is `Taken(replaced_pid, replaced)` or `Blocked`. `pid_running` is injectable for tests. |
| `settings.py` | `load(path_or_none) -> Settings` raises `SettingsError(keys)` | One message per bad key, key name only. |
| `catalog_runner.py` | `Runner.queue()`, `Runner.publish(manifest_path) -> PublishResult` | Takes a `run_process(args, cwd, timeout)` callable, so tests inject a fake. Never uses a shell. |
| `queue_io.py` | `read(path) -> Queue` raises `QueueError(code)` | |
| `originals.py` | `OriginalsManifest.load(path)`, `.find(side) -> Original`, `verify(original)` | Errors are the Requirement 5 error names. |
| `store.py` | `atomic_write(path, bytes)`, `SideState.load/save`, `cleanup_temp(roots)` | |
| `chunks.py` | `plan(n_samples, rate, chunk_sec, xfade_sec)`, `generate(draw, plan, floors, retry_limit) -> ChunkedResult`, `is_near_silent(chunk, input_span, floors)` | Pure. |
| `scorer.py` | `Scorer.score(kind, gained, stem) -> Scores`, `decide_quality(kind, scores, thresholds) -> Decision` | `decide_quality` is pure. |
| `tempo.py` | `analyse(band, rate, beats_per_bar, duration) -> TempoResult`, `choose_loops(beats, beats_per_bar, strength) -> list[Loop]` | `choose_loops` is pure. |
| `restore.py` | `restore(x, rate, settings=None) -> (ndarray, dict)` | Pure and deterministic; the returned dict is the `settings.restore` object of the `clean` file. |
| `mixes.py` | `shared_gain(x) -> float`, `write_stems(...)`, `dust(gained, written_files)` | |
| `screen.py` | `ContentScreen(transcriber, terms).run(side) -> ScreenEntry` | `Transcriber` is a Protocol; the real one is Whisper large-v3 offline. |
| `decisions.py` | `read(path) -> Decisions`, `apply(decisions, states) -> Outcome` | |
| `manifest_out.py` | `build(states) -> dict`, `write(dict, path)` | |
| `report.py` | `Report` dataclass, `next_path(folder)`, `write(report, folder)` | |

### Shared gain and mixes

`shared_gain = -1.0 - peak_dbfs(decoded)` where `decoded` is the Original at 48 kHz mono float32. Every file of the Side is multiplied by the same `10 ** (gain/20)`. No Stem is normalized. WAVs are 24-bit PCM written with `soundfile`; MP3s are made by ffmpeg (`libmp3lame`, 160 kbps, mono) from the written WAV. Tags (artist, title, date, credit to the Discography of American Historical Recordings) go in through `soundfile` for WAV (INFO chunk) and ffmpeg `-metadata` for MP3.

`clean` is the Gained_Original after a conservative restore, `pipeline/restore.py` (numpy and scipy only), `restore(x, rate, settings) -> (y, used_settings)`, deterministic, same length as the input, and a pure function of its input:

1. **Declick.** High-pass the signal (Butterworth, 2 kHz, order 4, zero-phase). Take the absolute value and compare it with its running median (window 31 samples at 48 kHz). A sample is an impulse when it exceeds `click_k` (default 8) times the running median plus a floor of `click_floor` (default 1e-4). Dilate each detected run by `click_pad` (default 8 samples) and refuse any run longer than `click_max` (default 96 samples, 2 ms), which is music and not a click. Repair each accepted run in the original (not the high-passed) signal by cubic-spline interpolation across the gap from 16 good samples either side (linear when the neighbours are fewer).
2. **Denoise.** STFT (`n_fft` 2048, hop 512, Hann). Noise profile: the per-bin median magnitude of the quietest 10 percent of frames by RMS, at least 8 frames. Per cell, gain `g = clip(1 - alpha * noise / mag, g_min, 1)` with `alpha` 1.5 and `g_min = 10 ** (-max_reduction_db / 20)`, where `max_reduction_db` is 10 and caps the reduction at about 10 dB. Smooth the gain mask with a 3-frame by 5-bin uniform filter (time and frequency) before applying it, so isolated cells do not flicker and the result does not warble. Inverse STFT with overlap-add, trimmed to the input length. A clip shorter than one window skips the denoise and records `denoise: "skipped-short"`.
3. **Settings recorded.** The `settings` object of the `clean` file holds `restore: {version: 1, declick: {highpassHz, order, medianWindow, clickK, clickFloor, clickPad, clickMax, clicksRepaired}, denoise: {nFft, hop, window, profileFraction, profileFramesUsed, alpha, maxReductionDb, smoothFrames, smoothBins}}` as well as `sharedGainDb`. These keys are fixed by `restore.py`'s defaults, not by the Settings_File.
4. **Gain and P8.** The restore runs on the Gained_Original, so `clean` already carries the Shared_Gain, which is computed from the unrestored Original's peak; the restore never changes the gain of the Side's other files, and no file is normalized on its own. `night.py` passes `restore.restore` as the default restore step in place of the earlier pass-through. `dust` below is unchanged by the restore: it is still the Gained_Original minus the `voice` and `band` files, so P8 holds without reference to `clean`. For a Side that is not vocal, `band` is a copy of the restored record, and `dust` is the Gained_Original minus that band, which is the noise and clicks the restore removed.

`dust = gained - read_back(voice.wav) - read_back(band.wav)`, or `gained - read_back(band.wav)` for a Side that is not vocal, written as a 24-bit WAV. Because voice and band are read back after 24-bit quantization, their quantization error lands in dust, and the three files sum to the Gained_Original within the error of dust's own quantization, far under -90 dB.

### Personnel to instrument kinds (`personnel.py`)

Match each personnel string with `\(instrumentalist\s*:\s*([^)]+)\)`. Entries with no match (vocalists, groups, leaders) are ignored, and so is any text after the closing bracket. The captured name is trimmed, lowercased, and non-alphanumeric runs become one hyphen: `tenor saxophone` gives `instrument-tenor-saxophone`. Duplicates merge (the same instrument for two players is one request). The prompt sent to SAM Audio is the lowercase instrument name with spaces. A name that does not match `^[a-z0-9]+(-[a-z0-9]+)*$` after this, or is longer than 40 characters, is skipped.

### Content screen details

The voice track comes from the same four-model ensemble. Whisper large-v3 is loaded through `transformers` with `local_files_only=True` and `HF_HUB_OFFLINE=1`, generation settings from `asr_transcribe.py` (language `en`, temperature fallback ladder, `no_speech_threshold` 0.6). Each clip, the voice track and the whole record, is transcribed sequentially as one long-form pass, as the transformers documentation recommends for accuracy: the whole clip goes in with `return_timestamps=True` and `chunk_length_s` is not set, and the segments the pass returns supply the times below. A term matches when it appears as a whole word, ignoring case, in a segment: the pattern is `(?<![\w'])<escaped term with spaces as \s+>(?![\w'])`. The match's time is the segment's start and end rounded to 0.1 s. Transcript text is held in memory only and never written.

## Data Models

Every JSON file below is UTF-8, written with two-space indent, keys in the order shown, and a final newline. Examples use placeholders only. Path strings in examples are placeholders, not real paths. "Outcome" in the reader tables names either an exit code from Requirement 1 or an entry in the Report_File.

Exit codes: **0** success, **1** publisher or queue failure (or any failure after the lock), **2** a live lock blocks the run (no report), **3** Settings, GPU, lock-file I/O or argument error.

### 1. Queue_File: `pipeline/queue.json`

- **Format name:** `gramophantom-queue/1`
- **Writer:** the catalog's `catalog:queue` script (`src/catalog/queue.ts` `renderQueue`, via `src/catalog/cli/queue.ts`). It writes no timestamp, so unchanged data gives identical bytes. The writer rebuilds every object so key order is fixed as shown.
- **Reader:** `pipeline/queue_io.py`, once per Night_Run, after `catalog:queue` succeeded.

| Field | Type | Required (writer) | Notes |
| --- | --- | --- | --- |
| `format` | string, exactly `gramophantom-queue/1` | yes | |
| `separate` | array of Separate entries | yes | sorted by `side` |
| `transcripts` | array of Transcript entries | yes | sorted by `side` |

Separate entry:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `side` | string, `^[a-z0-9][a-z0-9-]{0,99}$` | yes | |
| `credit` | string | yes | |
| `sourceUrl` | string or `null` | yes | |
| `originalKey` | string or `null` | yes | R2 key of the published original, WAV preferred over MP3 |

Transcript entry: the four Separate fields, then `purpose` (string, exactly `content-screen`, required).

The reader needs only `format`, the two arrays and each entry's `side`. It reads `sourceUrl` only for logging. Extra keys are ignored.

```json
{
  "format": "gramophantom-queue/1",
  "separate": [
    {
      "side": "example-1000-a",
      "credit": "Example Artist. Song by Example Composer.",
      "sourceUrl": "https://example.invalid/matrix/0000",
      "originalKey": "example-1000-a/original.mp3"
    }
  ],
  "transcripts": [
    {
      "side": "example-1001-b",
      "credit": "Example Artist.",
      "sourceUrl": null,
      "originalKey": null,
      "purpose": "content-screen"
    }
  ]
}
```

| Reader case | Outcome |
| --- | --- |
| File missing | Report_File `stopped.error = "queue-missing"`, exit 1 |
| Not valid JSON | `stopped.error = "queue-invalid-json"`, exit 1 |
| `format` is not `gramophantom-queue/1` | `stopped.error = "queue-unknown-format"`, exit 1 |
| `separate` or `transcripts` missing or not an array, or an entry has no valid `side` | `stopped.error = "queue-invalid"`, exit 1 |

A side listed twice in one list is processed once. A side in `separate` that is not in the Catalog_File fails with `side-not-in-catalog`.

### 2. Pipeline_Manifest: `gramophantom-manifest/1`

- **Writer:** `pipeline/manifest_out.py`, to `pipeline/runs/<date>/manifest.json` (later runs of the day: `manifest_002.json` and so on, using the sequence number of that run's report).
- **Readers:** the Publisher (`src/catalog/manifest.ts` `parseManifest` and `parseManifestFile`), and, for the Originals_Manifest, `pipeline/originals.py`.

Top level: `format` (string `gramophantom-manifest/1`, required), `files` (array, required). Files are ordered by `side`, then `kind`, then `format`.

Each file object has the 13 required fields, in this order, then the optional fields in the order shown:

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `side` | string | yes | `^[a-z0-9][a-z0-9-]{0,99}$` |
| `kind` | string | yes | `original`, `clean`, `dust`, `voice`, `band`, or `instrument-<name>` (`<name>` lowercase letters and digits, hyphens between words, 1 to 40 characters). The pipeline never writes `original`. |
| `format` | string | yes | `wav` or `mp3` |
| `path` | string | yes | non-empty; relative to the repo root; for a withheld Stem, its copy in `pipeline/review/<side>/` |
| `sha256` | string | yes | 64 lowercase hex digits, computed from the file as written |
| `bytes` | integer | yes | `>= 0`, file size as written |
| `kbps` | integer or `null` | yes | `160` for MP3, `null` for WAV |
| `sourceUrl` | string | yes | non-empty; the Original's source URL from the Originals_Manifest |
| `model` | string or `null` | yes | required in practice for `published` files (the Policy refuses `missing-model`) |
| `version` | string or `null` | yes | required in practice for `published` files (`missing-version`) |
| `settings` | object | yes | what made the file; the same object on the WAV and the MP3 of a Stem |
| `quality` | object | yes | never `null` for the pipeline's kinds; see below |
| `status` | string | yes | `published` or `withheld` |
| `tempoMap` | object | no | `{medianBpm, beats}`; `medianBpm` finite, `> 0`, `<= 400`; `beats` 2 to 20,000 finite numbers, each `>= 0`, strictly increasing (seconds) |
| `musicalKey` | string | no | 1 to 64 characters, not only whitespace |
| `loopPoints` | array of `{startSec, endSec}` | no | 1 to 16 objects, finite, `0 <= startSec < endSec` |
| `durationSec` | number | no | finite, `> 0`, `<= 3600` |

An optional field is either absent or valid. The Pipeline never writes `null` for one: the Publisher refuses it with `bad-file-field`.

`quality` for a scored kind: `{"scored": true, "leakDb": n, "keptScore": n or null, "listeners": {"htdemucs_ft": {"leakDb": n, "keptScore": n or null}, "htdemucs_6s": {...}, "kim": {...}}, "thresholds": {"leakDb": n, "keptScore": n or null}, "reasons": [strings]}`. `keptScore` is `null` for `band` and instrument kinds, which have no Kept_Score Threshold. `reasons` is empty for a published Stem. For `clean` and `dust` (unscored): `{"scored": false, "reasons": []}`.

`model` and `version` per kind: `voice` is `gramophantom-voice-ensemble` / `1`; `band` is `gramophantom-band-<candidate name>` / `1`; instruments are `sam-audio-large` / the first 12 hex digits of the checkpoint SHA-256 in `models.json`; `clean` is `gramophantom-clean` / `1`; `dust` is `gramophantom-dust-residual` / `1`. `settings` lists every model with its `models.json` name and SHA-256 where models were used, the Shared_Gain in dB, and the parameters (STFT sizes, Chunk and crossfade lengths, Retry_Limit, draws used per Chunk for instruments).

One example, with a published file that carries all four optional fields and a withheld file that carries none:

```json
{
  "format": "gramophantom-manifest/1",
  "files": [
    {
      "side": "example-1000-a",
      "kind": "band",
      "format": "wav",
      "path": "pipeline/work/example-1000-a/band.wav",
      "sha256": "abababababababababababababababababababababababababababababababab",
      "bytes": 17280044,
      "kbps": null,
      "sourceUrl": "https://example.invalid/matrix/0000",
      "model": "gramophantom-band-ens_band",
      "version": "1",
      "settings": { "sharedGainDb": -3.2, "candidate": "ens_band", "models": [ { "name": "model-a", "sha256": "0000000000000000000000000000000000000000000000000000000000000000" } ] },
      "quality": {
        "scored": true,
        "leakDb": 34.5,
        "keptScore": null,
        "listeners": {
          "htdemucs_ft": { "leakDb": 36.1, "keptScore": null },
          "htdemucs_6s": { "leakDb": 34.5, "keptScore": null },
          "kim": { "leakDb": 31.0, "keptScore": null }
        },
        "thresholds": { "leakDb": 30, "keptScore": null },
        "reasons": []
      },
      "status": "published",
      "tempoMap": { "medianBpm": 112.4, "beats": [0.52, 1.05, 1.59, 2.13] },
      "musicalKey": "F# major -8c",
      "loopPoints": [ { "startSec": 0.52, "endSec": 2.13 } ],
      "durationSec": 180.001
    },
    {
      "side": "example-1000-a",
      "kind": "instrument-piano",
      "format": "wav",
      "path": "pipeline/review/example-1000-a/instrument-piano.wav",
      "sha256": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd",
      "bytes": 17280044,
      "kbps": null,
      "sourceUrl": "https://example.invalid/matrix/0000",
      "model": "sam-audio-large",
      "version": "ca55418b1d23",
      "settings": { "sharedGainDb": -3.2, "chunkSec": 20, "crossfadeSec": 2, "retryLimit": 4, "draws": [1, 5, 1] },
      "quality": {
        "scored": true,
        "leakDb": 24.8,
        "keptScore": null,
        "listeners": {
          "htdemucs_ft": { "leakDb": 25.0, "keptScore": null },
          "htdemucs_6s": { "leakDb": 24.8, "keptScore": null },
          "kim": { "leakDb": 22.2, "keptScore": null }
        },
        "thresholds": { "leakDb": 30, "keptScore": null },
        "reasons": ["leak-below-threshold"]
      },
      "status": "withheld"
    }
  ]
}
```

(The example is shortened: a real manifest also lists the MP3 of each Stem, and the `sha256` values above are placeholders.)

**Reader behaviour of the Publisher** (as built in `src/catalog/cli/publish.ts` and `publisher.ts`): a missing or unreadable manifest file prints `cannot read <path>` and exits 1; invalid JSON prints `... is not valid JSON` and exits 1; a `format` other than `gramophantom-manifest/1`, or `files` not an array, prints `manifest refused: bad-manifest` and exits 1; a file with a missing required field, an invalid optional field or an unknown extra key is skipped with `refused <side> <kind>: bad-file-field` and the others go on. On the pipeline side each of these becomes `publish.exitCode = 1` in the Report_File (with `publish.manifestRefused = "bad-manifest"` for the third case, and the refused file entries for the fourth) and Night_Run exit code 1.

**Originals_Manifest** (same format, written by the owner, read by `originals.py`). The reader keeps files with `kind = "original"` and uses `side`, `path`, `sha256` and `sourceUrl`; it ignores the other fields. A file that lacks one of those four fields is treated as not listed.

| Reader case (Originals_Manifest) | Outcome |
| --- | --- |
| File missing (the Settings path check, Requirement 2, criterion 4) | exit 3 |
| Not valid JSON | exit 3 |
| `format` is not `gramophantom-manifest/1` | exit 3 |
| Entry for a Side missing a required field, no entry, or two entries | Report_File `failed` entry for that Side with `original-not-listed` |

### 3. Decisions_File: `pipeline/review/decisions.json`

- **Format name:** `gramophantom-decisions/1`
- **Writer:** a person (the owner, or the Night Shift on the owner's behalf). The Pipeline never writes it.
- **Reader:** `pipeline/decisions.py`, at the decisions step.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string, exactly `gramophantom-decisions/1` | yes | |
| `decisions` | array | yes | may be empty |
| `decisions[].side` | string | yes | side id |
| `decisions[].stem` | string | yes | a Stem kind, for example `instrument-piano`; the decision covers its WAV and MP3 |
| `decisions[].decision` | string, `approve` or `reject` | yes | |
| `decisions[].note` | string | no | free text for the owner; never read |

```json
{
  "format": "gramophantom-decisions/1",
  "decisions": [
    { "side": "example-1000-a", "stem": "instrument-piano", "decision": "approve", "note": "sounds fine" },
    { "side": "example-1001-b", "stem": "voice", "decision": "reject" }
  ]
}
```

| Reader case | Outcome |
| --- | --- |
| File missing | no decisions, no problem recorded; the run continues (exit code unaffected) |
| Not valid JSON | no decision applied; `decisionProblems` entry with `reason = "decisions-file-invalid"` |
| `format` unknown | same entry, `decisions-file-invalid` |
| Required field missing or wrong type in the file or in any entry | whole file refused: `decisions-file-invalid` |

Per-decision problems (`unknown-side`, `unknown-stem`, `not-withheld`, `conflicting-decisions`) go to `decisionProblems` with the side and stem. Two identical decisions for one Stem are one decision. Applying the same file twice changes nothing.

### 4. Screen_File: `pipeline/review/screen.json`

- **Format name:** `gramophantom-screen/1`
- **Writer:** `pipeline/screen.py`, atomically, after each Side. No timestamp, so a second run on the same Original gives identical bytes.
- **Reader:** `screen.py` (to skip finished Sides), and the owner or the Night Shift (to rate records by ear).

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string, exactly `gramophantom-screen/1` | yes | |
| `entries` | array, sorted by `side` | yes | one entry per screened Side |
| `entries[].side` | string | yes | |
| `entries[].originalSha256` | string, 64 lowercase hex | yes | the Original this entry is for |
| `entries[].terms` | array | yes | empty when nothing matched |
| `entries[].terms[].category` | string | yes | the Term_List category, never the term |
| `entries[].terms[].startSec` | number | yes | rounded to 0.1 |
| `entries[].terms[].endSec` | number | yes | rounded to 0.1, `>= startSec` |
| `entries[].terms[].source` | string, `voice` or `record` | yes | which transcript matched |

Terms are sorted by `startSec`, then `category`, then `source`.

```json
{
  "format": "gramophantom-screen/1",
  "entries": [
    {
      "side": "example-1001-b",
      "originalSha256": "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef",
      "terms": [
        { "category": "category-x", "startSec": 46.0, "endSec": 46.8, "source": "voice" },
        { "category": "category-x", "startSec": 46.1, "endSec": 46.9, "source": "record" }
      ]
    },
    {
      "side": "example-1002-a",
      "originalSha256": "0101010101010101010101010101010101010101010101010101010101010101",
      "terms": []
    }
  ]
}
```

| Reader case | Outcome |
| --- | --- |
| File missing | treated as no entries; every Pending_Vocal_Side is screened; the new file is created |
| Not valid JSON | the file is left as it is; each Pending_Vocal_Side gets a `failed` entry `screen-failed` |
| `format` unknown | same: `screen-failed` for each Pending_Vocal_Side, file untouched |
| Required field missing in the file or in an entry | same: `screen-failed`, file untouched |

The Pipeline refuses to overwrite a file it cannot read, so a person's edits are never lost. A Side with an entry whose `originalSha256` matches is skipped; a different SHA-256 replaces the entry.

### 5. Term_List

- **Format name:** `gramophantom-terms/1`
- **Location:** outside the repo, path from Settings (`termList`). **Writer:** the owner. **Reader:** `screen.py`.

| Field | Type | Required |
| --- | --- | --- |
| `format` | string, exactly `gramophantom-terms/1` | yes |
| `terms` | array of `{term, category}` | yes |
| `terms[].term` | non-empty string, one or more words | yes |
| `terms[].category` | non-empty string | yes |

```json
{
  "format": "gramophantom-terms/1",
  "terms": [
    { "term": "term-a", "category": "category-x" },
    { "term": "term-b c", "category": "category-y" }
  ]
}
```

| Reader case | Outcome |
| --- | --- |
| File missing / not valid JSON / unknown `format` / required field missing | each Pending_Vocal_Side gets a `failed` entry with `term-list-invalid`; nothing written to the Screen_File |

Term text never reaches the Screen_File, the Report_File, a log line or a test.

### 6. Report_File: `pipeline/runs/<date>/report.json`

- **Format name:** `gramophantom-report/1`
- **`<date>`:** the UTC date on which the Night_Run started, `YYYY-MM-DD`.
- **Writer:** `pipeline/report.py`, atomically, before the lock is released. **Reader:** the Night Shift app.
- **Not written** when a live lock blocks the run (exit 2).

**Naming and the latest report.** The first report of a date is `report.json`. Later ones are `report_002.json`, `report_003.json` and so on, with the sequence number zero-padded to at least three digits. The character `_` sorts after `.`, so `report.json` sorts before `report_002.json`, and zero padding keeps `report_009.json` before `report_010.json`. (A scheme such as `report-2.json` fails: `-` sorts before `.`, so `report-2.json` would sort before `report.json`; and without padding `report-10.json` sorts before `report-2.json`.) The writer picks the smallest sequence number whose file does not exist; the lock guarantees one writer at a time. The manifest of the run uses the same sequence number.

**Finding the latest.** List the folders of `pipeline/runs/` whose names match `^\d{4}-\d{2}-\d{2}$`, sort by name, and take the last one that contains a file matching `^report(_\d{3,})?\.json$`. In that folder, take the file with the greatest name (`report.json` is lowest; `report_NNN.json` sorts by its number). For more than 999 runs in a day, compare the numbers instead of the names. The `sequence` field inside the report repeats the number for a check.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string `gramophantom-report/1` | yes | |
| `sequence` | integer `>= 1` | yes | 1 for `report.json` |
| `startedAt` | string, UTC ISO 8601 | yes | |
| `endedAt` | string, UTC ISO 8601, `>= startedAt` | yes | |
| `remote` | boolean | yes | the Remote_Flag |
| `exitCode` | integer 0, 1 or 3 | yes | the code the process exits with (2 never appears) |
| `replacedStalePid` | integer or `null` | yes | the `pid` read from a replaced stale lock; `null` if none or unreadable |
| `staleLockReplaced` | boolean | yes | true when a stale lock was replaced, even if its `pid` could not be read |
| `stopped` | object or `null` | yes | `{error, detail}` when the run stopped early (`settings-invalid`, `gpu-unavailable`, `queue-failed`, `queue-missing`, `queue-invalid-json`, `queue-unknown-format`, `queue-invalid`); `detail` is a short string with no Settings value |
| `processed` | array of `{side, work}` | yes | `work` is `separate` or `screen` |
| `withheld` | array of `{side, stem, reason}` | yes | one entry per reason |
| `failed` | array of `{side, error, detail?}` | yes | `side` is a string; `detail` is at most 200 characters with paths removed |
| `notes` | array of `{side, note}` | yes | `note` is `no-tempo-map`, `no-loop-points`, `no-key`, `band-is-clean-record` or `publish-skipped-no-files`; `side` is `null` for the last |
| `decisionProblems` | array of `{side, stem, reason}` | yes | `side` and `stem` may be `null`; reasons: `unknown-side`, `unknown-stem`, `not-withheld`, `conflicting-decisions`, `decisions-file-invalid` |
| `decisionsApplied` | array of `{side, stem, decision}` | yes | |
| `publish` | object | yes | below |

`publish`: `ran` (boolean), `skipped` (boolean), `exitCode` (integer or `null`), `accepted` (integer), `refused` (array of `{side, kind, reason}`), `manifestRefused` (string or `null`), `manifest` (string, path relative to the repo, or `null`). Every list is always present, empty when there is nothing to report. The report holds no screened term, no transcript text, no Settings value and no absolute path.

```json
{
  "format": "gramophantom-report/1",
  "sequence": 1,
  "startedAt": "2027-01-02T03:00:00Z",
  "endedAt": "2027-01-02T05:41:12Z",
  "remote": false,
  "exitCode": 1,
  "replacedStalePid": 4242,
  "staleLockReplaced": true,
  "stopped": null,
  "processed": [ { "side": "example-1000-a", "work": "separate" }, { "side": "example-1001-b", "work": "screen" } ],
  "withheld": [ { "side": "example-1000-a", "stem": "instrument-piano", "reason": "leak-below-threshold" } ],
  "failed": [ { "side": "example-1003-a", "error": "original-checksum-mismatch" } ],
  "notes": [ { "side": "example-1000-a", "note": "no-loop-points" } ],
  "decisionProblems": [ { "side": "example-9999-a", "stem": "voice", "reason": "unknown-side" } ],
  "decisionsApplied": [],
  "publish": {
    "ran": true,
    "skipped": false,
    "exitCode": 1,
    "accepted": 6,
    "refused": [ { "side": "example-1000-a", "kind": "voice", "reason": "stem-withheld" } ],
    "manifestRefused": null,
    "manifest": "pipeline/runs/2027-01-02/manifest.json"
  }
}
```

The Night_Run exit code is 0 only if the Publisher exited 0 or was skipped for lack of files, and refused nothing; any other case that reaches the end is 1. If the report cannot be written, the error goes to standard error and an exit code that would have been 0 becomes 1.

The Pipeline never reads a Report_File, so this format has no reader-behaviour table. The Night Shift handles a missing or invalid report itself.

### 7. Lock_File: `pipeline/run.lock`

- **Format:** no format name. **Content:** `{"pid": <positive integer>, "started": "<UTC ISO 8601>"}`.
- **Writer and reader:** `pipeline/lock.py`. The Night Shift may read it to see whether a run is live.

| Field | Type | Required |
| --- | --- | --- |
| `pid` | integer `> 0` | yes |
| `started` | string, UTC ISO 8601 | yes |

```json
{ "pid": 4242, "started": "2027-01-02T03:00:00Z" }
```

**Creating it.** The Pipeline writes the content to `run.lock.tmp-<pid>`, then `os.link`s that file to `run.lock` (atomic on NTFS, and it fails if `run.lock` exists), then deletes the temporary name. So `run.lock` never exists with partial content, and two simultaneous runs cannot both succeed. The loser sees `FileExistsError`.

**Stale-lock rule** (Requirement 3, criterion 4; the glossary entry to be aligned). A Lock_File is stale when any of these is true: its `pid` is not a running process; the file is empty; the file is not valid JSON; the JSON has no positive integer `pid`. A missing `started` does not make it stale. Whether a pid runs is decided with Windows `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` and `GetExitCodeProcess` through `ctypes`: running when the exit code is `STILL_ACTIVE` (259), or when `OpenProcess` fails with `ERROR_ACCESS_DENIED`; not running when it fails with `ERROR_INVALID_PARAMETER`. No signal is ever sent (`os.kill(pid, 0)` ends the process on Windows). A reused pid looks live; the owner removes such a lock by hand, and the exit code 2 message says which pid holds it.

**Replacing it.** Rename `run.lock` to `run.lock.stale-<own pid>` (only one process can win this move), read the pid from the moved file, delete it, then create the lock as above. A loser of the race gets `FileNotFoundError` on the move, tries the create, and finds a live lock: exit 2.

| Reader case | Outcome |
| --- | --- |
| File missing | take the lock; `replacedStalePid = null`, `staleLockReplaced = false` |
| Not valid JSON, or empty | stale: replace, `staleLockReplaced = true`, `replacedStalePid = null` (Report_File) |
| Format name unknown | not applicable: there is no format name; extra keys are ignored |
| `pid` missing, not an integer, or not positive | stale: replace, `staleLockReplaced = true`, `replacedStalePid = null` |
| `pid` is a running process | exit 2, no report, lock untouched |
| Filesystem error other than the create conflict | exit 3 |

At the end of a run the lock is deleted only if it still holds this process's `pid`.

### 8. Sam_Worker request and reply

The Pipeline starts one worker per Side with instrument requests, writes one JSON document to its standard input and closes it, then reads one JSON document from standard output. Audio travels in files, not in the JSON.

**Request**, format `gramophantom-sam-request/1`, writer `sam_client.py`, reader `sam_worker.py`:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string | yes | exactly `gramophantom-sam-request/1` |
| `modelDir` | string | yes | folder that holds `sam-audio-large`; the worker checks SHA-256s against `models.json` itself |
| `side` | string | yes | the Side id, `^[a-z0-9][a-z0-9-]{0,99}$`; the worker uses it only to seed each draw (`draw_seed`) |
| `bandPath` | string | yes | the band, 48 kHz mono float32 WAV, in `_tmp/` (never the Original) |
| `outDir` | string | yes | where to write `<kind>.f32.wav` for each result |
| `chunkSec` | number | yes | from Settings |
| `crossfadeSec` | number | yes | from Settings |
| `retryLimit` | integer | yes | from Settings |
| `silenceFloorDb` | number | yes | from Settings |
| `activityFloorDb` | number | yes | from Settings |
| `instruments` | array of `{kind, prompt}` | yes | one per distinct instrument; `kind` as in the manifest, `prompt` the lowercase name |

```json
{
  "format": "gramophantom-sam-request/1",
  "modelDir": "placeholder/models",
  "side": "example-1000-a",
  "bandPath": "pipeline/work/example-1000-a/_tmp/band.f32.wav",
  "outDir": "pipeline/work/example-1000-a/_tmp",
  "chunkSec": 20,
  "crossfadeSec": 2,
  "retryLimit": 4,
  "silenceFloorDb": -60,
  "activityFloorDb": -50,
  "instruments": [ { "kind": "instrument-piano", "prompt": "piano" } ]
}
```

**Reply**, format `gramophantom-sam-reply/1`, exit code 0 on success:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string | yes | exactly `gramophantom-sam-reply/1` |
| `ok` | boolean | yes | `true` |
| `model` | string | yes | `sam-audio-large` |
| `version` | string | yes | first 12 hex digits of the checkpoint SHA-256 |
| `results` | array | yes | one per request instrument, same order |
| `results[].kind` | string | yes | |
| `results[].status` | string | yes | `ok` or `silent-chunk` |
| `results[].path` | string | yes | the generated float32 WAV (written even for `silent-chunk`, for the review copy) |
| `results[].draws` | array of integers | yes | draws used per Chunk, each from 1 to `retryLimit + 1` |

```json
{
  "format": "gramophantom-sam-reply/1",
  "ok": true,
  "model": "sam-audio-large",
  "version": "ca55418b1d23",
  "results": [
    { "kind": "instrument-piano", "status": "ok", "path": "pipeline/work/example-1000-a/_tmp/instrument-piano.f32.wav", "draws": [1, 2, 1] }
  ]
}
```

**Failure reply**, exit code 1, written when the worker catches an error before or during generation:

```json
{ "format": "gramophantom-sam-reply/1", "ok": false, "code": "model-missing", "error": "first line of the error" }
```

`code` is `model-missing`, `model-checksum-mismatch`, `cuda-error` or `worker-error`; `error` is the first line only.

| Reader case (`sam_client.py`) | Outcome |
| --- | --- |
| Worker exits non-zero (with or without a failure reply) | Report_File `failed` entry `{side, error: "sam-worker-failed", detail: "exit <code>: <first error line>"}`, and one `withheld` entry `{side, stem: <instrument kind>, reason: "sam-worker-failed"}` per requested instrument; the Side's `instruments` step is not marked done and its instrument Stems are recorded `withheld` with no files and not confirmed, so the next run retries them; the Side's other Stems still publish |
| Worker runs longer than `samTimeoutSec` (killed) | same entry with `detail: "timeout"` |
| Standard output empty or not valid JSON | same entry, `detail: "exit <code>: bad-reply"` |
| `format` unknown or required field missing | same entry, `detail: "exit <code>: bad-reply"` |

The same Report_File entry is used for each case because the Pipeline's response is the same for all of them. A reply with `ok: true` is checked for one result per request instrument; a missing one is `bad-reply`.

### 9. Settings_File

- **Default path:** the one in Requirement 2, criterion 1, used last. **Writer:** the owner, once, from the starting values below (outside git). **Reader:** `pipeline/settings.py`.
- **Format name:** none. Unknown extra keys are ignored.
- **All keys are required.** Defaults in the table are the starting values written into a new file, not values the reader fills in.
- A path key must be a string that names an existing path. A missing, wrongly typed or out-of-range key stops the run with one message per key on standard error that names the key and never the value.

| Key | Type | Allowed range | Starting value |
| --- | --- | --- | --- |
| `weightsFolder` | path string | existing folder | this machine's value |
| `originalsManifest` | path string | existing file | this machine's value |
| `termList` | path string | existing file | this machine's value |
| `catalogFile` | path string | existing file (read only for `vocal` and `personnel`) | this machine's value |
| `npmPath` | path string | existing file (full path to `npm.cmd`) | this machine's value |
| `ffmpegPath` | path string | existing file | this machine's value |
| `samPython` | path string | existing file (interpreter of `pipeline/.venv-sam`) | this machine's value |
| `retryLimit` | integer | 0 to 20 | `4` |
| `queueTimeoutSec` | number | `> 0` | `600` |
| `samTimeoutSec` | number | `> 0` | `5400` |
| `beatsPerBar` | integer | `>= 1` | `4` |
| `silenceFloorDb` | number | `<= 0` | `-60` |
| `activityFloorDb` | number | `<= 0` | `-50` |
| `chunkSec` | number | 5 to 60 | `20` |
| `crossfadeSec` | number | `> 0` and `< chunkSec / 2` | `2` |
| `correlationLimit` | number | `> 0` and `<= 1` | `0.8` |
| `thresholds.voice.leakDb` | number | 0 to 120 | `40` |
| `thresholds.voice.keptScore` | number | `> 0` and `<= 1` | `0.90` |
| `thresholds.band.leakDb` | number | 0 to 120 | `30` |
| `thresholds.instrument.leakDb` | number | 0 to 120 | `30` |

The Sam_Worker default of 5400 seconds covers one worker process that generates every instrument of one Side (up to about six instruments of about three minutes each, each Chunk drawn up to five times). The floors are RMS levels in dBFS on the Gained audio: -60 dB is about 40 dB under a typical record level, which matches the "more than 40 dB under the chunk" test in `stem-test\run_sam.py`. Both are retuned by ear.

```json
{
  "weightsFolder": "placeholder/models",
  "originalsManifest": "placeholder/originals-manifest.json",
  "termList": "placeholder/terms.json",
  "catalogFile": "data/catalog/launch-catalog.json",
  "npmPath": "placeholder/npm.cmd",
  "ffmpegPath": "placeholder/ffmpeg.exe",
  "samPython": "pipeline/.venv-sam/Scripts/python.exe",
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
    "voice": { "leakDb": 40, "keptScore": 0.9 },
    "band": { "leakDb": 30 },
    "instrument": { "leakDb": 30 }
  }
}
```

| Reader case | Outcome |
| --- | --- |
| File missing at the chosen path | exit 3 (no fallback to a later path) |
| Not valid JSON | exit 3 |
| Format name unknown | not applicable: no format name |
| Required key missing, wrong type, out of range, or a path that does not exist | exit 3, one message per key on standard error |

The Settings_File is never copied into `pipeline/runs/` or `pipeline/review/`.

### 10. Catalog_File fields read by the Pipeline

`data/catalog/launch-catalog.json` (`gramophantom-catalog/1`) is read only for `discs[].sides[].id`, `vocal` and `personnel`. Missing or invalid JSON, or an unknown `format`: the run stops with `stopped.error = "catalog-file-invalid"` and exit 3 (it is a Settings path). A side that is not in it fails with `side-not-in-catalog`.

### 11. Side_State: `pipeline/work/<side id>/state.json`

- **Format name:** `gramophantom-side-state/1`. **Writer and reader:** `store.py`. Not for the Night Shift.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `format` | string | yes | |
| `side` | string | yes | |
| `original` | `{sha256, sourceUrl}` | yes | from the Originals_Manifest |
| `sharedGainDb` | number | after the `gain` step | |
| `durationSec` | number | after the `decode` step | |
| `steps` | object | yes | one key per step (`decode`, `voice`, `band`, `instruments`, `mixes`, `export`, `score`, `tempo`); each `{done: boolean, outputs: {<relative path>: <sha256>}}` |
| `stems` | object keyed by kind | yes | `{status, reasons, quality, model, version, settings, files: {wav: {sha256, bytes}, mp3: {sha256, bytes}}, confirmed}` with `status` `published`, `withheld`, `rejected` or `failed` |
| `tempoMap`, `musicalKey`, `loopPoints` | as in the manifest | no | absent when not found |
| `notes` | array of strings | yes | |
| `finished` | boolean | yes | all steps done |
| `confirmed` | boolean | yes | the Publisher exited 0 for this Side |

| Reader case | Outcome |
| --- | --- |
| File missing | the Side starts from the first step |
| Not valid JSON, unknown `format`, or a required field missing | the Side's work files are discarded and the Side starts again; no Report_File entry unless it then fails |
| A step's output file missing or with a different SHA-256 | that step and the ones after it are redone |

### 12. `pipeline/models.json`

Already present, format `gramophantom-models/1`. Fields used: `models[].role`, `models[].name`, `models[].files[].file` (relative to `weightsFolder`), `.bytes`, `.sha256`; `fetchedByLibraries[]` is informational. Writer: the owner. Reader: `models.py`, before each model is loaded.

| Reader case | Outcome |
| --- | --- |
| `models.json` missing, not valid JSON, unknown `format` or required field missing | Report_File `failed` for the Side with `model-missing` (the Side cannot be separated) |
| Weight file missing in the weights folder | `failed` entry `model-missing` |
| Weight file SHA-256 differs | `failed` entry `model-checksum-mismatch` |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Prework found no redundancy among the five. P8 checks audio sums, P9 checks loop placement, P26 checks run-to-run stability of names, P27 checks the redraw count rule, P23 checks the threshold decision. The pipeline's properties are P8, P9, P23, P26 and P27. P26 was drafted as P13 and P27 as P22; both were renumbered because the record-shop spec uses P13 and P22.

### Property 1: P8 - Voice, band and dust add back up to the gained original (R3.1, Requirement 10 criterion 11)

*For any* synthetic record built from known tones and noise, with or without a voice part, the `voice`, `band` and `dust` files as written (after the Shared_Gain and the 24-bit export, read back from disk) sum to the Gained_Original within -90 dB, measured as the RMS of the difference in dBFS.

**Validates: Requirements 10.11**

### Property 2: P9 - A published loop is a whole number of beats (R3.3, Requirement 11 criterion 10)

*For any* Tempo_Map, including maps whose beat spacing drifts, and *any* published Loop on it, both loop points fall on markers of the Tempo_Map, the number of beats between them is a whole number, and that number is a multiple of the beats per bar.

**Validates: Requirements 11.10**

### Property 3: P26 - Processing a recording twice gives the same manifest names (R6.1, Requirement 15 criterion 8)

*For any* synthetic record processed twice, once into a fresh Work_Folder and once again over the state left by the first run, the Pipeline_Manifests list identical sides, kinds and file names.

**Validates: Requirements 15.8**

### Property 4: P27 - Near-silent chunks are redrawn up to the limit, then withheld (R3.4, Requirement 8 criterion 10)

*For any* stem whose Chunks come back near-silent while the input plays, each such Chunk is redrawn up to the Retry_Limit and no more, a Chunk that comes back good before the limit stops being redrawn, and a stem with any Chunk still near-silent after the limit is a Withheld_Stem with status `withheld` in the manifest and is never published.

**Validates: Requirements 8.8, 8.9, 8.10**

### Property 5: P23 - A stem below its threshold is withheld (R3.2, Requirement 9 criterion 14)

*For any* stem whose Leak_Score or Kept_Score is below its Threshold, in either direction and whatever the other score is, the Pipeline marks the Stem `withheld`, copies it to the Review_Folder, and never lists it as `published`.

**Validates: Requirements 9.3, 9.4, 9.14**

## Error Handling

| Error | Where | Outcome |
| --- | --- | --- |
| Bad command-line argument | `night.py` | exit 3, before the lock |
| Live lock | `lock.py` | exit 2, no report, lock untouched |
| Lock file I/O error (not the create conflict) | `lock.py` | exit 3 |
| Settings missing or invalid | `settings.py` | exit 3; report with `stopped.error = "settings-invalid"` |
| GPU not available | `night.py` | exit 3; `stopped.error = "gpu-unavailable"` |
| `catalog:queue` non-zero, timeout, or npm cannot start | `catalog_runner.py` | kill the child on timeout; `stopped.error = "queue-failed"`; exit 1; Queue_File untouched |
| Queue_File missing, invalid or unknown | `queue_io.py` | `stopped.error = "queue-missing"`, `"queue-invalid-json"`, `"queue-unknown-format"` or `"queue-invalid"`; exit 1 |
| Side not in the Catalog_File | `night.py` | `failed`: `side-not-in-catalog` |
| Original missing, not listed, or checksum differs | `originals.py` | `failed`: `original-missing`, `original-not-listed`, `original-checksum-mismatch`; no output file, no Side_State |
| ffmpeg cannot decode | `audio_io.py` | `failed`: `decode-failed` |
| Model missing or checksum differs | `models.py` | `failed`: `model-missing`, `model-checksum-mismatch` |
| Separation raises | `separator.py` | `failed`: `separation-failed` |
| Sam_Worker fails, times out or sends a bad reply | `sam_client.py` | `failed`: `sam-worker-failed`, and each instrument Stem `withheld` with `sam-worker-failed` (no files, not confirmed, `instruments` step not done, retried next run); the other Stems publish |
| A Chunk still near-silent after the Retry_Limit | `chunks.py` | Stem withheld with `silent-chunk` |
| Instrument correlates above the limit | `scorer.py` | Stem withheld with `correlated-with-<kind>` |
| A listener fails | `scorer.py` | Stem withheld with `score-unavailable` |
| Score below Threshold | `scorer.py` | Stem withheld with `leak-below-threshold` and/or `kept-below-threshold` |
| Copy to the Review_Folder fails | `store.py` | `failed`: `review-copy-failed`; the Stem is not listed as `published` |
| File cannot be written | `store.py` | `failed`: `file-write-failed`; no file with a final name |
| Whisper files not in the Hugging Face cache | `screen.py` | `failed`: `whisper-model-missing`; nothing downloaded |
| Term_List invalid | `screen.py` | `failed`: `term-list-invalid` |
| Transcription or matching fails | `screen.py` | `failed`: `screen-failed` |
| Screen_File unreadable | `screen.py` | `failed`: `screen-failed`; file untouched |
| Decisions_File invalid | `decisions.py` | `decisionProblems`: `decisions-file-invalid`; nothing applied |
| A Side's files not all present at manifest time | `manifest_out.py` | `failed`: `files-incomplete`; nothing sent for it |
| A listed file missing | `manifest_out.py` | `failed`: `manifest-file-missing`; no file of that Side listed |
| A listed file changed before publish | `manifest_out.py` | `failed`: `manifest-file-changed`; the Side's files removed and the manifest rewritten atomically |
| No file to publish | `night.py` | no manifest, no publish; note `publish-skipped-no-files` |
| Publisher non-zero | `catalog_runner.py` | refused files in `publish.refused`; Sides unconfirmed; exit 1 |
| Report cannot be written | `report.py` | message on standard error; exit 1 if it would have been 0 |
| Unexpected exception | `night.py` | caught at the top: written as `stopped.error = "internal-error"` with the exception class name only; report and lock release still run; exit 1 |

Per-Side errors never stop the run (Requirement 1, criterion 11). Messages and report details never contain a Settings value, a term, transcript text, or an absolute path.

## Testing Strategy

Property-based testing applies to the pure core: audio sums, loop placement, chunk redraw counting, threshold decisions and name stability. It does not apply to the Cloudflare and npm integration, the lock's operating-system behaviour, or the real models. Those use examples and a smoke test.

**Tools.** pytest and Hypothesis from `tests/pipeline/`, run with `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline` in PowerShell 7. The catalog change is tested with Vitest under `tests/catalog/`. Nothing is added under `tests/rights/` and nothing there is edited.

**Properties.** Each of P8, P9, P23, P26 and P27 is one Hypothesis test, with `@settings(max_examples=100)` at least, whose name and docstring carry the P-ID and R-ID, and a comment tagged `Feature: pipeline, Property <n>: <text>`. File names: `tests/pipeline/test_P8_sum_to_original.py`, `test_P9_loop_whole_beats.py`, `test_P23_below_threshold_withheld.py`, `test_P26_same_manifest_names.py`, `test_P27_silent_chunk_redraw.py`.

| Property | Generators | Fakes |
| --- | --- | --- |
| P8 | tones (1 to 4 parts, random frequencies and levels) plus noise, 1 to 30 s, with or without a voice part | Fake_Separator returns the known parts; `mixes.write_stems` and the file reads are real, in a temp folder |
| P9 | strictly increasing beat lists with drifting spacing, `beatsPerBar` 1 to 8 | none; `choose_loops` is pure |
| P23 | Leak and Kept values around each Threshold (below, equal, above), for each kind | none; `decide_quality` is pure; the copy to the Review_Folder is checked in a temp folder |
| P26 | synthetic Sides with random personnel | Fake_Separator, fake scorer, fake Catalog_Runner, fake pid probe |
| P27 | per-Chunk scripts: draws that come back near-silent for 0 to N attempts or forever, `retryLimit` 0 to 20 | scripted `draw` callable into the real `chunks.generate` |

**Example and unit tests.**

- `settings`: every key at, just below and just above its range; one message per bad key; the message never contains the value.
- `lock`: exclusive create; two simultaneous acquires give one winner; live pid exits 2; each stale form (dead pid, empty, bad JSON, no pid) is replaced; the pid probe sends no signal (fake probe); release only when the pid matches.
- `catalog_runner`: argument lists with and without `--remote` (including the `--` position); timeout kills the child; publisher output parser on sample output, including the refused and `manifest refused` lines. Only a fake process runner, never npm.
- `report`: file names for sequences 1 to 999 sort in creation order; the "latest" finder picks the right file; every list is present when empty; `endedAt >= startedAt`.
- `scorer`: each Threshold at, just below and just above; `clean` and `dust` are published without a score and carry `quality.scored = false`.
- `personnel`: forms such as `(instrumentalist : tenor saxophone)`, trailing text after the bracket, duplicates, and entries with no instrument.
- `screen`: placeholder terms `term-a` and category `category-x` only; a second run runs no transcription and leaves the file byte-identical; an unreadable Screen_File is not overwritten.
- `decisions`: each reason; applying the same file twice leaves state unchanged; the file is never written.
- `manifest_out`: order by side, kind, format; SHA-256 recomputed; no `original` kind; `kbps` 160 or `null`; optional fields appear only when present; a file lacking its optional fields is still valid.
- `tests/catalog/` (Vitest): the parser accepts the four optional fields and refuses a fifth; each bound at, below and above; `null` gives `bad-file-field` and the other files still publish; the upsert writes the four columns, keeps stored values when the file has none, is idempotent, and updates the columns without an R2 write when the audio SHA-256 matches; `tempo_map_json` starts with `{"medianBpm":` and `src/worker/routes/tempo.ts` reads it. All existing tests keep passing.

**Smoke test.** One `@pytest.mark.slow` test runs the real models on the first 10 seconds of the first Original in the Originals_Manifest. It is skipped, with a reason naming the missing item, when a model, the manifest or an Original is missing. With `-m "not slow"` the suite finishes in under 120 seconds. No test loads a model, starts npm, uses the network or reads real record audio; clips are at most 30 seconds.

**Environment.** `pipeline/.venv` and `pipeline/.venv-sam` are git-ignored, as are `pipeline/run.lock`. `pip install --dry-run` runs before any install, and a reported conflict stops the work.
