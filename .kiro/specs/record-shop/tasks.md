# Implementation Plan: Record Shop

## Overview

The implementation language is TypeScript in strict mode, as set in the design. The plan runs in the order the owner asked for:

1. Pure modules and their property tests first (`audio/tempo.ts`, `audio/bars.ts`, `audio/chop.ts`, `audio/grid.ts`, `audio/peaks.ts`, `lib/search.ts`, `lib/fileName.ts`, `lib/exportSheet.ts`, changes to `lib/playback.ts`, `lib/seance.ts` and `lib/route.ts`, `tests/app/generators.ts`, and the purity check).
2. The Worker tempo field and the app API client additions.
3. The one install task, then the license check, the `build` script, the spike, and an owner review of the spike result.
4. The four screens: Shop floor, Turntable and engine, Séance table, Export sheet, and the bundle check.
5. Manual browser checks, each as its own task, labelled MANUAL and run by the owner.
6. A deferred checklist for what only real stems can show, then the final checkpoint.

Standing constraints for every task:

- Never edit anything in `src/rights/` or `tests/rights/`. If a change there would be needed, stop and tell the owner before doing anything else.
- Never run `cf deploy` (with or without `--dry-run`) and never run any command with `--remote`. Every `cf` data command (`cf d1 ...`, `cf r2 ...`) carries `--local`. Create no Cloudflare resource. No Wrangler config file.
- Make no git commit and no push. The owner commits after review.
- `npm install` runs only in task 5.1. No other task installs a package.
- Do not touch `StemRow`, `decodeStem` or the P25 property test (`tests/catalog/P25-stored-facts-round-trip.property.test.ts`). The only edit in `src/catalog/` is the type-only `tempoBpm?` field in task 3.2.
- Make no Worker header change. `Cache-Control: no-store` on `/audio/*` stays.
- Every command and script runs in PowerShell 7 on Windows 11, with no bash-only syntax.
- Write no slur anywhere (code, tests, fixtures, generators, notes). Describe it instead.
- Do not run watch-mode or dev-server commands from a task. Use `vitest --run`. The owner runs `cf dev` in their own terminal for manual checks.
- Test file names follow the structure rule: all tests under `tests/`, mirroring `src/`. Property tests are named `P<N>-<slug>.property.test.ts` under `tests/app/`. Shared generators live in `tests/app/generators.ts`.
- Each property test runs at least 100 cases (`fc.assert(..., { numRuns: 100 })`; 200 for P22), carries its P-ID and R-ID in the file comment and the test title (`Feature: record-shop, Property <n>: ...`), and keeps any failing seed as a regression example.
- Property tests for pure modules are required, not optional. No task in this plan carries the `*` optional marker, as in the catalog-api and rights-gate plans.
- Engine code under `src/app/engine/` is not imported by any automated test. It is covered by fakes where a function takes its dependencies as arguments, and by the MANUAL checks.

## Tasks

