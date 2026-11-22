# Implementation Plan: Pipeline

## Overview

The plan builds the overnight audio pipeline in seven top-level steps, in the order the owner set. The pure modules and their property tests come first, so they run before any heavy package or model exists. The catalog change follows, then the orchestration with fakes, then the two environments, then the real models, then two local runs.

**Language.** The design names its languages: Python 3.13 for `pipeline/`, TypeScript (strict) for `src/catalog/`.

**Labels used in this plan.**

- **OWNER APPROVAL REQUIRED**: stop and show the owner what is about to happen (package list, download, first real run). Do nothing further on that step until the owner says yes.
- **OWNER INPUT REQUIRED**: the owner must supply something the repo must never hold (the real Term_List).

**Rules that apply to every task.**

- Every command runs in PowerShell 7. No bash syntax. Run Python through `pipeline\.venv\Scripts\python.exe`.
- Packages go only into `pipeline\.venv` and `pipeline\.venv-sam`. Never into any other Python environment.
- Nothing is edited under `src/rights/` or `tests/rights/`. Running the rights tests is allowed.
- No deploy, no `cf deploy`, no command with `--remote`. The catalog scripts (`catalog:import`, `catalog:queue`, `catalog:publish`) take no `--local` flag: `createCliEnv(remote)` in `src/catalog/cli/common.ts` targets the local D1 and R2 unless `--remote` is given. So in development every catalog command is run without `--remote`, which is the local form. If a catalog script later gains a `--local` flag, add it to every dev command.
- No git commits. The owner commits after review.
- No slur and no real screened term anywhere (code, tests, data, notes, reports). Use placeholders such as `term-a` and `category-x`.
- No real record audio in tests. Clips are synthetic and at most 30 seconds.
- Do not edit `requirements.md` or `design.md` of this spec.
- Test names and docstrings carry the P-ID and R-ID. Every property runs at least 100 examples (`@settings(max_examples=100)` or more) and carries a comment `Feature: pipeline, Property <n>: <text>`.
- The Python pipeline never imports `src/rights/`.

## Tasks

- [x] 1. Pure modules and their property tests (fakes first, no heavy packages)
  - [x] 1.1 Create `pipeline/.venv` with only the test-time packages. OWNER APPROVAL REQUIRED before installing
    - The minimal dependencies for the pure tests are: `numpy`, `scipy`, `soundfile`, `pytest` and `hypothesis`. Nothing else is needed: no torch, no librosa, no audio-separator, no transformers. Installing the full package set is covered by task 4, which will extend this same `pipeline\.venv`.
    - Create the venv: `py -3.13 -m venv pipeline\.venv`. Creating an empty venv installs nothing else and does not need approval.
    - Run `pipeline\.venv\Scripts\python.exe -m pip install --dry-run numpy scipy soundfile pytest hypothesis`. Show the owner the resolved package list with versions. OWNER APPROVAL REQUIRED. Do not run the real install until the owner approves. Stop and report if the dry run shows a conflict.
    - After approval, run `pipeline\.venv\Scripts\python.exe -m pip install numpy scipy soundfile pytest hypothesis`, then `pipeline\.venv\Scripts\python.exe -m pip freeze` and keep the output for the later `requirements.txt` task.
    - Confirm `pipeline/.venv/` is already listed in `.gitignore` (it is).
    - _Requirements: 7.12, 17.1, 17.9, 17.10_

  - [x] 1.2 Create the package skeleton, pytest and Hypothesis configuration, and the `slow` marker
    - Create `pipeline/__init__.py` (empty, no imports) and `pipeline/__main__.py` that only calls `night.main` lazily inside a function guard, so importing `pipeline` loads nothing heavy. Create `tests/pipeline/__init__.py`.
    - Add `pytest.ini` (or a `[tool.pytest.ini_options]` block in a `pyproject.toml` at the repo root, but only if no such file already conflicts) with `testpaths = tests/pipeline`, the marker `slow: runs the real models, left out of CI`, and the default option `-m "not slow"`.
    - Add a Hypothesis profile in `tests/pipeline/conftest.py`: `max_examples=100`, `deadline=None`, `derandomize` off, registered and loaded by default; keep audio generators small (clips of at most 30 s, low sample rates where the module allows).
    - Add a guard test that fails if `import pipeline` pulls in `torch`, `librosa`, `transformers` or `audio_separator` (checks `sys.modules` in a subprocess).
    - Run: `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline`.
    - _Requirements: 17.1, 17.4, 17.6, 17.7, 8.4_

  - [x] 1.3 Write `tests/pipeline/fakes.py` and `tests/pipeline/synthetic.py`
    - `synthetic.py`: tone and noise records with known parts (1 to 4 tone parts with random frequencies and levels, plus noise, 1 to 30 s, with or without a voice part). Each record returns the mixed array and the known `voice`, `band` and noise parts. Synthetic personnel strings use the form `Player A (instrumentalist : tenor saxophone)` with placeholder names only.
    - `fakes.py`: `FakeSeparator` (same three methods as the Separator Protocol, returns the known parts, can be told to return near-silent Chunks), a fake transcriber (returns scripted segments with placeholder terms), a fake Catalog_Runner (records its argument lists, returns scripted `PublishResult`, never starts npm), a fake scorer (scripted Leak_Score and Kept_Score per kind), and a fake pid probe (set of running pids).
    - Define the `Separator` Protocol, `Audio`, `BandChoice`, `InstrumentRequest` and `InstrumentResult` types in `pipeline/separator.py` as types only (no model imports) so the fake and the real separator share one interface.
    - _Requirements: 17.2, 17.3, 4.10, 6.14_

  - [x] 1.4 Implement `pipeline/chunks.py` (Chunk plan, crossfade, redraw rule)
    - `plan(n_samples, rate, chunk_sec, xfade_sec)`, `is_near_silent(chunk, input_span, floors)` (below the silence floor while the input span is above the activity floor), and `generate(draw, plan, floors, retry_limit) -> ChunkedResult`.
    - Redraw replaces only the near-silent Chunk. A Chunk that comes back good is never redrawn. A Chunk still near-silent after `retry_limit` redraws marks the result `withheld` with the reason `silent-chunk`. `retry_limit` 0 means no redraw.
    - Pure numpy; no model import; `draw(start, end)` is a callable.
    - _Requirements: 8.6, 8.7, 8.8, 8.9, 8.10_

  - [x]* 1.5 Write property test P27 in `tests/pipeline/test_P27_silent_chunk_redraw.py`
    - **Property 4: P27 - Near-silent chunks are redrawn up to the limit, then withheld (R3.4)**
    - Generators: per-Chunk scripts that come back near-silent for 0 to N attempts or forever, `retry_limit` 0 to 20. A scripted `draw` goes into the real `chunks.generate`. Check per-Chunk draw counts never exceed `1 + retry_limit`, a good Chunk stops being redrawn, other Chunks are untouched by a redraw, and any Chunk still silent after the limit gives a withheld result that is never listed as published.
    - Test name and docstring carry `P27` and `R3.4`, `Requirement 8 criterion 10`.
    - **Validates: Requirements 8.8, 8.9, 8.10**

  - [x] 1.6 Implement the pure scorer decision in `pipeline/scorer.py` (`decide_quality`)
    - `decide_quality(kind, scores, thresholds) -> Decision`. A score equal to its Threshold passes. Reasons: `leak-below-threshold` first, then `kept-below-threshold`. `clean` and `dust` return `Decision(scored=False, publish=True)` without a listener call. Any other kind with no Threshold returns withheld with `no-threshold`. A missing score (a listener failed) returns `score-unavailable`. A score that is not checked for a kind (no Threshold for that score) is skipped.
    - Define `Scores`, `Decision` and `Thresholds` dataclasses. `scorer.py` must not import torch or any listener at module level; real listeners come in task 5.
    - Also add the pure helper that applies the decision to a Stem record: withheld Stems are marked `withheld`, never `published`, and flagged for the Review_Folder copy.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.12_

  - [x]* 1.7 Write property test P23 in `tests/pipeline/test_P23_below_threshold_withheld.py`
    - **Property 5: P23 - A stem below its threshold is withheld (R3.2)**
    - Generators: Leak and Kept values around each Threshold (below, equal, above) for each kind. For any Stem with a score below its Threshold in either direction and whatever the other score is, the decision is withheld and never `published`. Include the copy to the Review_Folder in a temp folder.
    - Add unit tests for each Threshold at, just below and just above, the order of the two reasons, and `clean` and `dust` carrying `quality.scored = false`.
    - Test name and docstring carry `P23` and `R3.2`, `Requirement 9 criterion 14`.
    - **Validates: Requirements 9.3, 9.4, 9.13, 9.14**

  - [x] 1.8 Implement `pipeline/mixes.py` (shared gain, written files, dust from read-back files)
    - `shared_gain(x) -> float` is `-1.0 - peak_dbfs(x)` in dB, applied as `10 ** (gain / 20)` to every file of a Side. No Stem is normalized on its own.
    - `write_stems(...)` writes 24-bit PCM WAV at 48 kHz mono with `soundfile`, to a temporary name in the same folder and then `os.replace`. A failed write leaves no file with a final name and raises `file-write-failed`. The MP3 step is a callable passed in (real ffmpeg arrives in task 3), so this task needs no ffmpeg.
    - `dust(gained, written_files)` reads `voice.wav` and `band.wav` back from disk (or `band.wav` alone for a Side that is not vocal) and returns `gained - read_back(voice) - read_back(band)`, so the 24-bit quantization error lands in `dust`.
    - _Requirements: 7.1, 10.3, 10.4, 10.5, 10.6, 10.8, 10.9_

  - [x]* 1.9 Write property test P8 in `tests/pipeline/test_P8_sum_to_original.py`
    - **Property 1: P8 - Voice, band and dust add back up to the gained original (R3.1)**
    - Generators: synthetic records from `synthetic.py`, with or without a voice part, 1 to 30 s. `FakeSeparator` returns the known parts; `mixes.write_stems` and the file reads are real, in a temp folder. Assert that voice + band + dust read back from disk differs from the Gained_Original by an RMS error of at most -90 dBFS.
    - Add a unit test that the Shared_Gain puts the loudest peak at -1.0 dBFS plus or minus 0.1 dB.
    - Test name and docstring carry `P8` and `R3.1`, `Requirement 10 criterion 11`.
    - **Validates: Requirements 10.11, 7.1**

  - [x] 1.10 Implement the pure parts of `pipeline/tempo.py` (`choose_loops` and beat helpers)
    - `choose_loops(beats, beats_per_bar, strength) -> list[Loop]`: find the downbeat phase `p` in `0..B-1` with the highest mean low-band onset strength; candidate loops start at beat index `p + B*j` and span `n = B*k` beats for `k` 1 to 8 with `start + n <= len(beats) - 1`; prefer `k` in the order 4, 2, 8, 1, 3, 5, 6, 7 using the mean band-stem RMS; return at most three loops, best first, as `startSec = beats[i]` and `endSec = beats[i + n]`.
    - Also the pure helpers: tempo-map sanity (rounding to 0.001 s, strictly increasing, within duration, 2 to 20,000 beats, `medianBpm` in (0, 400] rounded to 0.01) and the key text format `^[A-G]#? (major|minor) [+-]\d{1,2}c$`.
    - Do not import librosa at module level in this task; the librosa analysis goes in task 5. No GPL, LGPL or AGPL dependency.
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 11.6, 11.9_

  - [x]* 1.11 Write property test P9 in `tests/pipeline/test_P9_loop_whole_beats.py`
    - **Property 2: P9 - A published loop is a whole number of beats (R3.3)**
    - Generators: strictly increasing beat lists with drifting spacing, `beatsPerBar` 1 to 8. Assert each loop point equals a beat marker, the index difference is a whole number, and it is a multiple of `beatsPerBar` between 1 and 8 bars.
    - Test name and docstring carry `P9` and `R3.3`, `Requirement 11 criterion 10`.
    - **Validates: Requirements 11.10, 11.3**

  - [x] 1.12 Implement `pipeline/manifest_out.py` and the Side_State data classes
    - Add the Side_State dataclasses (no I/O yet) to `pipeline/store.py`: steps done, files with SHA-256, model, version and settings per Stem, quality object, status, confirmed flag, original SHA-256 and source URL, rejected Stems. Disk I/O comes in task 3.
    - `build(states) -> dict` builds a `gramophantom-manifest/1` document from Side_State: the 13 required fields in order, then the optional `tempoMap`, `musicalKey`, `loopPoints`, `durationSec` only where present (never `null`); order by side, kind, format; `kbps` 160 for MP3 and `null` for WAV; no `original` kind; the same `settings` object on the WAV and MP3 of a Stem; `status` `published` or `withheld`; a withheld Stem's `path` points at its Review_Folder copy; unscored Stems carry `quality.scored = false`. `write(dict, path)` is atomic (temporary name plus `os.replace`).
    - SHA-256 and `bytes` are computed from the file on disk as written; a missing file gives `manifest-file-missing` for that Side and lists none of its files; an incomplete Side gives `files-incomplete`.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.10, 13.13, 13.14, 15.5, 10.7, 7.11, 9.11_

  - [x]* 1.13 Write property test P26 in `tests/pipeline/test_P26_same_manifest_names.py`
    - **Property 3: P26 - Processing a recording twice gives the same manifest names (R6.1)**
    - Generators: synthetic Sides with random personnel. Build the manifest once from a fresh Work_Folder state and once over the state left by the first build, using `FakeSeparator`, the fake scorer and the fake pid probe. Assert identical sides, kinds and file names in the same order.
    - Add unit tests for manifest ordering, recomputed SHA-256, optional fields appearing only when present, and a file lacking optional fields still being valid. Task 3 extends this property to the full `night.run` with the fake Catalog_Runner.
    - Test name and docstring carry `P26` and `R6.1`, `Requirement 15 criterion 8`.
    - **Validates: Requirements 15.8, 13.13**

  - [x] 1.14 Checkpoint - run the pure suite
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"` and confirm it passes in under 120 seconds. Ensure all tests pass, ask the user if questions arise.