- [ ] 1. Pure modules, generators and property tests
  - [x] 1.1 Create the shared generators
    - Create `tests/app/generators.ts` exactly as the design's "Shared generators" section lists: `stemTempo`, `sessionTempo`, `bars`, `boundaryPair`, `phrase`, `namePart`, `yearPart`, `kindPart`, `nameParts`, `extension`, `clearedAnswer`, `arrivingAnswer`, `refusedAnswer`, `lockedAnswer`, `selection`
    - Check the `unit` option names against the installed fast-check 4.10.2 typings and fix any that differ
    - Hold no slur or offensive string in any generator
    - Confirm `vitest.config.ts` runs `tests/app/**/*.test.ts` in the `node` project; add that glob only if it is missing
    - _Requirements: 9.6_

  - [x] 1.2 Implement `src/app/audio/tempo.ts`
    - `normalizeStemTempo`, `lockFor` (candidates `k0-1, k0, k0+1` scanned ascending, strict less-than so an exact tie keeps the lower k), `describeLock`, `parseSessionTempo` (plain decimal text only, round half up, clamp 60 to 180, `clamped` flag), `clampSessionTempo`
    - Types `Lock`, `Fold` (`"none" | "half time" | "double time"`) and `ParsedTempo` (accepted, clamped or rejected)
    - A missing, zero, negative, non-finite or non-number stem tempo, or a ratio that overflows, gives no lock (`null`)
    - Import nothing from outside the file except `import type` from `src/app/api/`
    - _Requirements: 4.7, 4.8, 5.2, 5.5, 5.10, 5.11, 5.12_

  - [x] 1.3 Implement `src/app/audio/bars.ts`
    - `barSeconds(tempo)`, `scheduledPlaybackSeconds(bars, foldedTempo, rate)` computed as the n-bar length at the folded tempo divided by the rate
    - No clock, DOM or Web Audio use
    - _Requirements: 5.4, 5.10_

  - [x] 1.4 Write property test for the tempo fold
    - Create `tests/app/P13-tempo-fold-rate-range.property.test.ts`
    - **Property 2: P13 - The folded rate is within [1/√2, √2] and no other Fold is closer to 1**
    - Requirement tag: R4.4
    - Generators: `fc.tuple(stemTempo, sessionTempo)` and `boundaryPair`; oracle is a brute-force scan of k from -12 to 12 using the same `m(k)` as the design; check `foldedTempo === stemTempo * 2 ** k`, `rate === session / foldedTempo`, bounds with 1e-12 tolerance, no other k with smaller `m`, lower k kept on a tie, and `fold` name by sign of k
    - At least 100 runs
    - **Validates: Requirements 5.2**

  - [x] 1.5 Write property test for scheduled bar duration
    - Create `tests/app/P10-tempo-lock-bar-duration.property.test.ts`
    - **Property 1: P10 - n Bars of scheduled playback last n × 4 × 60 ÷ Session_Tempo seconds**
    - Requirement tag: R4.4
    - Generators: `stemTempo`, `sessionTempo`, `bars`, plus `boundaryPair`; assert `Math.abs(scheduledPlaybackSeconds(n, lock.foldedTempo, lock.rate) - n * 240 / session) <= 0.001`
    - At least 100 runs
    - **Validates: Requirements 5.4**

  - [x] 1.6 Write unit tests for tempo and bars
    - Create `tests/app/audio/tempo.test.ts` and `tests/app/audio/bars.test.ts`
    - `normalizeStemTempo` for missing, 0, negative, `NaN`, `Infinity`, a string and `5e-324` (ratio overflows, so `lockFor` is `null`)
    - `lockFor` at 120 BPM with session 120 (`none`, rate 1), 80 with session 160 (`double time`), 240 with session 90 (`half time`); recompute from the Stem's own tempo after a session change
    - `describeLock` text for each fold; `parseSessionTempo` at `"59.5"`, `"100.5"`, `"180.4"`, `"180.5"`, `"-5"`, `""`, `"abc"`, `"1e3"`, `"0x10"`, `" 75 "`
    - `barSeconds(120) === 2`
    - _Requirements: 4.7, 4.8, 5.2, 5.4, 5.5, 5.11, 5.12_

  - [x] 1.7 Implement `src/app/audio/chop.ts`
    - `validatePhrase` (at least 80 ms, with a 1e-9 s tolerance), `sliceSelection` (boundary `i` is `start + (end - start) * i / 8` for i = 0 to 7, exactly `end` for i = 8), `PAD_KEYS`, `padKeyAction` (ignores repeats, modifier chords and `typing`; case-insensitive match), `isTextEntry`, `frameRanges(slices, phraseStart, rate, sampleRate)` with `Math.round` boundaries shared by neighbours
    - No DOM or Web Audio use; `isTextEntry` takes a plain `{ tagName, type, isContentEditable }` object
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.7, 6.8, 6.9, 6.11_

  - [x] 1.8 Write property test for slice tiling
    - Create `tests/app/P20-chop-slices-tile-selection.property.test.ts`
    - **Property 3: P20 - The 8 Slices tile the selection, in order, each on its own key**
    - Requirement tag: R4.5
    - Generator: `phrase`; assert 8 slices, first start equals selection start, last end equals selection end, each end equals the next start, every slice `start < end`, `index === i`, keys `A S D F J K L ;` in order with none repeated, `padKeyAction` maps each key (either case) to its slice index, and `validatePhrase(phrase).ok` is true
    - At least 100 runs
    - **Validates: Requirements 6.1, 6.2, 6.5**

  - [x] 1.9 Write unit tests for chop
    - Create `tests/app/audio/chop.test.ts`
    - `validatePhrase` at 0.079, 0.08, 0.0800000001, and start 599.92 with end 600; `padKeyAction` ignores repeats, `typing`, ctrl, alt and meta, accepts lower and upper case, ignores `Q`; `isTextEntry` for `input[type=text]`, `textarea`, `select`, a checkbox (false) and contenteditable; `frameRanges` contiguous at several rates; slice length in frames equals `round(length / rate * sampleRate)` within one frame
    - _Requirements: 6.3, 6.7, 6.8, 6.9, 6.11_

  - [x] 1.10 Implement `src/app/audio/grid.ts`
    - `DRUM_VOICES = ["kick","snare","closed-hat","open-hat","clap"]`, `STEPS = 16`, `Pattern`, `emptyPattern`, `togglePattern` (returns a new pattern), `voicesAt`, `stepSeconds(t) = 60 / (t * 4)`, `passSeconds(t) = 240 / t`, `moveCursor(cursor, key)` for arrows, Home and End with clamping
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.10_

  - [x] 1.11 Write unit tests for grid
    - Create `tests/app/audio/grid.test.ts`
    - `emptyPattern` is 5 by 16 (80 cells); toggle twice restores; `voicesAt` for several steps; a tempo change leaves the pattern value unchanged; `passSeconds(t)` equals `barSeconds(t)`; `moveCursor` for arrows, Home, End and edges
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.10_

  - [x] 1.12 Implement `src/app/audio/peaks.ts`
    - `peaksOf(samples, buckets)` returning values in [0, 1]; silence gives zeros; deterministic
    - _Requirements: 2.3, 6.1_

  - [x] 1.13 Write unit tests for peaks
    - Create `tests/app/audio/peaks.test.ts`: bucket count, values in [0, 1], silence gives zeros, empty input
    - _Requirements: 2.3, 6.1_

  - [x] 1.14 Implement `src/app/lib/search.ts`
    - `normalizeQuery(raw): string | null` (trim, `null` when empty) and `MAX_QUERY_UNITS = 100`
    - _Requirements: 1.7, 1.8, 1.9_

  - [x] 1.15 Write unit tests for search
    - Create `tests/app/lib/search.test.ts`: trim, `null` on empty and on spaces, the length-cap constant
    - _Requirements: 1.7, 1.8, 1.9_

  - [x] 1.16 Implement `src/app/lib/fileName.ts`
    - `exportFileName({ artist, title, year, kind }, ext)` following the design's nine steps: NFC, replace reserved and control characters, lone surrogates and bidi controls with a space, collapse and strip, fixed fallbacks, cap year and kind, compose `artist - title - year - kind` + ext, length rule (120 UTF-16 units and 240 UTF-8 bytes, remove the last code point from the longer of artist and title, then kind, then year), Windows device-name rule (`_` prefix)
    - _Requirements: 7.4_

  - [x] 1.17 Write property test for export file names
    - Create `tests/app/P22-export-file-name-safe.property.test.ts`
    - **Property 5: P22 - Export file names are safe on Windows, macOS and Linux**
    - Requirement tag: R5.1
    - Generators: `nameParts`, `extension`; one `expect` per clause: non-empty, at most 120 UTF-16 units and 240 UTF-8 bytes, none of `< > : " / \ | ? *`, no control character (U+0000 to U+001F, U+007F to U+009F), no leading or trailing dot or space, no lone surrogate, not a Windows device name, ends with the requested extension, same output on a second call
    - At least 200 runs
    - **Validates: Requirements 7.4**

  - [x] 1.18 Write unit tests for file names
    - Create `tests/app/lib/fileName.test.ts`
    - Long names keep year, kind and extension while artist and title shrink; truncation does not split an emoji; `CON.x` as an artist gets an underscore; `.txt` for provenance; fallbacks for empty parts
    - _Requirements: 7.4_

  - [x] 1.19 Implement `src/app/lib/exportSheet.ts`
    - `exportOffer` (choices only when `status === "cleared"`, only `wav` entries whose `ribbonLabel(kind) !== null`, voice, band, instruments order, one per kind; anything else gives none, whatever `stems` holds), `exportControl` (enabled only when at least one offered kind is selected), `exportReducer` (states for start, decline, confirm, running, fileDone, fileFailed, retry, refused), `ruleWords`
    - Types `RecordAnswer`, `StemChoice`, `ExportOffer`; `import type` from `src/app/api/` only
    - _Requirements: 7.2, 7.6, 7.7, 7.10, 7.11, 7.12, 7.13, 8.1, 8.2, 8.3, 8.5, 8.6_

  - [x] 1.20 Write property test for locked and arriving offers
    - Create `tests/app/P21-export-offers-nothing-when-locked.property.test.ts`
    - **Property 4: P21 - A locked or arriving record offers no download on the Export_Sheet**
    - Requirement tag: R5.2
    - Generators: `lockedAnswer`, `selection`; assert `choices.length === 0` and `enabled === false`; add an example test in the same file that a cleared record with `wav` stems does offer choices, so the property cannot pass on a function that always returns nothing
    - At least 100 runs
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.5, 8.6**

  - [x] 1.21 Write unit tests for the export sheet logic
    - Create `tests/app/lib/exportSheet.test.ts`
    - A cleared record with `wav` and `mp3` stems offers only `wav`, in voice, band, instrument order; `original`, `clean` and `dust` are never offered; a cleared record with no stems offers nothing; reducer: `start` with no selection does nothing, `decline` keeps the selection and `confirmed` false, only `confirm` reaches `running`, `fileFailed` keeps earlier `done` files, `refused` ends in `refused`
    - _Requirements: 7.2, 7.6, 7.7, 7.11, 7.12, 7.13, 8.6_

  - [x] 1.22 Change `src/app/lib/playback.ts`
    - Phases follow the media element: new actions `canplay`, `playing`, `waiting`; `drop` goes straight to `playing` when the element can already play, else to `loading`; `waiting` returns to `loading`; `lift` keeps `progress`; `version` while down returns to `loading`
    - Keep `announcement`, `clock`, `versionLabel`, `audioPath` and every existing action working
    - _Requirements: 2.1, 2.4, 2.6, 2.8, 2.15_

  - [x] 1.23 Extend the playback unit tests
    - Extend `tests/app/lib/playback.test.ts` with the new actions and transitions from 1.22; keep every existing case
    - _Requirements: 2.1, 2.4, 2.6, 2.8, 2.15_

  - [x] 1.24 Change `src/app/lib/seance.ts`
    - Add `StemSource`, `Track`, `tracksOf(stems)` (one Track per kind with formats grouped; voice, band, then instruments in listed order; `sources` and `tempoBpm`, the first listed `tempoBpm` among its formats, else `null`), `TrackStatus`, `effectiveMix(mix, unavailableKinds)`
    - Add the optional `tempoBpm?: number` field to `StemInfo` in `src/app/api/types.ts` (type only; task 3.5 adds the rest of the API types)
    - Keep `ribbonsOf`, `isAudible`, `toggleSolo`, `toggleMute` and `PREVIEW_RIBBONS` unchanged
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.13_

  - [x] 1.25 Extend the séance unit tests
    - Extend `tests/app/lib/seance.test.ts`: `tracksOf` groups formats, orders voice, band, instruments, carries `tempoBpm`; `effectiveMix` drops unavailable kinds so a muted-out soloed Track cannot silence the rest; every existing case stays
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.13_

  - [x] 1.26 Change `src/app/lib/route.ts`
    - Add `{ screen: "export"; id }`, `exportHash(id)`, and the `/export` suffix to the hash pattern, parsed by the same `RECORD` pattern with a second optional suffix; keep hash routing
    - _Requirements: 7.1, 8.5_

  - [x] 1.27 Extend the route unit tests
    - Extend `tests/app/lib/route.test.ts`: `#/record/x/export` parses to `export`; malformed ids fall back to the floor; `exportHash` round-trips
    - _Requirements: 7.1, 8.5_

  - [x] 1.28 Write the purity check test
    - Create `tests/app/audio/purity-helper.ts` exporting `findViolations(fileName, source)`: strip comments and string and template literals, then report forbidden imports (any specifier resolving into `src/rights`, `src/catalog`, `src/worker`, any bare package import, `node:` imports) and forbidden whole-word APIs (`Date.now`, `new Date()` with no argument, `performance`, `setTimeout`, `setInterval`, `requestAnimationFrame`, `queueMicrotask`, `Math.random`, `crypto`, `document`, `window`, `navigator`, `localStorage`, `sessionStorage`, `fetch`, `XMLHttpRequest`, `WebSocket`, `AudioContext`, `OfflineAudioContext`, `BaseAudioContext`, `AudioWorkletNode`, `AudioBuffer`, `fs`); `import type` from `src/app/api/` is allowed
    - Create `tests/app/audio/purity.test.ts`: the real files (every `.ts` under `src/app/audio/`, plus `src/app/lib/exportSheet.ts` and `src/app/lib/fileName.ts`) report none; planted source strings (one per rule) each report the expected message in the form `src/app/audio/chop.ts: forbidden API "Math.random"` or `...: forbidden import "../../rights/index.js"`; no violating file is written to the repo
    - _Requirements: 9.1, 9.2, 9.3, 9.10_