- [ ] 2. Catalog change in `src/catalog` (optional tempo, key, loop and duration fields)
  - [x] 2.1 Extend `src/catalog/manifest.ts` and `src/catalog/types.ts`
    - Add `MANIFEST_OPTIONAL_KEYS = ["tempoMap", "musicalKey", "loopPoints", "durationSec"] as const`. `ManifestFile` gains the four optional properties.
    - Replace the `keys.length !== 13` check with: all 13 required keys present, and every other key one of the four optional keys; any other extra key gives `bad-file-field`.
    - Validate each present optional field, including present with value `null` (invalid): `tempoMap` is a plain object with exactly `medianBpm` (finite, `> 0`, `<= 400`) and `beats` (2 to 20,000 finite numbers, each `>= 0`, strictly increasing); `musicalKey` is a string of 1 to 64 characters that is not only whitespace; `loopPoints` is 1 to 16 plain objects with exactly `startSec` and `endSec`, finite, `0 <= startSec < endSec`; `durationSec` is finite, `> 0`, `<= 3600`. A bad field returns `bad-file-field` and the Publisher skips that file and continues.
    - `types.ts` changes are types only (`StemRow` gains `tempoMapJson?`, `musicalKey?`, `loopPointsJson?`).
    - Touch nothing under `src/rights/`.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.11_

  - [x] 2.2 Update `src/catalog/policy.ts` (`decidePublish`)
    - Copy the four optional values from the file to the Stem row `decidePublish` returns. `tempoMapJson` is `JSON.stringify({ medianBpm, beats })`, which begins `{"medianBpm":`. `loopPointsJson` is `JSON.stringify(loopPoints)`. `durationSec` is set from the file when present. The rights decision is unchanged; policy still refuses what the rights gate does not allow.
    - _Requirements: 16.7, 16.11_

  - [x] 2.3 Update `src/catalog/publisher.ts` (upsert and same-row test)
    - The upsert writes `duration_sec`, `tempo_map_json`, `musical_key` and `loop_points_json` using `COALESCE(excluded.<col>, stems.<col>)` on conflict, so a file with no optional field binds `NULL` and keeps stored values (new row gets `NULL`).
    - The same-row test (`rowSame`) also compares each optional value the file carries against the stored column read from the raw row. An identical manifest writes nothing. With the same audio SHA-256 and different optional values, no R2 `put` happens and the upsert runs.
    - Local D1 and local R2 only; tests use the in-memory ports; no command with `--remote`.
    - _Requirements: 16.7, 16.8, 16.9, 16.10, 16.12_

  - [x]* 2.4 Write manifest parser tests in `tests/catalog/`
    - Mirror the existing manifest test file in `tests/catalog/`; add cases to it or a new sibling file (do not touch `tests/rights/`). Cover: the four optional fields accepted; a fifth extra key refused with `bad-file-field`; each bound at, below and above (`medianBpm` 0 and 400 and 400.01, beats count 1, 2, 20,000 and 20,001, non-increasing beats, negative beat, key length 0, 1, 64, 65 and whitespace only, loop count 0, 1, 16 and 17, `startSec` equal to `endSec`, duration 0, 3600 and 3600.01); `null` for each optional field gives `bad-file-field`; a file without optional fields is still valid; the 14th-key test still passes with a key that is not one of the four.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x]* 2.5 Write policy and publisher tests in `tests/catalog/`
    - Cover: the Stem row carries the four values; `tempo_map_json` starts with `{"medianBpm":`; the upsert writes the four columns; stored values are kept when the file has none; a bad optional field skips that file and the other files still publish; an identical manifest changes nothing (no D1 write, no R2 `put`); same audio SHA-256 with different optional values updates the columns and writes no R2 object; `src/worker/routes/tempo.ts` reads the stored `tempo_map_json` (read-only check, no edit of the route).
    - _Requirements: 16.7, 16.8, 16.9, 16.10_

  - [x] 2.6 Bring `.kiro/specs/catalog-api/tasks.md` in line with the R6.1 amendment
    - In `.kiro/specs/catalog-api/tasks.md`, line 65 reads "strict field validation helpers (exactly 13 keys, `kbps` positive integer or `null`, ...)". Change "exactly 13 keys" to "the 13 required keys plus the four optional keys `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`; any other key refused". Edit only that phrase. Do not edit catalog-api `requirements.md` or `design.md` (already amended).
    - _Requirements: 16.1_

  - [x] 2.7 Run the existing catalog and rights suites (run only, no edits)
    - `npm run test:catalog`, `npm run test:rights`, then `npm run typecheck`. All must pass. Confirm with `git status` that nothing under `src/rights/` or `tests/rights/` changed (do not commit).
    - _Requirements: 16.11, 16.12, 17.11_

  - [x] 2.8 Checkpoint - catalog change
    - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Orchestration with fakes (lock, settings, runner, storage, screen, `night.py`)
  - [x] 3.1 Implement `pipeline/lock.py`
    - `acquire(path, pid_running=...) -> LockResult` (`Taken(replaced_pid, replaced)` or `Blocked`) with a link-based exclusive create, then writing `{pid, started}`. Stale when the pid is not running, or the file is empty, not valid JSON or holds no positive integer `pid`. The default pid probe sends no signal (never `os.kill(pid, 0)`; use `OpenProcess` through `ctypes` on Windows). `release(path, pid)` deletes only when the file holds that pid. A filesystem error other than the create conflict raises an error that maps to exit 3.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 1.6, 1.7, 1.8_

  - [x]* 3.2 Write lock tests in `tests/pipeline/test_lock.py`
    - Exclusive create; two simultaneous acquires (threads) give one winner; live pid gives `Blocked` and leaves the file untouched; each stale form (dead pid, empty, bad JSON, no pid, pid 0 or negative) is replaced; the fake pid probe is used and no signal is sent; release only when the pid matches; I/O error maps to exit 3.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [x] 3.3 Implement `pipeline/settings.py`
    - `load(path_or_none) -> Settings` raises `SettingsError(keys)`. Path order: `--settings`, `GRAMOPHANTOM_PIPELINE_SETTINGS`, then `C:\Nick\Kiroween\pipeline-settings\settings.json`, with no fallback after a failed read. Keys and ranges exactly as the design's Settings_File section defines them (Retry_Limit 0 to 20, Chunk length 5 to 60 s, crossfade greater than 0 and under half the Chunk length, correlation limit in (0, 1], Kept thresholds in (0, 1], Leak thresholds 0 to 120 dB, floors at most 0 dB, positive timeouts, beats per bar at least 1, every path key must exist). One message per bad key naming the key, never the value. Sam_Worker timeout default 5400 s.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_

  - [x]* 3.4 Write settings tests in `tests/pipeline/test_settings.py`
    - Every numeric key at, just below and just above its range; missing key, wrong type, non-existent path; one message per bad key; the message never contains the value; path precedence and no fallback; npm path only from Settings.
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 2.8_

  - [x] 3.5 Create the Settings_File, the Term_List location note and the `.gitignore` entries
    - Create `C:\Nick\Kiroween\pipeline-settings\settings.json` (the folder does not exist yet; create it) with this machine's values and the starting values of Requirement 2.7. Use the paths found on this PC: the full path to `npm.cmd` (find it with `Get-Command npm.cmd`), the full path to the Gyan ffmpeg 8.0 build (find it with `Get-Command ffmpeg`), the SAM interpreter `pipeline\.venv-sam\Scripts\python.exe` (it will exist after task 4; set the path now but note `settings.py` validates path existence, so tests use temp settings), the weights folder (use the folder `models.json` expects; if unsure, ask the owner), the Originals_Manifest path, the Catalog_File path `data/catalog/launch-catalog.json`. The file stays outside git.
    - Create a placeholder-only Term_List at `C:\Nick\Kiroween\pipeline-settings\terms.json` in the `gramophantom-terms/1` format with `{"term": "term-a", "category": "category-x"}` only, plus a short `README-terms.txt` in the same folder saying the real list is supplied by the owner and must never be copied into the repo, tests, reports or logs. **OWNER INPUT REQUIRED**: the owner must supply the real terms in that file, outside the repo, before task 6. Do not invent, search for or write any real term.
    - Update `.gitignore`: add `pipeline/.venv-sam/` and `pipeline/run.lock` (existing entries stay; `pipeline/.venv/`, `pipeline/queue.json`, `pipeline/runs/`, `pipeline/review/`, `pipeline/work/` are already listed).
    - _Requirements: 2.3, 2.7, 2.10, 17.8_

  - [x] 3.6 Implement `pipeline/catalog_runner.py`
    - `Runner.queue()` and `Runner.publish(manifest_path) -> PublishResult` over an injectable `run_process(args, cwd, timeout)` callable; never a shell. Argument lists: queue `[npm, "run", "catalog:queue"]` plus `["--", "--remote"]` only with the Remote_Flag; publish `[npm, "run", "catalog:publish", "--", "<manifest>"]` plus `"--remote"` only with the flag. `--remote` comes only from the command line. Timeout kills the child and counts as a queue failure. Parse the Publisher output with the three patterns in the design (`Published <n> file(s), refused <m>.`, `refused <side> <kind>: <reason>`, `manifest refused: <reason>`), including the `unparsed-output` case.
    - _Requirements: 4.1, 4.2, 4.3, 4.7, 1.2, 1.3, 1.4, 13.7, 13.9_

  - [x]* 3.7 Write catalog runner tests in `tests/pipeline/test_catalog_runner.py`
    - Argument lists with and without `--remote`, including the `--` position; timeout kills the child (fake process); queue failure, non-zero exit and unstartable npm; parser on sample output including refused and `manifest refused` lines. Fake process runner only: no real npm is started.
    - _Requirements: 4.2, 4.3, 4.10, 1.2, 1.3_

  - [x] 3.8 Implement `pipeline/queue_io.py`, `pipeline/originals.py` and `pipeline/models.py`
    - `queue_io.read(path)` raises `QueueError(code)` with `queue-missing`, `queue-invalid-json`, `queue-unknown-format` or `queue-invalid`; a side listed twice in one list is processed once; extra keys are ignored.
    - `originals.py`: `OriginalsManifest.load`, `.find(side)`, `verify(original)`; SHA-256 compared ignoring case before any decoding; errors `original-missing`, `original-not-listed`, `original-checksum-mismatch`; the file is opened read-only and never changed; a failed check writes no output file and no Side_State.
    - `models.py`: reads `pipeline/models.json` and checks weight SHA-256 (`model-missing`, `model-checksum-mismatch`); reads weights only from the weights folder in Settings.
    - _Requirements: 4.4, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 7.8, 7.9, 7.10_

  - [x]* 3.9 Write tests for queue, originals and models in `tests/pipeline/`
    - Every reader case in the design tables (missing file, invalid JSON, unknown format, required field missing, duplicate side); originals checksum match, case-insensitive match, mismatch, missing file, not listed, two entries; the Original is byte-identical after a check; model checksum and missing weight cases using tiny temp files.
    - _Requirements: 4.4, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 7.8, 7.9_

  - [x] 3.10 Implement the rest of `pipeline/store.py` (atomic writes, Side_State I/O, layout, temp cleanup)
    - `atomic_write(path, bytes)` (temporary name `<final>.tmp-<pid>`, flush, `os.replace`), `SideState.load/save` with the Work_Folder layout (`pipeline/work/<side id>/state.json`, `_tmp/`), Review_Folder copy with `review-copy-failed` and `file-write-failed` handling, and `cleanup_temp(roots)` deleting `*.tmp-*` under `pipeline/work/`, `pipeline/review/` and `pipeline/runs/` at the start of a run. A finished step whose output file is missing or whose SHA-256 differs from the state is redone. A changed Original SHA-256 discards that Side's work files but never the Original or a confirmed published file.
    - _Requirements: 15.2, 15.3, 15.4, 5.8, 5.10, 9.10, 10.8, 10.9, 13.14_

  - [x]* 3.11 Write store tests in `tests/pipeline/test_store.py`
    - Atomic write leaves no half-written final name when the write fails midway; temp cleanup; a missing or altered output file redoes its step; Original SHA-256 change discards work files only; review copy failure gives `review-copy-failed` and the Stem is not published.
    - _Requirements: 15.2, 15.3, 15.4, 5.10, 9.10_

  - [x] 3.12 Implement `pipeline/audio_io.py` and `pipeline/personnel.py`
    - `audio_io`: ffmpeg decode to 48 kHz mono float32 (ffmpeg path from Settings, argument list, no shell; failure gives `decode-failed`), 160 kbps mono MP3 from the written WAV, tags (artist, title, date and a credit to UCSB Library's Discography of American Historical Recordings with its link) in WAV INFO and MP3 metadata, and the duration check (MP3 within 50 ms of the WAV). Plug the MP3 encoder into `mixes.write_stems` from task 1.
    - `personnel`: match `\(instrumentalist\s*:\s*([^)]+)\)`, ignore entries with no match and text after the bracket, lowercase, runs of non-alphanumeric characters become one hyphen, merge duplicates, skip names that do not match `^[a-z0-9]+(-[a-z0-9]+)*$` or are over 40 characters, prompt is the lowercase name with spaces.
    - _Requirements: 7.1, 7.2, 8.2, 8.3, 10.5, 10.10_

  - [x]* 3.13 Write tests for `audio_io` and `personnel`
    - Personnel forms: `(instrumentalist : tenor saxophone)`, text after the bracket, duplicates, vocal-only entries, a name that is too long. Audio tests use synthetic clips; the ffmpeg tests are skipped with a reason naming ffmpeg when the Settings path is absent. Check tags carry the artist, title, date and DAHR credit, and the MP3 duration limit.
    - _Requirements: 8.2, 8.3, 10.5, 10.10_

  - [x] 3.14 Implement `pipeline/screen.py` with a fake-transcriber seam
    - `ContentScreen(transcriber, terms).run(side) -> ScreenEntry`; `Transcriber` is a Protocol; Term_List reader (`term-list-invalid` on a missing, bad or wrongly formatted file). Whole-word, case-insensitive match with pattern `(?<![\w'])<escaped term with spaces as \s+>(?![\w'])`; times are the segment start and end rounded to 0.1 s; the Screen_File gets only side, original SHA-256, category, times and source (`voice` or `record`), never a term or transcript text. A Side with no matches gets an empty entry; a second run on the same Original runs no transcription and leaves the file byte-identical; a different SHA-256 replaces the entry; an unreadable Screen_File is never overwritten (`screen-failed`). Written atomically after each Side. The Content_Screen writes no rating and nothing under `data/catalog/`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14_

  - [x]* 3.15 Write screen tests in `tests/pipeline/test_screen.py`
    - Placeholder terms `term-a` and category `category-x` only; the fake transcriber is scripted; whole-word and case rules; no term or transcript text in the Screen_File (assert by scanning the bytes); second run runs no transcription; unreadable Screen_File untouched; invalid Term_List; missing Whisper files reported as `whisper-model-missing` with no download attempt (fake loader).
    - _Requirements: 6.3, 6.4, 6.5, 6.8, 6.9, 6.10, 6.12, 6.14_

  - [x] 3.16 Implement `pipeline/decisions.py`
    - `read(path) -> Decisions` and `apply(decisions, states) -> Outcome` for the `gramophantom-decisions/1` format. Approved: the Stem becomes `published` with its `quality` data kept, and its Review_Folder files are removed only after the manifest is written. Rejected: dropped, remembered in Side_State so it is not queued again, Review_Folder files deleted. No decision keeps a Stem withheld. Problems `unknown-side`, `unknown-stem`, `not-withheld`, `conflicting-decisions` and `decisions-file-invalid` go to `decisionProblems`. A missing file means no decisions and no problem. The file is never written. Applying the same file twice changes nothing.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11_

  - [x]* 3.17 Write decisions tests in `tests/pipeline/test_decisions.py`
    - Each reason; approve then reject paths; applying the same file twice leaves Side_State, Review_Folder and manifest unchanged; the file's bytes are unchanged after a run; two identical decisions count as one.
    - _Requirements: 12.2, 12.3, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11_

  - [x] 3.18 Implement `pipeline/report.py`
    - `Report` dataclass for `gramophantom-report/1`; `next_path(folder)` gives `report.json`, `report_002.json`, `report_003.json`, and so on, sorting by name in creation order; every list is always present (empty when none); `endedAt >= startedAt`; no screened term, transcript text, Settings value or absolute path; atomic write; a write failure goes to standard error and turns an exit 0 into exit 1.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9_

  - [x]* 3.19 Write report tests in `tests/pipeline/test_report.py`
    - File names for sequences 1 to 999 sort in creation order; the "latest" finder; every list present when empty; `endedAt >= startedAt`; no Settings value or term in the bytes; no report when blocked by a live lock.
    - _Requirements: 14.4, 14.5, 14.7, 14.8, 14.10_

  - [x] 3.20 Implement `pipeline/night.py` and wire every module
    - `main(argv) -> int` with `--remote` and `--settings <path>`; any other argument gives exit 3 before the lock (override argparse's own exit code 2). Step order: lock, Settings, GPU check (`torch` imported only here; injectable for tests), temp cleanup, queue, queue read, content screen, separation per Side (original check, decode, gain, voice, band, instruments, clean, export, dust from read-back files, score, correlation check, tempo, key, loops, review copies, Side_State after each step), decisions, manifest, SHA-256 recheck then publish, report, release. Per-Side errors are recorded and the run continues. The top level catches any exception as `stopped.error = "internal-error"` with the class name only; the report and the lock release still run. No manifest and no publish when no file is listed (note `publish-skipped-no-files`). Exit codes: 0, 1, 2 (live lock, no report), 3.
    - Add the instrument correlation check (`correlated-with-<kind>`: `voice`, then `band`, then other instruments alphabetically) and the tempo notes `no-tempo-map`, `no-loop-points`, `no-key` (none fails the Side).
    - A Sam_Worker client seam (`sam_client.py`) exists as a Protocol with a fake in this task; the real client comes in task 5.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 4.5, 4.9, 8.5, 8.12, 13.8, 13.9, 13.11, 13.12, 15.1, 15.5, 15.6, 15.7_

  - [x]* 3.21 Write orchestration tests in `tests/pipeline/test_night.py`
    - All with `FakeSeparator`, the fake scorer, fake transcriber, fake Catalog_Runner, fake pid probe and fake GPU check; no real npm, no model, no network. Cover: exit codes 0, 1, 2 and 3 (bad argument, bad Settings, GPU unavailable, live lock with no report and the lock untouched, stale lock replaced and its pid in the report); crash and re-run safety (kill after each step by raising in the fake, then re-run and compare; crash after publish and before Side_State update repeats the same Sides; a missing or changed output file redoes its step); `side-not-in-catalog`; Sam_Worker failure fails only the instrument Stems while voice, band, clean and dust still publish; empty queue writes an empty report with exit 0; a refused file leaves the Sides unconfirmed and exits 1; `manifest-file-changed` removes that Side and rewrites the manifest atomically; the end-to-end version of P26 (two runs over the same state give the same manifest names).
    - _Requirements: 1.1 to 1.12, 3.1 to 3.8, 4.5, 4.9, 4.10, 8.5, 13.9, 13.11, 13.12, 15.1 to 15.8_

  - [x] 3.22 Checkpoint - orchestration with fakes
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"`. Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Environments (every install step needs the owner)
  - [x] 4.1 Dry-run the `pipeline/.venv` package set and show the owner the list. OWNER APPROVAL REQUIRED
    - Read `pipeline/models.json` and `C:\Nick\Kiroween\stem-test\` notes to confirm which packages the earlier experiments used.
    - Run, in order, each with `--dry-run` and nothing installed yet: `pipeline\.venv\Scripts\python.exe -m pip install --dry-run torch==2.8.0+cu128 torchaudio==2.8.0+cu128 --index-url https://download.pytorch.org/whl/cu128`, then `pipeline\.venv\Scripts\python.exe -m pip install --dry-run audio-separator demucs librosa transformers` with the torch pins as constraints (`-c pipeline\constraints-torch.txt`). Include `numba`/`llvmlite` and the rest of what the resolver adds.
    - Present the full resolved package list with versions to the owner. **OWNER APPROVAL REQUIRED**: install nothing until the owner approves the list. If the dry run reports a conflict, stop and report it instead of installing.
    - _Requirements: 7.12, 17.9, 17.10_

  - [x] 4.2 Install into `pipeline/.venv`. OWNER APPROVAL REQUIRED
    - **OWNER APPROVAL REQUIRED** (confirm the approval of 4.1 is still current). Install torch and torchaudio 2.8.0+cu128 from `https://download.pytorch.org/whl/cu128`, then audio-separator, demucs, librosa, transformers and the rest of the approved list into `pipeline\.venv` only. Do not install anywhere else.
    - Run `pipeline\.venv\Scripts\python.exe -c "import torch; print(torch.__version__, torch.cuda.is_available())"`. It must print `2.8.0+cu128 True`. If it prints `False`, stop and report; do not continue.
    - Run `pipeline\.venv\Scripts\python.exe -m pip check` and report the result.
    - _Requirements: 1.5, 17.9, 7.12_

  - [x] 4.3 Write `pipeline/requirements.txt` and the torch constraints file
    - `pipeline/requirements.txt` pins torch and torchaudio 2.8.0+cu128 with the line `--extra-index-url https://download.pytorch.org/whl/cu128`, and version constraints (from `pip freeze` of the approved install) for every other package, including the test-time packages of task 1.1. Add `pipeline/constraints-torch.txt` holding the two torch pins for use with `-c`. Write them from the real freeze output; add only packages that were approved.
    - Run `pipeline\.venv\Scripts\python.exe scripts\..` is not needed; instead check licenses of the installed packages by hand (no GPL, LGPL or AGPL imports in `pipeline/`).
    - _Requirements: 17.9, 11.9_

  - [x] 4.4 Create `pipeline/.venv-sam` and dry-run SAM Audio. OWNER APPROVAL REQUIRED
    - Read `C:\Nick\Kiroween\stem-test\sam_setup.py` and its notes first, and copy its approach: `sam_audio`, `dacvae` and `perception_models` installed with `--no-deps` under a torch constraints file, and the `torchcodec` and `xformers` stubs.
    - Create the venv: `py -3.13 -m venv pipeline\.venv-sam`. Dry-run: `pipeline\.venv-sam\Scripts\python.exe -m pip install --dry-run torch==2.8.0+cu128 torchaudio==2.8.0+cu128 --index-url https://download.pytorch.org/whl/cu128`, then the `--no-deps` installs of the three SAM packages with `-c pipeline\constraints-torch.txt`, plus the small dependencies the setup notes list. Show the owner the full list. **OWNER APPROVAL REQUIRED**: install nothing until the owner approves. Stop on a conflict.
    - _Requirements: 8.4, 17.9, 17.10_

  - [x] 4.5 Install into `pipeline/.venv-sam` and write `pipeline/requirements-sam.txt`. OWNER APPROVAL REQUIRED
    - **OWNER APPROVAL REQUIRED**. Install the approved list into `pipeline\.venv-sam` only, with the `--no-deps` commands exactly as approved. Write `pipeline/requirements-sam.txt` with the constraints. Do not download the `sam-audio-large` weights here; a download needs its own approval in task 5.
    - _Requirements: 8.4, 17.9_

  - [x] 4.6 Check the GPU in both environments
    - `pipeline\.venv\Scripts\python.exe -c "import torch; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0))"` and the same with `pipeline\.venv-sam\Scripts\python.exe`. Both must report `2.8.0+cu128`, `True` and the RTX 5090. Report any mismatch to the owner instead of working around it.
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"` again to confirm the fakes-only suite still passes with the full environment.
    - _Requirements: 1.5, 17.6, 7.12_

  - [x] 4.7 Checkpoint - environments
    - Ensure all tests pass, ask the user if questions arise.

- [x] 5. The real Separator, Sam_Worker, scorer and transcriber, plus the smoke test
  - [x] 5.1 Implement `pipeline/voice_ensemble.py` and `pipeline/bands.py`
    - `voice_ensemble`: STFT with `n_fft` 4096, hop 1024, Hann window, 48 kHz; keep the quietest of the four tracks per cell with its own phase (rank 0); where one model's magnitude is at least 20 dB below the median of the other three, keep the second quietest (rank 1); `minus_voice2` uses rank 1 in every cell. Pure numpy, tested with synthetic arrays.
    - `bands`: the nine candidates (`rof_band`, `revive_band`, `resinst_band`, `fv7z_band`, `ens_band`, `demucs_band`, `ens_all_band`, `minus_voice`, `minus_voice2`); no SAM-based candidate and no `kim_band`; the highest Leak_Score wins, then the higher Kept_Score, then the earlier name in the design's table. A non-vocal Side's band is the `clean` mix.
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 8.11_

  - [x]* 5.2 Write tests for the ensemble and band choice
    - Synthetic arrays only: the quietest-of-four and the second-quietest rule at the 20 dB boundary; the band choice tie-break order; no SAM candidate in the list.
    - _Requirements: 7.3, 7.4, 7.6_

  - [x] 5.3 Implement `RealSeparator` in `pipeline/separator.py` (audio-separator ensemble)
    - Run the four voice models listed in `pipeline/models.json` through audio-separator, weights only from the weights folder in Settings, SHA-256 checked first, fp32 with no random input. Stub `torchcodec`, `xformers` and `onnxruntime` on import where the models import them without needing them. Any raise becomes `separation-failed`. Record model name, version and settings for every Stem. Missing weights are reported as `model-missing`. **OWNER APPROVAL REQUIRED** before any weight download: this task downloads nothing; if a weight is missing from the weights folder, stop and tell the owner which one.
    - _Requirements: 7.3, 7.4, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12_

  - [x] 5.4 Implement `pipeline/sam_worker.py` and `pipeline/sam_client.py`
    - `sam_worker.py` runs as `<samPython> -E -P -m pipeline.sam_worker` with the repo root as working directory, imports only `pipeline.chunks`, `pipeline.models` and numpy, stubs `torchcodec` and `xformers` (as `stem-test\sam_setup.py` does), loads `sam-audio-large` once, handles every instrument of one Side with the real `chunks.generate` redraw rule, and prints exactly one JSON document (the `gramophantom-sam-request/1` reply) to standard output; everything else goes to standard error (rebind `sys.stdout` after saving the original handle). It reads only the band, never the Original, and never uses the SAM residual as a band.
    - `sam_client.py` starts the worker without a shell, sends one request on standard input, enforces the Sam_Worker timeout (kill on timeout), and maps a non-zero exit, a bad reply or `timeout` to `sam-worker-failed` with the first line of its error.
    - **OWNER APPROVAL REQUIRED**: if `sam-audio-large` is not already on this PC, do not download it; stop and ask the owner first.
    - _Requirements: 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.11_

  - [x]* 5.5 Write Sam_Worker protocol tests (no model)
    - Run the worker module against a stub that replaces the model call: valid request gives one JSON document on standard output and nothing else; stray prints go to standard error; bad request, non-zero exit and timeout map to the right error; `import pipeline.sam_worker` loads no heavy module before the request is read.
    - _Requirements: 8.4, 8.5_

  - [x] 5.6 Implement the real scorer in `pipeline/scorer.py`
    - `Scorer.score(kind, gained, stem) -> Scores` with the three listeners: `htdemucs_ft` and `htdemucs_6s` through the demucs package with two stems, and Kim's Mel-Band RoFormer through audio-separator. Load Demucs from the Hugging Face cache offline (`adefossez/HTDemucs-ft` and `adefossez/HTDemucs-6s`, `local_files_only=True`, `HF_HUB_OFFLINE=1`); no download. Models in eval mode, float32, no shifts, no random input. Sung frames (0.5 s, within 25 dB of the 90th percentile, at least two of three listeners; instrumental fallback uses the Stem's own level), per-listener leak and kept values, medians. Any listener failure gives no median and the Stem is withheld with `score-unavailable`.
    - _Requirements: 9.1, 9.2, 9.12, 7.12_

  - [x]* 5.7 Write scorer unit tests with fake listeners
    - Frame selection, per-listener leak and kept formulas, the median of three, one failing listener gives `score-unavailable`, determinism (same input, same scores). No model loaded.
    - _Requirements: 9.1, 9.2, 9.12_

  - [x] 5.8 Implement the real tempo, key and loop analysis in `pipeline/tempo.py`
    - `analyse(band, rate, beats_per_bar, duration) -> TempoResult` with librosa: onset strength (hop 256), global tempo with `start_bpm=110` folded into 70 to 180, beat tracking with `tightness=30`, the `beatlock.py` clean pass (fill a beat after a gap over 1.6 times the recent median, drop a doubled beat under 0.6 times, Savitzky-Golay window 9 order 2), rounding, `medianBpm`, key from tuning and chroma with the Krumhansl-Schmuckler profiles, and loops from `choose_loops`. Input is the band file as written (or `clean` for a Side that is not vocal), mono at 22.05 kHz. Read `C:\Nick\Kiroween\stem-test\tempo_survey.py` and `beatlock.py` first.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9_

  - [x]* 5.9 Write tempo tests on synthetic click tracks
    - A click track at a known tempo gives a `medianBpm` within tolerance; a flat signal gives `no-tempo-map`; a silent or flat-chroma signal gives `no-key`; the output attaches the same data to the WAV and MP3 of a Stem.
    - _Requirements: 11.1, 11.2, 11.4, 11.5, 11.7_

  - [x] 5.10 Implement the real transcriber in `pipeline/screen.py` (Whisper large-v3, offline)
    - Load `openai/whisper-large-v3` through `transformers` with `local_files_only=True` and `HF_HUB_OFFLINE=1`, from the Hugging Face cache already on this PC; settings from `C:\Nick\Kiroween\stem-test\asr_transcribe.py` (language `en`, temperature fallback ladder, `no_speech_threshold` 0.6). If the files are not in the cache, return `whisper-model-missing` and download nothing. **OWNER APPROVAL REQUIRED** for any download; none is part of this task. Transcript text is held in memory only and never written or logged. Isolate the voice with the same four-model ensemble before the voice transcription.
    - _Requirements: 6.1, 6.2, 6.4, 6.7, 6.8_

  - [x] 5.11 Wire the real components into `night.py` and add the slow smoke test
    - Settings select the real Separator, scorer, transcriber and Sam client; the fakes stay the default in tests.
    - Add `tests/pipeline/test_smoke_real_models.py` marked `@pytest.mark.slow`: run the real models on the first 10 seconds of the first Original in the Originals_Manifest, check the three stems exist and sum to the Gained_Original, and that scores are finite. Skip with a reason that names the missing item (a model, the Originals_Manifest or an Original). The smoke test is excluded by `-m "not slow"` and from CI. It reads real audio only on this PC and writes no audio into the repo.
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"` (must still pass in under 120 s). **OWNER APPROVAL REQUIRED** before running `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m slow`, because it loads the real models and reads a real record.
    - _Requirements: 17.4, 17.5, 17.6, 17.2, 8.1, 9.1_

  - [x] 5.12 Checkpoint - real components
    - Ensure all tests pass, ask the user if questions arise.

  - [x] 5.13 Owner decisions after the first real smoke: implement `pipeline/restore.py` and make it night's default restore step
    - `restore(x, rate, settings=None) -> (ndarray, dict)`, numpy and scipy only, deterministic, same length as the input. Declick: high-pass the signal, detect impulses against a running median of the high-passed magnitude, repair each accepted run in the original signal by short interpolation (refuse runs longer than the maximum). Denoise: STFT, noise profile from the quietest frames, soft gate or over-subtraction with the reduction capped at about 10 dB, gain mask smoothed over time and frequency so it does not warble. All values are the defaults listed in the design's "Shared gain and mixes" section.
    - Return the settings actually used (declick and denoise parameters, `clicksRepaired`, `profileFramesUsed`) and have `mixes`/`night.py` write them into the `settings.restore` object of the `clean` file. Replace the pass-through restore in `night.py` with `restore.restore` as the default; fakes may still pass their own restore in tests. `pipeline/restore.py` must not import torch, librosa or any model.
    - _Requirements: 10.2, 10.4, 10.8_

  - [x] 5.14 Write restore tests on synthetic clicks and hiss, and confirm P8 with the new clean
    - Synthetic tone plus added single-sample and few-sample clicks: after `restore`, the click samples are close to the tone and the tone's RMS changes by less than 0.5 dB. Synthetic tone plus white hiss: the hiss floor drops by more than 3 dB and by at most about 11 dB, the tone survives within 1 dB, and a pure tone with no noise is left within -40 dB of itself. A signal with a click longer than the maximum is not repaired. Same input twice gives identical output and identical settings. A clip shorter than one window returns without error and records the skip. Test names carry `R10.2`.
    - Confirm P8 still holds: re-run `tests/pipeline/test_P8_sum_to_original.py` with the real restore as the run's `clean` and add a case where `night`'s mix step uses `restore.restore` and `dust` is still the Gained_Original minus the read-back voice and band, with the sum within -90 dBFS. Do not edit the property's existing assertions.
    - _Requirements: 10.2, 10.3, 10.11_

  - [x] 5.15 Publish the band of a non-vocal Side unscored, with the note `band-is-clean-record`
    - In `pipeline/scorer.py`, `decide_quality(kind, scores, thresholds, *, vocal=True)` returns `Decision(scored=False, publish=True)` for `band` when `vocal` is false, without calling a listener; a vocal Side's `band` and every Instrument_Stem are scored as before. In `night.py`, do not call the scorer for a non-vocal Side's band, give it `quality.scored = false`, and add the Side's note `band-is-clean-record` to the Side_State `notes` and the Report_File `notes`. Instrument Stems of a non-vocal Side stay scored.
    - Add tests: a non-vocal Side's band publishes with `quality.scored = false` and the note; a vocal Side's band below its Threshold is still withheld; instrument Stems on a non-vocal Side are scored; the existing threshold tests for P23 still pass unchanged.
    - _Requirements: 7.5, 7.6, 9.6, 9.7, 9.8, 13.4_

  - [x] 5.16 Seed every SAM draw from the Side, kind, Chunk and try
    - Add the pure `draw_seed(side, kind, chunk, try_no) -> int` to `pipeline/chunks.py` (first 8 bytes of `sha256(f"{side}|{kind}|{chunk}|{try_no}")` as a big-endian integer). Add the `side` field to the `gramophantom-sam-request/1` request written by `sam_client.py` and read by `sam_worker.py` (a missing `side` is a bad request). The worker seeds torch and CUDA with `draw_seed(...)` immediately before each draw, with try 1 for the first draw and `2` to `retryLimit + 1` for Redraws, and uses no other source of randomness.
    - Add tests with no model: `draw_seed` is stable across calls and processes, differs when any one of side, kind, chunk or try changes, and two runs of the worker protocol with a recording stub draw see the same sequence of seeds; the request carries `side`. Include the fake separator's scripted draw in the same check.
    - _Requirements: 8.13, 8.4, 8.8_

  - [x] 5.17 Whisper sequential long-form transcription
    - In the real transcriber in `pipeline/screen.py`, transcribe the whole clip in one pass with `return_timestamps=True` and no `chunk_length_s`; segment times come from that pass. Keep language, temperature fallback ladder, `no_speech_threshold`, offline loading and the rule that transcript text stays in memory only.
    - Update the screen tests so the fake pipeline call records its keyword arguments: assert `return_timestamps` is true and `chunk_length_s` is absent, for both the voice and the record clip. The `whisper-model-missing` case and the term and time rules are unchanged. Placeholder terms only.
    - _Requirements: 6.1, 6.2, 6.3, 6.15_

  - [x] 5.18 A Sam_Worker failure withholds the instrument stems and leaves the Side unconfirmed for them
    - In `sam_client.py` and `night.py`, on a non-zero exit, bad reply or timeout: keep the Report_File `failed` entry `sam-worker-failed` with its detail, add one `withheld` entry with the reason `sam-worker-failed` for each requested instrument, record each instrument Stem in the Side_State as `withheld` with that reason, no files and not confirmed, and leave the `instruments` step not done (and the Side `finished` and `confirmed` false). Voice, band, clean and dust still finish, export and publish in the same run.
    - On the next run the Side is picked up again, only the `instruments` step (and the steps that depend on it: correlation check, score of the instruments) is redone, and files already confirmed published are not listed again. A successful retry replaces the withheld record with the Instrument_Stems.
    - Add tests with the fake Sam client: failure, timeout and bad reply each give the withheld entries, no instrument files in the manifest, the other Stems published; a second run with a working fake client makes the instrument Stems and lists only them; the failure never crosses to another Side.
    - _Requirements: 8.5, 15.4, 13.2, 13.8_

  - [x] 5.19 Delete the orphan `.model_block.tmp` at the repo root
    - Delete `.model_block.tmp` at the repo root (a stray file; it is not part of any module and `__pycache__` is already ignored). Check first with a search that nothing in the repo refers to it.
    - _Requirements: 17.1_

  - [x] 5.20 Checkpoint - owner decisions
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"` (the full fake suite, under 120 s).
    - Run the slow smoke test with the default side, then again with the vocal override side `columbia-14079-d-dixie-flyer-blues`: `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m slow`, setting the override the way `test_smoke_real_models.py` documents. It loads the real models and reads a real record, so tell the owner before it starts.
    - Run `npm run typecheck` and `npm test`. Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.4, 17.5, 17.6, 17.11_

- [x] 6. First real local run on two cleared records
  - [x] 6.1 Prepare the run. The owner has approved running this group
    - The owner has supplied the real Term_List at `C:\Nick\Kiroween\pipeline-settings\terms.json` (72 terms, in the `gramophantom-terms/1` format). The words must never be read into any output: do not print, open into the conversation, copy, log or quote the file, and check only that it exists and parses (for example its term count). Task 3.5's placeholder file is replaced.
    - The owner has approved the first real run on one record with singing and one instrumental record, against the local D1 and local R2 only (no `--remote`). Ask the owner which two cleared records, unless they are already named; the vocal one may be `columbia-14079-d-dixie-flyer-blues`. The design has no `--only` flag (an unknown argument exits 3), so the owner decides how the run is limited to those two: for example a scratch local state that holds only those two cleared records. Do not add a flag or edit `design.md` without the owner's decision, and do not publish anything beyond the two chosen records.
    - Check that the local D1 holds the catalog (`npm run catalog:import` with no `--remote`, if the owner approves) and that `npm run catalog:queue` (no `--remote`) lists the two records. Confirm the Originals_Manifest holds both and that the settings and `pipeline\.venv-sam` check out.
    - _Requirements: 1.2, 1.3, 4.5, 6.7, 16.12_

  - [x] 6.2 Run the pipeline on the two records, local only. Approved by the owner
    - The owner has approved this run (one vocal and one instrumental record, local D1 and R2 only), after tasks 5.13 to 5.20 are done. Run from the repo root in PowerShell 7: `pipeline\.venv\Scripts\python.exe -m pipeline.night` with no `--remote`. Do not run it in the background without telling the owner; the run is long, so tell the owner the command and let them run it themselves if they prefer.
    - Confirm afterwards: exit code, `pipeline/runs/<date>/report.json`, the manifest, the local D1 rows and the local R2 objects (via the catalog's local tooling, no `--remote`), and that the lock is released.
    - _Requirements: 1.1, 1.12, 13.7, 13.8, 14.1, 16.12_

  - [x] 6.3 Write the first-run report for the owner
    - Write `pipeline/runs/<date>/first-local-run.md` (in the ignored runs folder) listing, for each of the two records: the Stems published, the Stems withheld with their reasons and scores, files in the Review_Folder, notes (`no-tempo-map`, `no-loop-points`, `no-key`), Side failures, the Publisher's accepted and refused counts, and the content screen category counts (never a term or transcript text). Add what to check by ear next (the withheld Stems) and how to approve or reject one with `decisions.json`. No slur, no term, no Settings value, no absolute path.
    - _Requirements: 14.2, 14.3, 14.5, 9.10, 12.2, 12.3_

  - [x] 6.4 Checkpoint - first local run
    - Stop and hand the report to the owner. Do not start task 7 until the owner has read it and says to continue. Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Full local run over the whole queue
  - [ ] 7.1 Run the whole queue, local only. OWNER APPROVAL REQUIRED
    - **OWNER APPROVAL REQUIRED** after the owner has read the first-run report. Restore the full local state (not the scratch state from task 6, if one was used), run `npm run catalog:queue` (no `--remote`) to confirm what is queued, then run `pipeline\.venv\Scripts\python.exe -m pipeline.night` with no `--remote`. No deploy and no `--remote` anywhere.
    - Re-running after a crash is safe: start the same command again.
    - _Requirements: 1.1, 15.1, 15.4, 16.12_

  - [ ] 7.2 Write the summary report for the owner
    - Write `pipeline/runs/<date>/full-local-run.md` with totals: Sides processed, Stems published and withheld by kind, reasons count, Sides failed with their errors, Review_Folder contents to listen to, notes, Publisher accepted and refused, run time. Same content rules as 6.3: no term, transcript, slur, Settings value or absolute path.
    - Confirm `git status` shows no change under `src/rights/` or `tests/rights/`, and that nothing was committed.
    - _Requirements: 14.2, 14.3, 14.5, 17.11_

  - [ ] 7.3 Final checkpoint
    - Run `pipeline\.venv\Scripts\python.exe -m pytest tests/pipeline -m "not slow"`, `npm run test:catalog` and `npm run test:rights`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional test sub-tasks and can be skipped for a faster MVP. The five property tests (P8, P9, P23, P26, P27) protect the rights-adjacent publishing rules; skipping them is not recommended.
- Each task references specific requirements for traceability. Property tests cite their property number and requirement clause.
- Steps labelled OWNER APPROVAL REQUIRED or OWNER INPUT REQUIRED must not proceed without the owner.
- The run tasks (6 and 7) are executed by a person or with the owner's go-ahead. They are listed because the owner asked for them as tasks.
- Tasks 5.13 to 5.20 record the owner's six decisions made after groups 1 to 5 were done. The task format accepts only numeric ids, so they sit at the end of group 5, ahead of group 6, and groups 6 and 7 keep their ids. The edits to `requirements.md` and `design.md` for these decisions were made by the owner's request, so the rule above against editing those files applies to the tasks themselves, not to that change.
- Nothing in this plan edits `src/rights/` or `tests/rights/`, deploys, uses `--remote` or commits.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1"] },
    { "id": 1, "tasks": ["1.3", "2.2", "2.6"] },
    { "id": 2, "tasks": ["1.4", "1.6", "1.8", "1.10", "2.3"] },
    { "id": 3, "tasks": ["1.5", "1.7", "1.9", "1.11", "1.12", "2.4", "2.5"] },
    { "id": 4, "tasks": ["1.13", "2.7", "3.1", "3.3", "3.6", "3.8"] },
    { "id": 5, "tasks": ["3.2", "3.4", "3.5", "3.7", "3.9", "3.10", "3.12", "3.14", "3.16", "3.18"] },
    { "id": 6, "tasks": ["3.11", "3.13", "3.15", "3.17", "3.19", "3.20"] },
    { "id": 7, "tasks": ["3.21", "4.1"] },
    { "id": 8, "tasks": ["4.2"] },
    { "id": 9, "tasks": ["4.3", "4.4"] },
    { "id": 10, "tasks": ["4.5"] },
    { "id": 11, "tasks": ["4.6"] },
    { "id": 12, "tasks": ["5.1", "5.4", "5.6", "5.8", "5.10"] },
    { "id": 13, "tasks": ["5.2", "5.3", "5.5", "5.7", "5.9"] },
    { "id": 14, "tasks": ["5.11"] },
    { "id": 15, "tasks": ["5.13", "5.16", "5.17", "5.19"] },
    { "id": 16, "tasks": ["5.14", "5.15"] },
    { "id": 17, "tasks": ["5.18"] },
    { "id": 18, "tasks": ["6.1"] },
    { "id": 19, "tasks": ["6.2"] },
    { "id": 20, "tasks": ["6.3"] },
    { "id": 21, "tasks": ["7.1"] },
    { "id": 22, "tasks": ["7.2"] }
  ]
}
```