- [x] 2. Checkpoint - Pure modules
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npx vitest --run tests/app`
  - `git status --short src/rights tests/rights` must print nothing
  - Ensure all tests pass, ask the user if questions arise.
  - Make no commit.

- [x] 3. Worker tempo field and app API client
  - [x] 3.1 Implement `src/worker/routes/tempo.ts`
    - Pure `medianBpmOf(json: string | null): number | null` (parse in try/catch; a finite number greater than 0 under `medianBpm`, else `null`; other keys ignored)
    - `loadStemTempos(db, sideId): Promise<Map<string, number>>` with the single parameterized query `SELECT kind, format, tempo_map_json FROM stems WHERE side_id = ? AND status = 'published'`, keyed `kind/format`
    - Do not edit `StemRow`, `decodeStem` or the `stems` table
    - _Requirements: 5.6, 5.11_

  - [x] 3.2 Add `tempoBpm` to the record route and the type
    - `src/worker/routes/api.ts` `record()`: in the cleared branch only, add `tempoBpm` to each stem found in the map; arriving, locked and refused answers stay byte-identical; a throw from the tempo lookup never escapes the route
    - `src/catalog/types.ts`: type-only edit, `tempoBpm?: number` on `RecordResponse.stems[]`
    - _Requirements: 5.1, 5.6, 5.11_

  - [x] 3.3 Write Worker tests for the tempo parse
    - Create `tests/worker/tempo.test.ts` (workerd): `medianBpmOf` returns the number for `{"medianBpm":88.2}` and `null` for `null`, `""`, `"not json"`, `"[]"`, `{"medianBpm":0}`, `{"medianBpm":-1}` and `{"medianBpm":"x"}`
    - _Requirements: 5.6, 5.11_

  - [x] 3.4 Write Worker tests for the record route
    - Extend `tests/worker/api.test.ts`, seeding through the existing `tests/worker/shop.ts` harness and local D1 only: a cleared record with a seeded `tempo_map_json` lists `tempoBpm` on that stem and on no other; an arriving record and a refusal are byte-identical to before; a record with a corrupt map still returns 200 with no `tempoBpm`
    - _Requirements: 5.6, 5.11, 8.2_

  - [x] 3.5 Add API types and client functions
    - `src/app/api/types.ts`: `StemInfo.tempoBpm?`, `RecordDetail.rights?` (`rule.recording`, `rule.song`, `freeOn`, `reason`, `evaluatedOn`), `SearchResult`; re-export through `src/app/api/index.ts`
    - `src/app/api/client.ts`: `parseStem` reads `tempoBpm` only when a finite number greater than 0; `parseRecordDetail` reads `rights` when present; `search(q, signal)` (`GET /api/search?q=<encoded>`); `provenance(id, signal)` (`?us=confirmed`, `accept: text/plain`, returns `res.text()` unchanged, no default for the confirmation, a non-2xx raises `ApiError("status", ..., status)`); `file(url, signal)` (same `/audio/` guard as `parseStem`, returns a `Blob`); `createApi({ timeoutMs = 10_000 })` with a timer abort mapped to `ApiError("network")` while a caller abort still rethrows as an abort
    - A 404 is final: nothing in the client retries it
    - _Requirements: 1.7, 1.11, 5.6, 7.1, 7.5, 7.8, 8.8_

  - [x] 3.6 Extend the API client tests
    - Extend `tests/app/api/client.test.ts` with an injected fetcher: `search` builds `?q=` with the encoded trimmed query; `provenance` sends `us=confirmed` and `accept: text/plain` and returns the body byte for byte; `parseStem` keeps a valid `tempoBpm` and drops `0`, `-1`, `"x"` and `Infinity`; `rights` parses; with `timeoutMs: 10` a never-resolving fetcher raises `network`; a caller abort is not turned into a network error; `file()` refuses a path outside `/audio/`; a 404 makes exactly one fetch call
    - _Requirements: 1.7, 1.11, 7.5, 7.8, 8.8_

- [x] 4. Checkpoint - Worker and client
  - From PowerShell run `npm run typecheck`, `npm run test:rights`, `npm run test:catalog` and `npx vitest --run tests/app`
  - Confirm the P25 test file is unchanged (`git status --short tests/catalog`) and nothing under `src/rights/` or `tests/rights/` changed
  - Any `cf` data command used for inspection carries `--local`
  - Ensure all tests pass, ask the user if questions arise.
  - Make no commit.

- [x] 5. Install, license check, build script
  - [x] 5.1 Install Tone.js and the stretcher
    - Re-read the versions with `npm view tone@15.1.22 version license dependencies` and `npm view signalsmith-stretch@1.3.2 version license`; if they differ from the design, stop and tell the owner
    - Run exactly `npm install --save-dev --save-exact tone@15.1.22 signalsmith-stretch@1.3.2`, then `npm ls --all`
    - This is the only task in which any install runs. Confirm both entries in `package.json` are exact (no caret or tilde)
    - _Requirements: 5.8, 5.9_

  - [x] 5.2 Create `scripts/` and `src/app/engine/`, update the structure rule, add the license check
    - Create `scripts/check-licenses.ts` with a pure exported `findBannedLicenses(tree)` that reads the output of `npm ls --all --json` plus each package's `package.json` license field and reports any license matching GPL, LGPL or AGPL (as a word, so `0BSD` and `MIT` pass) or empty; when run directly it runs `npm ls --all --json` and exits 1 on any finding
    - Add the script `"check:licenses": "tsx scripts/check-licenses.ts"` to `package.json`
    - Run it right after the install and record the result. For `signalsmith-stretch`, record in `.kiro/specs/record-shop/license-notes.md` that the license is MIT from its `package.json` (the tarball has no LICENSE file) and that the upstream C++ library's `LICENSE.txt` is MIT (Copyright 2022 Geraint Luff / Signalsmith Audio Ltd.), read with `web_fetch`
    - Create the directory `src/app/engine/` (add a `.gitkeep` so it exists before the engine files arrive)
    - Add BOTH new directories to `.kiro/steering/structure.md` (the workspace structure rule): `scripts/` (`check-licenses.ts`, `check-bundle.ts`, `make-fixture-stems.ts`, `spike/`) and `src/app/engine/` (the only place that touches `AudioContext`, Tone, wavesurfer and the stretcher; screens call the engine, the engine calls the pure modules), plus the conventions that `src/app/audio/` is pure
    - _Requirements: 5.8, 5.9, 9.1_

  - [x] 5.3 Write unit tests for the license check
    - Create `tests/app/build/license-check.test.ts`: `findBannedLicenses` on planted trees with GPL-3.0, LGPL-2.1, AGPL-3.0, an empty license and a missing license each reports the package; MIT, BSD-3-Clause, 0BSD, ISC and Apache-2.0 pass; a `(MIT OR GPL-3.0)` expression is reported
    - _Requirements: 5.8_

  - [x] 5.4 Add the `build` script and record the baseline
    - Add `"build": "vite build"` to `package.json`
    - Run `npm run build`, copy the resulting `.cloudflare/output/v1` tree listing, then run `cf build` and confirm both produce the same tree (file names and sizes)
    - Record the chunk sizes (file, bytes) as "before the engine" in `.kiro/specs/record-shop/bundle-notes.md`
    - _Requirements: 5.8_

- [x] 6. Spike
  - [x] 6.1 Write the spike harness and note template
    - Create `scripts/spike/index.html` and `scripts/spike/spike.ts`, a page the Vite dev server serves that is never imported by the app and never part of `vite build` (the production bundle check in task 12 fails if its marker `__GRAMOPHANTOM_SPIKE__` appears in a built file). Use small generated buffers only (at most 10 seconds each); no real stems, no network
    - Panels, each with a Run button that prints a JSON result and a plain pass or fail:
      1. Tone on a native context: count `AudioContext` constructor calls after `import("tone")` (expect 1, closed at once by `Tone.setContext(native, true)`); `Tone.setContext(nativeAudioContext)`; run `Transport`, `Sequence`, `MembraneSynth`, `NoiseSynth` and `MetalSynth`; connect a Signalsmith node to the same context
      2. Signalsmith scheduling: `schedule({ output, rate })` without `input` continues from the current position; read `inputTime` with `setUpdateInterval`; report `latency()`
      3. Signalsmith inside an `OfflineAudioContext` rendering a pad slice (the pre-render path)
      4. Pitch holds: a generated 440 Hz sine stretched offline at rates 1/√2, 1 and √2, with the measured frequency and its offset in cents (autocorrelation or zero-crossing on the rendered buffer), pass at 10 cents or less
      5. Timing: drum steps and a stretched click track started from one context time, reporting the measured offset between onsets
    - Add a type-only file `scripts/spike/regions-import.ts` that imports `wavesurfer.js/plugins/regions` and one that runs `ws.load("", [peaks], duration)` shape through types, and confirm `npx tsc --noEmit` resolves them. Confirm with `vite build` (no change to output) that the regions import path resolves
    - Create `.kiro/specs/record-shop/spike-notes.md` as a template with a section per panel and per browser (Chrome, Firefox, Safari), each with result and date
    - _Requirements: 4.3, 4.4, 4.9, 5.2, 5.3, 6.1, 6.11_

  - [x] 6.2 MANUAL - Owner runs the spike in the browser
    - The owner runs `cf dev` in their own terminal (local mode, no `--remote`), opens the spike page in desktop Chrome, and also in Firefox and Safari where available, presses each Run button, and pastes the JSON results into `.kiro/specs/record-shop/spike-notes.md`
    - A fail on any panel is a result, not a mistake; do not hide it
    - _Requirements: 4.3, 4.9, 5.3, 6.11_

  - [x] 6.3 Record the spike result and any fallback change
    - Read the owner's results from `spike-notes.md` and write a short summary at the top: what held, what failed, and whether the design's fallback applies (Tone on its own wrapper context with a clock offset; recorded real-time pad pre-render; pads at unlocked rates only)
    - If a fallback applies, propose the exact design edit in the note and do not edit `design.md` or the engine tasks until the owner approves it in checkpoint 7
    - _Requirements: 4.9, 5.3, 6.11_

- [x] 7. Checkpoint - Owner reviews the spike result
  - Stop here. Show the owner `.kiro/specs/record-shop/spike-notes.md` and the proposed design change, if any
  - Do not start task 8 or any later task until the owner approves the spike result or the fallback
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Shop floor
  - [x] 8.1 Update the Shop floor
    - `src/app/screens/ShopFloor/ShopFloor.tsx` and `shop.css`: search box (`maxLength` 100, `normalizeQuery`, debounced 500 ms after the last keystroke, no request for an empty or space-only query, crates shown instead), zero-result message with the trimmed query, retry control on every failed request (crates, one crate, arrivals and search separately; each activation repeats only the failed request; listed records stay; no status code or internal detail), arrivals error state, Sealed_Sleeve with the free-on date in words and no play control or audio request, Content_Note on the sleeve, DHAR credit with link
    - Keep Shop floor usable at 360 px with no horizontal scroll, every control on the keyboard with a visible focus
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.14, 1.15, 1.16_

  - [x] 8.2 Write Shop floor tests
    - Extend or create `tests/app/screens/shopfloor.test.ts` (`renderToStaticMarkup` and tree walking, with a fake `api`): sealed sleeve shows "January 1, 2027" and no play control; search input has `maxLength=100`; empty query sends no request; zero results shows the query text; failure shows "Try again" and no status code; a retry repeats one request; Content_Note and the archive link are present
    - _Requirements: 1.4, 1.5, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15_

- [x] 9. Turntable and engine
  - [x] 9.1 Create `src/app/engine/room.ts`
    - The one native `AudioContext`: `ensure()` creates `new AudioContext({ sampleRate: 44100, latencyHint: "interactive" })` on first call and calls `resume()`; nothing creates a context at import time or at sleeve open; `suspend()` when the Turntable unmounts and the séance table is not open
    - _Requirements: 2.3, 2.5_

  - [x] 9.2 Create `src/app/engine/needle.ts`
    - One `HTMLAudioElement` per Turntable: `arm(url)` (absolute same-origin URL, `preload = "auto"`, no `crossOrigin`, no context created), `connect()` (`createMediaElementSource` once per element through a `WeakMap`), `play()`, `pause()` keeping `currentTime`, take switch by `src` and `load()`, `ended` and `error` events, `dispose()` that pauses, clears `src` and calls `load()`
    - `usePlayer.drop` runs the audio start synchronously in the click turn, before any `await`: dispatch, `room.ensure()`, `connect()`, `play()`
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.8_

  - [x] 9.3 Create `src/app/engine/waveform.ts`
    - After the first `playing` or `canplaythrough` event, fetch the file once more with `priority: "low"`, decode with `new OfflineAudioContext(1, 1, 44100).decodeAudioData`, reduce with `peaksOf`, and call `ws.load(url, [peaks], duration)` on a wavesurfer created with `media: el` and `interact: false`; usable by the chop card
    - _Requirements: 2.3, 6.1_

  - [x] 9.4 Create the development-only click-to-sound readout
    - `src/app/engine/clickToSound.ts` and `src/app/screens/Turntable/DevReadout.tsx`: `t0 = event.timeStamp`; estimate `max(tPlaying, tRunning) + ctx.outputLatency` (else `baseLatency`); readout in whole milliseconds; both modules export the marker `"__GRAMOPHANTOM_DEV_ONLY__"` and contain the visible text "Click to sound"
    - Reach them only through `import.meta.env.DEV ? await import(...) : null` and `import.meta.env.DEV ? lazy(() => import("./DevReadout.js")) : null`, started at sleeve open so the click never awaits them
    - _Requirements: 2.10, 2.11_

  - [x] 9.5 Change `ToneArm.tsx` to pass the event time
    - `src/app/screens/Turntable/ToneArm.tsx`: `onDrop(at: number)` passes `e.timeStamp` of the click, key press, or pointer-up of a drag; keep the one real button with `aria-pressed`, the label, the focus ring and the reduced-motion rule
    - _Requirements: 2.1, 2.15, 2.16, 2.17_

  - [x] 9.6 Rewrite `usePlayer.ts`
    - `src/app/screens/Turntable/usePlayer.ts` drives `needle.ts` and the reducer from task 1.22: arm on mount of a cleared record, `drop(at)` as in 9.2, lift keeps position, take switch (start the other take from 0:00 with the needle down, only arm it if the needle was up), `error` and a rejected `play()` become `failed` and lift the needle, unmount cleanup; start the wavesurfer import and the dev module at sleeve open
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 2.7, 2.8, 2.14_

  - [x] 9.7 Update `Turntable.tsx` and `turntable.css`
    - `src/app/screens/Turntable/Turntable.tsx` and `turntable.css`: "Loading the record…" line with `role="status"` while `phase === "loading"`; screen-reader status for needle state; a 404 shows "That record is not on the table." with no retry; other errors keep "Try again"; Sealed_Sleeve and free-on date for an arriving record with no needle control and no audio request; clean and dust switch only when both are listed; failure message with retry that keeps the Details; DevReadout only under `import.meta.env.DEV`
    - Keep 360 px layout, keyboard use, labels on icon buttons, and the reduced-motion fade
    - _Requirements: 2.4, 2.7, 2.9, 2.10, 2.11, 2.12, 2.13, 2.14, 2.15, 2.16, 2.17, 8.8_

  - [x] 9.8 Write Turntable tests
    - Extend or create `tests/app/screens/turntable.test.ts` (`renderToStaticMarkup`): `phase: "loading"` renders the loading status; an arriving record renders the sealed sleeve and no arm; a 404 renders no "Try again"; both `clean` and `dust` render the switch, otherwise none; Details, credit and archive link present
    - _Requirements: 2.4, 2.7, 2.9, 2.12, 2.13, 8.8_

- [x] 10. Séance table
  - [x] 10.1 Create `engine/stems.ts` and the stretcher type declarations
    - `src/app/engine/signalsmith-stretch.d.ts`: type declarations for the package, which ships none
    - `src/app/engine/stems.ts`: one task per Track, up to 3 at a time; pick `mp3` if listed else `wav`; `fetch` then `arrayBuffer` then `new OfflineAudioContext(2, 1, 44100).decodeAudioData`; a failed fetch or decode sets that Track `unavailable` while the others continue; keep the decoded buffer and give the stretcher a copy of each channel
    - _Requirements: 3.1, 3.13, 9.4_

  - [x] 10.2 Create `engine/stretcher.ts`
    - Signalsmith wrapper, `BufferVoice` and `StretchVoice`, and the offline slice renderer (rate 1 copies slices with `frameRanges`; otherwise render only the phrase window at `rate` inside an `OfflineAudioContext` and cut at `frameRanges`); a failed module load, worklet start or `addBuffers` rejection reports a stretch failure so the Track falls back to its `BufferVoice`; apply any design change approved at checkpoint 7
    - _Requirements: 5.1, 5.3, 5.13, 6.11_

  - [x] 10.3 Create `engine/drums.ts`
    - Tone.js kit with the five synthesized voices using the design's starting recipes (no sample file); `Tone.Sequence` over 16 steps at `"16n"` reading the pattern from a ref; closed hat chokes open hat; take method signatures from the installed typings
    - _Requirements: 4.3, 4.4, 4.5_

  - [x] 10.4 Create `engine/table.ts`
    - The only module that statically imports `tone`, `signalsmith-stretch` and `wavesurfer.js/plugins/regions`; `Tone.setContext(room.ctx)` once before any Tone node; play at `Tone.now() + LEAD` with one shared start time for `Transport` and every voice; stop and reset; tempo change while playing (`Transport.bpm.value`, and `schedule({ output: now + 0.02, rate })` with no `input` on each locked stretch voice); lock and unlock while playing by swapping at the voice position; per-Track gain with `setTargetAtTime`, driven by `isAudible(effectiveMix(...))`; `prime()` on the first pointer or key event; pad playback with 3 ms fades, polyphonic, and stop of old pad sources when the phrase is replaced; export a marker string so the bundle check can see chunk placement
    - Spike finding (panel 1, Chromium 156): `import("tone")` builds one stray `AudioContext`, so `Tone.setContext(room.ctx, true)` (the `true` disposes the previous context) is required, not optional. Required unit test for this engine (an exception to the note that engine code is not imported by tests): the table engine's unit test, with a fake Tone module, asserts that the stray context is closed/disposed after `setContext(native, true)`, and that `setContext` is called once, before any Tone node is built
    - _Requirements: 3.4, 3.5, 3.9, 4.3, 4.6, 4.9, 5.1, 5.4, 5.5, 5.6, 5.13, 6.3, 6.4, 6.10, 6.11_

  - [x] 10.5 Create `useTable.ts`
    - `src/app/screens/SeanceTable/useTable.ts`: runs `import("../../engine/table.js")` on mount only when the record is cleared and `tracksOf(stems)` is not empty; mirrors engine state into React; a failed chunk load shows "The room would not light. Try again." with no playback and no grid actions
    - _Requirements: 3.1, 3.9, 4.9_

  - [x] 10.6 Create `StepGrid.tsx`
    - `role="group"` of 80 `<button aria-pressed>` cells labelled like "Kick, step 3", roving tab stop, `moveCursor` on arrow, Home and End keys, Space and Enter toggle, aria state updated in the same render, static outline for the playing step through `Tone.Draw`, horizontal scroll inside its own card below 640 px with the focus ring kept visible
    - _Requirements: 4.1, 4.2, 4.10_

  - [x] 10.7 Create `TempoControl.tsx`
    - Visible label, `parseSessionTempo`, rejected entry keeps the previous tempo and shows "That is not a tempo.", clamp note ("Set to 180, the table's top tempo"), `aria-invalid`, `aria-live="polite"`; default tempo 90
    - _Requirements: 4.7, 4.8_

  - [x] 10.8 Update `Ribbons.tsx`
    - `src/app/screens/SeanceTable/Ribbons.tsx`: Track row with label, solo and mute (`aria-pressed`, labels naming Track and action), lock toggle labelled "Lock <track> to the session tempo", tempo line (`describeLock` text, Session BPM and Stretch to 3 places, or "tempo map coming", or "Not locked" with the stretch-failed message), status ("Raising…", ready, "Unavailable" with disabled solo and mute and accessible name "<track>, unavailable"), drag source; solo and mute use `effectiveMix`. The dev preview ribbons stay inline under `import.meta.env.DEV` and stay dev-only
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.10, 3.11, 3.13, 3.14, 5.1, 5.5, 5.6, 5.7, 5.12, 5.13_

  - [x] 10.9 Create `Pads.tsx`
    - 8 native buttons showing the Pad_Key as text and as accessible name, pointer down plays, `window` key listener while mapped using `padKeyAction` and `isTextEntry`, a held-key set cleared on `keyup` and `blur`, `aria-busy` while a pre-render runs, 4 by 2 grid at 360 px with no horizontal scroll, Tab, Enter and Space work with a visible focus
    - _Requirements: 6.2, 6.3, 6.4, 6.6, 6.7, 6.8, 6.12_

  - [x] 10.10 Create `PhraseCard.tsx`
    - Pick a Track, draw its waveform with `peaksOf` and `ws.load("", [peaks], duration)`, the `regions` plugin with `enableDragSelection` and exactly one region, "Start (s)" and "End (s)" fields mirroring the region, "Slice into pads" calling `validatePhrase`, under 80 ms shows "The phrase must be at least 80 ms long." and changes nothing, a valid selection replaces slices and the pad mapping, pre-render debounced 250 ms with one render in flight and stale ones dropped
    - _Requirements: 6.1, 6.5, 6.9, 6.10, 6.11_

  - [x] 10.11 Update `SeanceTable.tsx`, `Desk.tsx` and `seance.css`
    - `SeanceTable.tsx`: guards in order (404 or `status !== "cleared"` shows "That record is not on the table." with no Track, no Summon and no retry; other errors keep "Try again"; a cleared record with no Tracks shows the "spirits haven't been separated yet" note, plus the dev preview ribbons in a development build); `useTable`; artist, title and year credit
    - `Desk.tsx`: compose the new parts; "Leave an offering" becomes `<a href={exportHash(id)}>` for a cleared record, and an arriving record renders no Summon and no "Leave an offering" control
    - `seance.css`: `--rise: 900ms` with the reduced-motion fade of at most 200 ms, styles for the new parts, pads wrapping 4 by 2, focus rings, WCAG 2.2 AA text colours; all séance style changes go here
    - _Requirements: 3.1, 3.2, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.14, 6.12, 8.4_

  - [x] 10.12 Write séance screen tests
    - Extend `tests/app/screens/seance.test.ts` (`renderToStaticMarkup`): a cleared record with voice and band renders exactly two Track rows each with solo, mute and lock; an arriving record renders "not on the table", no Track and no Summon; a Track marked unavailable renders disabled buttons and the text "Unavailable"; no preview ribbons when real stems exist; the Desk link points at the export route; keep the existing cases
    - Add `tests/app/screens/stepgrid.test.ts` for 80 cells and `aria-pressed` states, and `tests/app/screens/pads.test.ts` for 8 pads with key labels
    - _Requirements: 3.1, 3.2, 3.6, 3.12, 3.13, 4.1, 4.2, 6.6, 8.4_

- [x] 11. Export sheet
  - [x] 11.1 Create `ConfirmUs.tsx`
    - Native `<dialog>` opened with `showModal()`; says that outside the US the song can still be protected; "Yes, I'll use these in the US" and "Not now"; initial focus on "Not now"; Esc, "Not now" and a backdrop click are all a decline; focus returns to "Leave an offering" on close
    - _Requirements: 7.6, 7.7, 7.9, 7.15_

  - [x] 11.2 Create `runExport.ts`
    - Impure with injected `fetchProvenance`, `fetchStem` and `save`, state in `exportReducer`: nothing is requested before `confirm`; provenance first; a 404 on it delivers nothing and shows "That record is not on the table." with no retry; success saves the provenance text unchanged, then each chosen Stem one at a time as the published `wav` bytes; `save` uses an object URL and an `<a download>` and revokes the URL afterwards; a failure marks that file failed, a 404 on a Stem is final, any other failure gets a retry that runs that file only; delivered files, selection and confirmation are kept
    - File names come only from `exportFileName`; the provenance file uses kind `provenance` and `.txt`
    - _Requirements: 7.1, 7.3, 7.5, 7.6, 7.7, 7.8, 7.12, 7.13, 8.8_

  - [x] 11.3 Create `ExportSheet.tsx` and `export.css`
    - Choices from `exportOffer` (voice, band, instruments), disabled export control with the "at least one Stem" text when none is chosen, rule and date in plain words with the exact phrase "our reading of US law, not legal advice", one line that the browser may ask to allow several downloads, artist, title and year credit, DHAR source with a working link, file status lines in an `aria-live="polite"` list, retry per failed file; a locked, arriving, refused or unknown record shows zero download controls and the same message text for all of them; a network error is a separate "Try again" state
    - _Requirements: 7.2, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15, 8.1, 8.2, 8.3, 8.5_

  - [x] 11.4 Render the export route in `App.tsx`
    - `src/app/App.tsx` renders `ExportSheet` for the `export` route from task 1.26
    - _Requirements: 7.1, 8.5_

  - [x] 11.5 Write export sheet tests
    - Create `tests/app/screens/exportsheet.test.ts`: locked, arriving and refused render zero download controls and the same message text; the exact phrase "our reading of US law, not legal advice" is present; the dialog text names that the song can still be protected outside the US
    - Create `tests/app/screens/runExport.test.ts` with fakes: no call before `confirm`; after a decline, zero calls; provenance first, and a 404 on it means zero `save` calls and zero stem requests; the saved provenance bytes equal the response text; a failure on one Stem leaves earlier saves and `retry` calls `fetchStem` for that Stem only; a 404 on a Stem offers no retry
    - _Requirements: 7.1, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.12, 7.13, 8.1, 8.2, 8.3, 8.5, 8.8_

- [x] 12. Bundle check
  - [x] 12.1 Write `scripts/check-bundle.ts` and the `check:bundle` script
    - Pure exported `findLeaks(files, markers)`; when run directly it scans the built JS under `.cloudflare/output/v1/workers/default/assets` after `vite build` and fails if any file contains `__GRAMOPHANTOM_DEV_ONLY__`, `__GRAMOPHANTOM_SPIKE__`, `Click to sound` or `Development preview: raise placeholder spirits`, or if the entry chunk or any chunk it imports statically contains Tone or the stretcher (falling back to the lazy modules' marker strings if no Vite manifest is emitted); it reports which chunks hold Tone and the stretcher
    - Add `"check:bundle": "tsx scripts/check-bundle.ts"` to `package.json`
    - _Requirements: 2.11, 3.11, 5.8_

  - [x] 12.2 Write unit tests for `findLeaks`
    - Create `tests/app/build/bundle-scan.test.ts` with planted strings: a marker in one file is reported with the file name and marker, a clean set reports nothing, each marker is detected, Tone text in an entry chunk is reported
    - _Requirements: 2.11, 3.11_

  - [x] 12.3 Build, scan and record chunk sizes
    - Run `npm run build` then `npm run check:bundle`; append the chunk sizes (file, bytes) as "after the engine" to `.kiro/specs/record-shop/bundle-notes.md` next to the baseline from 5.4, with the difference and where Tone and the stretcher landed
    - _Requirements: 2.11, 3.11, 5.8_

- [x] 13. Checkpoint - Automated checks green before manual checks
  - From PowerShell run `npm run typecheck`, `npm run test:rights`, `npm run test:catalog`, `npx vitest --run tests/app`, `npm run build` and `npm run check:bundle`
  - Ensure all tests pass, ask the user if questions arise.
  - Make no commit.

- [ ] 14. Manual browser checks (MANUAL, run by the owner)
  - Each check below is its own task. The owner runs `cf dev` in their own terminal (local mode, never `--remote`). Results go in `.kiro/specs/record-shop/manual-checks.md` with the date, browser, device and a pass or fail. A fail is recorded as found.
  - [x] 14.1 Prepare fixture stems and the results note
    - Create `scripts/make-fixture-stems.ts` (run with `tsx`) that writes generated WAV fixtures of at most 10 seconds each into `.cloudflare/fixtures/` (git-ignored): a 120 BPM click track as `band`, a 440 Hz sine as `voice`, and a short phrase made of eight different tones, all stereo at 44,100 Hz. No real audio and no real stems
    - Create `.kiro/specs/record-shop/manual-checks.md` with the commands below and one empty result block per check (a) to (g)
    - Document, and run only after the owner agrees, the local seeding: pick one record already cleared in local D1, write a manifest for the fixtures with model `fixture-generator`, version `0`, and run `npm run catalog:publish` against it (local only, no `--remote`); then set the tempo with `cf d1 raw DB-gramophantom --local --command "UPDATE stems SET tempo_map_json = '{\"medianBpm\":120}' WHERE side_id = '<id>' AND status = 'published'"`, confirming the exact `cf d1 raw` argument form with `cf d1 raw --help` first
    - Record how to remove the fixtures afterwards, also with `--local` only. The fixtures never go into `data/catalog/launch-catalog.json` and never into any remote store
    - _Requirements: 9.4, 9.9_

  - [ ] 14.2 MANUAL (a) - Click to sound under 500 ms
    - With a local original and the dev readout showing, drop the needle ten times on desktop Chrome, then ten times at a phone-width window (360 px, device toolbar or a real phone on the same network), and record the readout values (min, median, max in milliseconds) for both
    - Pass is every first drop and the median under 500 ms. Note the device, the audio output and whether the browser honoured `preload="auto"`
    - _Requirements: 2.1, 2.2, 2.4, 2.10_

  - [ ] 14.3 MANUAL (b) - Stream and seek a real original from local R2
    - Under `cf dev` (local R2 only; 46 originals are already there), play a real original, seek forward and back, let it buffer, and watch the Network tab for 206 responses and re-requests. Report the result whatever it is, including each browser tried
    - Make no Worker header change in this spec. `Cache-Control: no-store` stays. If a browser cannot seek or re-buffer smoothly, record it for the owner, because the fix is outside this spec
    - _Requirements: 2.3, 2.6_

  - [ ] 14.4 MANUAL (c) - Drum kit and stems stay in time, by ear
    - With the fixture click-track band (120 BPM) seeded in 14.1, lock it at session tempos 90, 120 and 160, play with kick on steps 1, 5, 9 and 13, listen for a drift or flam over 60 seconds, and change the tempo while playing. Record whether the kick and the click stay together and whether any step is skipped
    - _Requirements: 4.3, 4.6, 4.9, 5.4, 5.5_

  - [ ] 14.5 MANUAL (d) - Stretch sounds right and pitch holds
    - Run the spike page's pitch panel (task 6.1) with the generated 440 Hz sine at rates 1/√2, 1 and √2 and record the measured offset in cents offline (pass at 10 cents or less), then lock the sine fixture at session tempos giving each end of the range and listen for the pitch holding steady
    - Real-voice pitch is in the deferred list (task 15)
    - _Requirements: 5.1, 5.3_

  - [ ] 14.6 MANUAL (e) - Chop pads from the keyboard
    - With the eight-tone fixture phrase, select a phrase, slice it, play the pads from `A S D F J K L ;` and with the pointer, both unlocked and locked; estimate latency by recording the screen and audio or with a tap-to-sound comparison, and record whether it is under 50 ms; check that a held key does not repeat, that typing in the Start field plays no pad, and that slicing under 80 ms is refused
    - _Requirements: 6.3, 6.4, 6.7, 6.8, 6.9, 6.11_

  - [ ] 14.7 MANUAL (f) - Keyboard, screen reader, 360 px and reduced motion
    - On all four screens (shop floor, turntable, séance table, export sheet): complete the main task using only the keyboard with a visible focus; run a screen reader pass (NVDA on Windows) and note unlabelled controls or missing announcements, including the needle state, the step grid, solo and mute, the tempo message, the pads and the dialog; check 360 px width for horizontal scroll (the séance table grid may scroll inside its own card); switch on reduced motion and confirm the Summon rise becomes a fade of at most 200 ms and the tone arm and dust follow the existing rule
    - _Requirements: 1.16, 2.15, 2.16, 2.17, 3.6, 3.8, 4.10, 6.12, 7.15_

  - [ ] 14.8 MANUAL (g) - Export flow end to end
    - With the locally seeded cleared record from 14.1: open "Leave an offering", confirm the US dialog appears before any request (Network tab empty until confirmed), decline once and confirm nothing was requested, then confirm and export; check the provenance file is saved first and matches the Provenance_Route text, the WAV files are byte for byte the published files (compare SHA-256 with `Get-FileHash`), the file names carry artist, title, year and kind, and the names open and save on Windows. Fail one Stem on purpose (stop `cf dev` mid-download) and check the retry
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.12, 7.14_

  - [ ] 14.9 MANUAL (h) - Run the spike in Firefox and Safari
    - Chrome (Chromium 156) was run for task 6.2. Firefox and Safari were not available then. Run `npm run spike` and open `http://localhost:5199/` in each (Safari needs a Mac or iPhone with the repo; a non-localhost address is not a secure context), press "Run all panels", and record the verdict and numbers per panel in the Firefox and Safari rows of `.kiro/specs/record-shop/spike-notes.md` (and a line in `manual-checks.md`). Expect panel 1 to show one stray `AudioContext` closed at once, as in Chrome. A fail is recorded as found; if one appears, tell the owner, because the design's fallbacks (Tone on its own wrapper context, recorded pad pre-render, pads at unlocked rates only) then come back into play
    - _Requirements: 4.3, 4.9, 5.3, 6.11_

- [ ] 15. Deferred checklist and pipeline follow-up
  - [x] 15.1 Write the deferred checklist (not executable now)
    - Create `.kiro/specs/record-shop/deferred-checks.md` listing, each unchecked and marked DEFERRED until real stems exist, with the reason a fixture cannot cover it, every row of the design's "Only checkable once real stems exist" table: tempo-map accuracy; fold musically right; stretch artifacts on real vocals at 0.71 and 1.41; pitch within 10 cents on real material; stem decode time and memory for full-length stems; real click-to-sound latency on target devices; waveform appearance; chop feel; pad latency under 50 ms with a stretched phrase and the render time of a long phrase at 0.71; beat alignment to the grid (a downbeat or loop-point field may be needed from the pipeline); drum kit level against real stems; long-run sync and drift over 5 minutes; export of full-length WAVs in sequence; real artist and title strings in file names
    - Add the pipeline follow-up note at the end of the same file, and copy it to the design's "Open Decisions and Spikes" only as a pointer: the pipeline should compute waveform peaks overnight and publish them, so the browser no longer downloads and decodes the original a second time. This is recorded, not work in this spec
    - These items are not run by any task here
    - _Requirements: 9.5_

- [ ] 16. Final checkpoint - Everything green
  - From PowerShell run `npm test` (runs `vitest --run`), `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`
  - Run `git status --short src/rights tests/rights` and confirm it prints nothing, and confirm no commit was made by any task
  - Confirm no `cf deploy` and no `--remote` was run, and no Wrangler file exists
  - Ensure all tests pass, ask the user if questions arise.
  - The owner reviews and commits.
  - _Requirements: 9.7, 9.8, 9.9_

## Notes

- No task is optional: every test in the design is a required task, and no `*` marker is used, matching the catalog-api and rights-gate plans. Property tests for the pure modules (P10, P13, P20, P21, P22) are required.
- Each task references specific requirement criteria. Each property task carries its design property number, P-ID, R-ID tag and the criteria it validates.
- P-IDs in use elsewhere: rights-gate P1 to P5, P14, P16, P17, P24; catalog-api P6, P7, P11, P12, P15, P18, P19, P25. Search `tests/` for `^P<N>-` before adding any new record-shop property.
- Pure module tests run in the `node` Vitest project; `tests/worker/**` runs in workerd.
- Tasks 6.2 and 14.2 to 14.9 are MANUAL and are run by the owner. The agent does not run a browser, and records only what the owner reports.
- Task 15.1 is a record of work that cannot run until real stems exist. The pipeline follow-up (pipeline-computed peaks, which would remove the second download of the original) is a note only.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.7", "1.10", "1.12", "1.14", "1.16", "1.22", "1.24", "1.26"] },
    { "id": 1, "tasks": ["1.4", "1.5", "1.6", "1.8", "1.9", "1.11", "1.13", "1.15", "1.17", "1.18", "1.19", "1.23", "1.25", "1.27"] },
    { "id": 2, "tasks": ["1.20", "1.21", "1.28"] },
    { "id": 3, "tasks": ["3.1", "3.5"] },
    { "id": 4, "tasks": ["3.2", "3.6"] },
    { "id": 5, "tasks": ["3.3", "3.4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2"] },
    { "id": 8, "tasks": ["5.3", "5.4"] },
    { "id": 9, "tasks": ["6.1"] },
    { "id": 10, "tasks": ["6.2"] },
    { "id": 11, "tasks": ["6.3"] },
    { "id": 12, "tasks": ["8.1", "9.1", "9.3", "9.4", "9.5", "10.1", "10.3", "10.6", "10.7", "10.9", "11.1", "11.2"] },
    { "id": 13, "tasks": ["8.2", "9.2", "10.2", "10.8", "10.10", "11.3"] },
    { "id": 14, "tasks": ["9.6", "10.4", "11.4"] },
    { "id": 15, "tasks": ["9.7", "10.5", "11.5"] },
    { "id": 16, "tasks": ["9.8", "10.11"] },
    { "id": 17, "tasks": ["10.12"] },
    { "id": 18, "tasks": ["12.1"] },
    { "id": 19, "tasks": ["12.2", "12.3"] },
    { "id": 20, "tasks": ["14.1"] },
    { "id": 21, "tasks": ["14.2", "14.3", "14.4", "14.5", "14.6", "14.7", "14.8", "14.9"] },
    { "id": 22, "tasks": ["15.1"] }
  ]
}
```
