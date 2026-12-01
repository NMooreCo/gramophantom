# Mixing Desk: notes

## Summary (read this first)

Everything below this section is the working record, kept as written. This section collects it for a reviewer. Section names in brackets point to the task sections further down.

### Step 10 results

| Task | Result | Counts and sizes |
|---|---|---|
| 10.1 Typecheck | Pass (exit 0) | App, worker, cli and spike projects, no error. |
| 10.2 Full suite | Pass (exit 0) | 310 files, 2870 tests passed, 1 todo (2871), 129.31 s. P103 alone: 6 tests, 100.97 s. |
| 10.3 Build | Pass (exit 0) | Worker 842.73 kB. Client 1199 modules, 13 chunks. Entry 275.18 kB (86.13 kB gzip by vite). SeanceTable 337.25 kB (106.35 kB gzip by vite). |
| 10.4 Bundle check | Pass | Entry 275184 B raw (unchanged), gzip 85224 B (+3 B) against budget 93184 B. SeanceTable 337258 B raw, 105421 B gzip (+11777 B, 11.5 KiB, limit 40 KiB). Desk marker only in the SeanceTable chunk. |
| 10.5 Licences | Pass (exit 0) | Four typefaces under SIL OFL. Two existing allowed sharp exceptions. No dependency added. |
| 10.6 Browser check, earlier features | Pass | "All checks passed." |
| 10.7 Look v2 screenshots | Pass | 30 of 30 OK, 30 PNG files. |
| 10.8 First-visit | Pass | 53 checks, 0 failed. |
| 10.9 Guest scenario | Pass | 103 of 103 checks. |
| 10.10 Song shelf | Pass | 29 checks, 0 failed. |
| 10.11 First-load "after" | Pass | All checks passed. Figures in the next table. |
| 10.12 Desk browser scenario | Pass | 45 checks: 42 passed, 0 failed, 3 not-run (two "bounce at 1280 only" notes, one reproducibility measurement). |

No step-10 task needed a fix to the app or to a script.

### Requirement 15.9, "before" (task 1.2) and "after" (10.11)

Reference machine: Windows 11 Pro, Intel Core Ultra 9 285K, 63 GB RAM, Node 22, headless Edge. Throttle: 1.6 Mbps down, 750 kbps up, 150 ms RTT, CPU 4x slower. Medians of 3 runs per viewport.

| Figure | Before | After | Change |
|---|---|---|---|
| Entry chunk raw | 275184 B | 275184 B | 0 B |
| Entry chunk gzip | 85221 B | 85224 B | +3 B |
| Entry JS transferred before idle | 85265 B | 85268 B | +3 B |
| All bytes before idle | 260942 B | 261041 B | +99 B |
| Seance_Chunk raw / gzip | 299747 / 93644 B | 337258 / 105421 B | +37511 / +11777 B |
| CLS median 1280x800 | 0 | 0 | 0 |
| CLS median 360x780 | 0.0001 | 0.0001 | 0 |
| FCP = LCP median 1280x800 | 1508 ms | 1492 ms | -16 ms |
| FCP = LCP median 360x780 | 1548 ms | 1464 ms | -84 ms |

### Measured times

- Longest Room (`picture-palace`, 48 kHz) generation: 20.3 ms, best of three after a warm-up, budget 250 ms [Task 2.8].
- 64-strip `apply` with one changed Level: 0.027 to 0.029 ms, best of 25 runs, three vitest runs, budget 5 ms [Task 6.4]. This was measured on stand-in nodes. It is not a real AudioContext measurement, which adds the browser's own parameter-scheduling cost.
- P103 against the existing Bounce tests: P103 takes about 97 to 101 s. The existing Bounce tests together take 8.92 s, so the limit (plus 50 percent) is 13.4 s. R17.9 is not met. Decision taken: keep 100 runs and full byte coverage, and accept the run time [Task 4.8].

### Existing tests that change

The final table is the section "Existing tests that change" below. Its Done column is filled for every row, and a row for `tests/app/build/bundle-scan.test.ts` was added at the end because 9.5 edited it without a listing. No assertion is weakened.

### Deviations from the design or the requirements

- R17.9, P103 run time about 97 to 101 s against 13.4 s; coverage kept [Task 4.8].
- R15.2, entry gzip is +3 B (raw identical); owner decision [10.4, 10.11].
- R8.16 against R7.7, R8.6 and R8.8 (P105): a file with no send has no Room tail, so a source ringing past the Song's end is cut from its own file and sounds in the full render's tail. Kept as built [Task 4.10, deviation 1].
- P105 skips cases where the sum reaches full scale, because Float32 rounding above 1.0 exceeds the 1 / 2^23 tolerance. Tolerance unchanged [Task 4.10, deviation 2].
- R8.4 against R8.17 (P106): reading of minus infinity. The reference keeps the same silent-by-Level status, other Levels become 0 [Task 4.11].
- Browser bounces are not byte-reproducible (Tone noise, at most 15 steps of 24 bits). The browser default-mix bounce is compared with the untouched-desk bounce within that noise floor only. Byte identity stays with the Node tests [9.6, orchestrator note after 9.6, 10.12].
- R17.5 layout checks (widths, page scroll, 44 px) moved from the component test to the browser scenario, because the repo has no DOM or layout in tests [Task 7.6, Task 9.6].
- Reduced motion: the computed duration is 0.2 s, from the global `base.css` rule, so the planned check for `0s` was replaced by a check that no moved property transitions. The meter has no transition [Task 9.6].
- R11.1: the strip meter taps the head (after Level, before Pan), not "after Level and Pan" [Task 6.3, deviation 2].
- `--desk-strip-h` raised from 400px to 832px, estimated from CSS and not measured in a browser [Task 7.2].
- Strip heads are created on first use, not from the start; `deskOut` exists from the start [Task 6.3, deviation 1].
- Strip-level tokens: 13 desk tokens added as aliases; the fader groove is not a contrast pair (its channel edge is tested), and the desk sizes got their own multiple-of-8 test [Task 7.1].
- `MeterClock.clear(key)` ("Clear over") was added, replacing the first plan in which the meter cleared only its own DOM [Task 7.4 follow-up].
- `createStemBounceRun` takes `getDry` as a trailing parameter, default `() => false` [Task 4.6].
- All-silent stem refusal shows only the existing message, not the skipped list [Task 7.5].
- Phrase_Selection pads, previews and audition parts join `desk.sum` because they belong to no Mix_Track [Task 6.5].
- With no master chain the kit goes through `out` instead of straight to `destination`; tests only, production always has a chain [Task 6.5].
- `serializeProject` writes keys in a fixed order (a defect fix, see below) [Task 2.13].
- Other recorded deviations, one line each:
  - Goldens store 1024-byte block hashes, so a mismatch names a block, not the byte [Task 1.1].
  - `frozenRun.ts` parametrised with `runFixtures(impl)`; fixtures unchanged [Task 4.1].
  - `deskPlanFor` returns a `DeskPlan` with `build(ctx, dest)`; a `RouteId` type was added [Task 4.1].
  - `roomBuffers` returns Float32Arrays, not an AudioBuffer [Task 4.2].
  - `stripNeverPlays` has an optional fifth parameter for unavailable guests [Task 2.18].
  - `valueText` added to `deskText.ts` for the R13.9 comma form [Task 2.15].
  - `MeterClock.add` has an optional fourth argument for analyser teardown [Task 6.1].
  - `silentRecords` is exported from `bounceRun.ts` [Task 4.6].
  - P103: migration and set-back cases compare the full Bounce only, use the migrated tempo and drum pattern, and tempo is 180 to 240 BPM [Task 4.8].
  - P104: a Pan other than 0 changes a file from mono to stereo; the converse is compared with the strip-silenced Mix; two extra inaudible cases covered [Task 4.9].
  - `UseProject.loadId` added so an Undo cannot cross a song switch; `UseTable` gained desk calls; `SeanceTable` `projectForFile` deps include `project.mix` [Task 7.3].
  - A removed Track's strip stays in memory and is dropped on save [Task 7.3].
  - A disabled strip keeps "Reset strip" live; `MixStrip` takes `silencedBySolo` as a boolean [Task 7.2].
  - `ConfirmUs` gained a `children` slot; the "Dry stems" state is a module-level variable, off on every load; dialog statements are cached per phase [Task 7.5].
  - Gesture, Undo and song-switch checks listed for 7.6 are covered by `useDesk.test.tsx`; the R16.4 no-network check is a static scan [Orchestrator note after 7.6].
  - `check-bundle.ts` desk marker has a presence check like the guest and table markers [Task 9.5].

### Defects found in existing code (Requirement 16.7)

- `src/app/audio/projectSchema.ts`, `serializeProject`: it spread `...rest` of its input, so the text depended on the input's key order. Fixed with a fixed key order (format, schemaVersion, recordId, tempo, banks, scenes, song, patches, guests, mix) [Task 2.13].
- No others in existing `src/` code. A search of this file for "defect" and "bug" finds only: two test-side faults (the P103 neutral-Mix fixture [Task 4.8], the P104 hat-peak assumption [Task 4.10 follow-up], both fixed in the tests), a generator fault in P107 (fixed in `tests/app/desk-generators.ts`), a stand-in rounding fault in P105 (fixed in `deskBounceHelpers.ts`), and "no bug found" notes for `deskText.ts` and `deskGraph.ts`.

### Pre-existing issues seen, not caused by this spec

- `tests/app/audio/patchFile.test.ts` ("export then import (R7.8) returns equivalent Patches") failed once in a full run and passed 30 of 30 reruns. It belongs to the song-builder spec; not investigated further [Task 4.10 follow-up].
- `it.todo("live Tone drums versus offlineDrums ...")` in `tests/app/engine/bounce-parity.test.ts`: a browser-check placeholder from an earlier spec, the one todo in the suite [10.2].
- Tone noise in browser bounces: the Tone drum voices make two bounces of the same desk differ by up to 15 steps of 24 bits (about -115 dBFS). The default path adds no desk node, so this predates the desk; the line was not traced [9.6].

### Left open for the owner

- R15.2: whether the +3 B entry gzip (raw identical, caused by lazy chunk hash text) is accepted [10.4].
- R17.9: whether to raise the limit for P103 or trim its variants [Task 4.8].
- Whether a stateful component renderer (effects and state) is wanted for panel tests [Task 7.6].
- The P105 tail clash (R8.16 against R7.7, R8.6, R8.8) [Task 4.10].
- `--desk-strip-h` (832px) is an estimate to tune against the screenshots.
- Nothing is committed or staged. The owner commits after review.

### Test sub-tasks, scope and git

- No test sub-task was left optional.
- Nothing under `src/rights`, `tests/rights` or `src/worker` changed (checked by `tests/app/desk-scope.test.ts`, and `git status --porcelain` lists no such path).
- `package.json` dependencies are unchanged (`tests/app/desk-package-deps.test.ts`; `package.json` is not in `git status`).
- No git commit and no staging was made.

### New and changed files (from `git status --porcelain`)

Changed (`M`):

- Audio logic: `src/app/audio/guestProvenance.ts`, `level.ts`, `projectMigrate.ts`, `projectSchema.ts`, `wav.ts`.
- Engine: `src/app/engine/bounce.ts`, `stemBounce.ts`, `tableCore.ts`.
- App library: `src/app/lib/projectState.ts`.
- Screens: `src/app/screens/ExportSheet/ConfirmUs.tsx`; `src/app/screens/SeanceTable/BounceDialog.tsx`, `SeanceTable.tsx`, `bounceDialog.css`, `bounceRun.ts`, `guestBounce.ts`, `useProject.ts`, `useScenes.ts`, `useTable.ts`.
- Styles: `src/app/styles/tokens.css`.
- Scripts: `scripts/check-bundle.ts`.
- Tests: `tests/app/P50-migration-lossless.property.test.ts`, `P73-guest-migration-lossless.property.test.ts`, `P92-take-invariants.property.test.ts`, `a11y/song-builder.test.tsx`, `audio/projectMigrate.test.ts`, `audio/projectSchema.test.ts`, `build/bundle-scan.test.ts`, `colour.test.ts`, `components/ProjectFileBar.test.tsx`, `components/announcements.test.tsx`, `components/section-options.test.tsx`, `engine/tableSynth.test.ts`, `generators.ts`, `lib/projectFile.test.ts`.

New (`??`):

- Audio logic (`src/app/audio/`): `deskKeys.ts`, `deskModel.ts`, `deskText.ts`, `meterMath.ts`, `mixParams.ts`, `mixSchema.ts`, `mixTracks.ts`, `panLaw.ts`, `roomImpulse.ts`.
- Engine (`src/app/engine/`): `deskGraph.ts`, `deskOffline.ts`, `meterClock.ts`, `roomCache.ts`.
- Screens (`src/app/screens/SeanceTable/`): `DeskResetConfirm.tsx`, `DeskSlider.tsx`, `MixPanel.tsx`, `MixStrip.tsx`, `PeakMeter.tsx`, `bounceFacts.ts`, `mixpanel.css`, `useDesk.ts`.
- Scripts: `scripts/capture-bounce-goldens.ts`, `scripts/check-desk-scenario.ts`.
- Property tests (`tests/app/`): `P99` to `P111` (13 files).
- Unit and component tests: `tests/app/audio/` (`deskModel`, `deskText`, `meterMath`, `mixParams`, `mixSchema`, `mixTracks`, `roomImpulse`), `tests/app/components/` (`BounceDialog.desk`, `DeskStripParts`, `MixPanel`), `tests/app/engine/` (`bounceDefaultPath`, `bounceDesk`, `deskGraph`, `deskOffline`, `frozen-reference`, `meterClock`, `stemBounceDesk`, `tableCore.desk`), `tests/app/screens/` (`bounceDialogFacts`, `guestBounceDesk`, `useDesk`), and `tests/app/desk-literals`, `desk-package-deps`, `desk-scope`, `desk-static-scan`.
- Test support: `tests/app/desk-generators.ts`, `tests/app/engine/deskBounceHelpers.ts`, `tests/app/engine/frozenRun.ts`, `tests/app/engine/frozen/` (Frozen_Reference), `tests/app/fixtures/package-deps-before.json`.
- Spec folder: `.kiro/specs/mixing-desk/` (notes, config, and the `checks/` folder, whose contents are screenshots and result files from the browser checks: `check-browser`, `desk-scenario`, `first-load`, `first-visit`, `guest-scenario`, `look-v2-shots`, `song-shelf`).

## Base commit (used by the scope scan in task 9.4)

`4e7e5cf8cbf5b057cefb0b2c544981db31b2f03c` (recorded in task 1.1; `git status --porcelain -- src` was empty when task 1.2 ran).

The Frozen_Reference commit in `tests/app/engine/frozen/frozen-manifest.json` was re-pointed to `97b7018b0887af24f764258513a49685fb782560` after the history rewrite of 26–30 November 2026 changed every commit hash. The src tree is byte-identical (both map to tree `8d72ca9b2c507d4c01afd26761300ab6065006a7`).

## Existing tests that change

Listed here before they are edited. Fill the "Done" column as each edit is made.

| Test | Change | Reason | Done |
|---|---|---|---|
| `tests/app/audio/projectSchema.test.ts`, `projectMigrate.test.ts`, `tests/app/lib/projectFile.test.ts`, `tests/app/a11y/song-builder.test.tsx`, `tests/app/components/announcements.test.tsx`, `section-options.test.tsx`, `ProjectFileBar.test.tsx`, `P92-take-invariants.property.test.ts` | Fixtures that spell `schemaVersion: 3` for a `ProjectFile` move to `schemaVersion: 4` with `mix: DEFAULT_MIX`, or build through one helper. | `ProjectFile` is now version 4. | Done (2.12). `projectMigrate.test.ts` expects 4; the "different version is refused" cases in `projectSchema.test.ts` and `projectFile.test.ts` now use 5. |
| `tests/app/P73-guest-migration-lossless.property.test.ts` | Its expectation `{ ...v2, schemaVersion: 3, guests: [] }` is checked against `migrateV2(v2)`, and a second expectation for `migrateProject(v2)` adds `schemaVersion: 4, mix: DEFAULT_MIX`. | `migrateProject` now ends at version 4. The v2 to v3 step is unchanged. | Done (2.12). `migrateV2` expectation kept; v1 test expects version 4 and `mix`. |
| `tests/app/generators.ts` (`projectFile()`, `guestProject()`) | Build `schemaVersion: 4` with `mix: DEFAULT_MIX` instead of version 3. | Added by 2.11: `ProjectFile` is now version 4. | Done (2.12). `projectFileV2()` also strips `mix`. |
| `tests/app/P50-migration-lossless.property.test.ts` | Keeps v2 to v3 expectation on `migrateV2`, adds the v4 expectation for `migrateProject`. | `ProjectFileV3` was passed where `ProjectFile` is expected. | Done (2.12). |
| `tests/app/engine/tableSynth.test.ts` ("builds the drum kit on the master chain input, not the destination"; "puts synths and the master gain through the master chain") | The kit's destination is now `deskOut` (`desk.sum`), which connects to the chain input; the synth part's destination is its desk head. The tests assert the same things one hop later: the kit node and the part's head both reach `chain.input` through `deskOut`, and `chain.output` connects once. | Added by 6.5: `master` no longer feeds the chain, `deskOut` takes its place (design, "Live graph"). The subject (which node connects to the chain input) changed. | Done (6.5). |
| `tests/app/colour.test.ts` | Adds a "Mixing desk contrast" block: fader edge on surfaces and groove (3:1), cap mark on the cap's gradient stops (3:1), cap mark on the groove (3:1), every glow on the meter ground (3:1), `--parchment` on `--meter-over` (4.5:1), Room selector edge on surfaces (3:1); and a block checking the new desk sizes are multiples of 8 px (44 px minimum for the cap). Nothing existing is edited. | Task 7.1: each new colour pair of the desk is added to the contrast test (R12.3). | Done (7.1). |
| `tests/app/build/bundle-scan.test.ts` | Adds a "desk marker" case (a leak in an eager chunk is reported; a marker only in a lazy chunk is not). Nothing existing is edited. | Task 9.5: `check-bundle.ts` gained `DESK_MARKERS`. | Done (9.5). Added in the final review of this file: it was edited but not listed before. |
| 	ests/app/engine/meterClock.test.ts (helper `sink()`) | The helper gains an `idle` call counter and records the order of calls; no existing assertion changes. New cases: `setRunning(false)` and `dispose` call `idle()` after the silent `set`, `clear()` and a playing silent frame do not, a failed sink gets no `idle()`. | 12.1: `MeterSink` gains an optional `idle()`. | Done (12.1). |
| `tests/app/components/MixPanel.test.tsx`, `DeskStripParts.test.tsx` | No existing expected text changes (they assert the name `Voice peak`, `role=meter`, min/max/now -60, none assert the old `-inf` or `minus infinity decibels`). Added: the `peak` caption, the idle `—` and the `no reading` `aria-valuetext` in the markup. | 12.1: idle readout and caption. | Done (12.1). |
| `tests/app/components/PeakMeter.test.tsx` (new) | New file: drives `bindMeterSink` with plain objects: `—` on idle, live dB and `-inf` for a silent playing frame, `no reading` aria text, one aria write a second with the trailing write. | 12.1. | Done (12.1). |
| `tests/app/audio/projectMigrate.test.ts` ("the largest valid Project serialises to under 1 MB and validates") | The Project's `mix` changes from `DEFAULT_MIX` to a maximal Mix: 64 strips for Tracks the Project has (26 banks, 8 guests, `original`, `drums`, 4 parts, 24 lanes), every value off default and long, a long Master_Level, room `picture-palace`. Adds 8 Guest_Entries (100-character ids, 120-character text, 12 stems) that the Pads borrow from, so the guest strips survive. Adds checks: parse ok, 64 strips, `serialize(parse(text)) === text`. The under-1 MiB and validates assertions stay. | 12.3: with `DEFAULT_MIX` the case no longer proved the biggest file stays under 1 MiB. | Done (12.3). |

No assertion is weakened.

## Baselines (task 1.2, before any `src/` edit)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (exit 0): app, worker, cli and spike projects. |
| `npm test` | Passed (exit 0): 273 files passed, 2445 tests passed, 1 todo (2446). No pre-existing failures. |
| `npm run build` | Passed (exit 0). |
| `npm run check:bundle` | Passed. |

### Bundle sizes (from `check:bundle`, bytes)

| Chunk | Raw | Gzip |
|---|---|---|
| Entry `assets/index-pbRE7MzN.js` | 275184 | 85221 (budget 93184) |
| Seance_Chunk `assets/SeanceTable-BMo6Hz1x.js` | 299747 | 93644 |

Other chunks, for reference: `table-CbgqNGBC.js` 361484 raw / 86549 gzip (Tone, loads on demand), `SignalsmithStretch-DjTVxuJv.js` 99173 / 43752, `waveform-D8psxFOM.js` 53330 / 15361, `Turntable-DCqFaohF.js` 21124 / 7074.

### First-load check ("before")

Command: `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/mixing-desk/checks/first-load`. Dev_Server on 5173 was reachable. All checks passed. Output in `.kiro/specs/mixing-desk/checks/first-load/` (`summary.md`, `results.json`, screenshots).

- Entry chunk transferred (JS before idle, gzip): 85265 B (83.3 KiB), same at both viewports.
- Seance_Chunk: not loaded on first load; its size is the `check:bundle` figure above (299747 raw, 93644 gzip).
- All bytes before idle: 260942 B (254.8 KiB).
- Cumulative layout shift (median): 0 at 1280x800; 0.0001 at 360x780.
- FCP / LCP medians: 1508 ms at 1280x800; 1548 ms at 360x780.
- Reference machine: Windows 11 Pro, Intel Core Ultra 9 285K, 63 GB RAM, Node v22.23.4, headless Edge. Throttle in the script: 1.6 Mbps down, 750 kbps up, 150 ms RTT, CPU 4x slower.

### Dependencies snapshot

`tests/app/fixtures/package-deps-before.json` holds the `dependencies` and `devDependencies` of `package.json` as they were at the base commit.

## Deviations and results

### Task 1.1 deviations

- Goldens also store 1024-byte block hashes, so a mismatch names the first differing 1024-byte block, not the exact byte offset.
- Manifest hashes normalise CRLF to LF before hashing.
- `scripts/capture-bounce-goldens.ts` imports `frozenRun.ts` through a variable path so it typechecks under `tsconfig.cli.json`.

### Task 1.2

- No pre-existing test failures.
- No deviations.

### Task 2.1 (`src/app/audio/deskModel.ts`)

- Purity list: `tests/app/audio/purity.test.ts` builds its list with `readdirSync("src/app/audio")`, so the new file is picked up with no edit. The test reports `deskModel.ts` with no violations (118 tests pass).
- Signatures the design leaves open, chosen here: `snapLevel(db)`, `snapWhole(value, min, max)`, `parseLevelText(text): number | null`, `parseWholeText(text, min, max): number | null` (null means refused, keep the stored value). `snapLevel` keeps `-Infinity` and gives 0 for NaN; a finite value below -60 clamps to -60 (only typed `-inf` or the keyboard step function gives minus infinity). Results never return `-0`.
- Extra exports beyond the design list: `LEVEL_FLOOR`, `LEVEL_MAX`. `normalizeMix` snaps every value, drops default strips, keeps the last entry for a repeated id, sorts by id, and sets an unknown room to `off`. It keeps strips for tracks the Project no longer has.
- `npx tsc --noEmit -p tsconfig.json` passes.

### Task 2.2 (`tests/app/desk-generators.ts`, `tests/app/audio/deskModel.test.ts`)

- Version 4 Project generator: added now, not deferred to 2.11. `projectV4()` composes the existing `projectFile()` (version 3) with `deskMix()`, and is typed with a local `GenProjectV4 = Omit<ProjectFile, "schemaVersion"> & { schemaVersion: 4; mix: DeskMix }` so it compiles while `ProjectFile` is still version 3. It is marked with a "TASK 2.11 NOTE" comment. Task 2.11 must swap `GenProjectV4` for `ProjectFile` once the schema is version 4. Also exported: `projectV4Default()`, `projectV1/V2/V3` (re-exports of the existing generators).
- Other generators: `level`, `finiteLevel`, `pan`, `roomSend`, `room`, `mixTrackId`, `deskStripEntry`, `deskMix(maxStrips)`, `nonDefaultDeskMix`, and for P107 `damagedNumber`, `damagedValue`, `damagedMix`, `damagedProject`. `deskMix` builds canonical form itself (unique ids, sorted, non-default, on-step values), not through `normalizeMix`.
- `npx vitest --run tests/app/audio/deskModel.test.ts`: 17 tests pass. `npm run typecheck` passes.
- No deviations from the Standing rules. `generators.ts` was not edited.

### Task 2.3 (`src/app/audio/panLaw.ts`)

- `panGains(pan)` as the design gives it: NaN is 0, clamp to -100..100, exact (1, 1) at 0, (√2, 0) at -100, (0, √2) at 100, otherwise `√2·cos θ` and `√2·sin θ`. Only export is `panGains`.
- Purity list: picked up automatically by `readdirSync`; the purity test reports `panLaw.ts` with no violations (119 tests pass). `npm run typecheck` passes.
- No deviations from the Standing rules.

### Task 2.5 (`src/app/audio/level.ts`)

- Appended `LEVEL_FLOOR_DB`, `LEVEL_MAX_DB`, `levelToGain`, `gainToLevel` and `peakGuardCommon`. `peakOf`, `sliceLevels`, `spanPeak` and `peakGuard` are not edited.
- One source of truth: `deskModel.ts` keeps the literals `LEVEL_FLOOR` (-60) and `LEVEL_MAX` (6). `level.ts` imports them and exports `LEVEL_FLOOR_DB` and `LEVEL_MAX_DB` as aliases. The import sits in the appended block (after the old code), so the existing part of the file stays byte-identical. `deskModel.ts` has no imports, so there is no cycle.
- `levelToGain` NaN gives 1, `gainToLevel` NaN gives 0, as the design says. `gainToLevel(+Infinity)` gives 6.
- Frozen_Reference test (7), level, purity (119) and deskModel tests pass; `npm run typecheck` passes.

### Task 2.8 (`tests/app/P101-room-impulse.property.test.ts`, `tests/app/audio/roomImpulse.test.ts`)

- Generation time of `picture-palace` at 48 kHz: 20.3 ms (best of three after one warm-up call, Node 22, reference machine above). Budget 250 ms.
- Decay ordering is checked on the measured Schroeder RT60 (T30 x 2, both channels) and on nominal `ROOM_SPECS` `rt60S`, both strictly increasing, not equal to nominal.
- P101 runs 100 runs per property over room and rate pairs; impulses are cached per room and rate, and determinism compares against two fresh calls.
- Purity test still passes. No deviations.

### Task 2.11 (`src/app/audio/mixSchema.ts`, version 4 Project_File)

- `mixSchema.ts`: `validateMix(raw, { bankIds, guestIds })` returns `{ ok: true, mix } | { ok: false, reason: "field-out-of-range", message }`; `mixToStored`; types `StoredMix`, `StoredStrip`, `StoredLevel`, `KnownTracks`, `MixResult`; re-exports `MAX_MIX_STRIPS` (defined in `deskModel.ts`). Imports only from `src/app/audio/` (`deskModel`, `guestEntry`). In-range values that are off the step are kept as written (the design lists no refusal for them).
- `projectSchema.ts`: `PROJECT_SCHEMA_VERSION = 4`, `ProjectFileV3` exported, `ProjectFile` is `Omit<ProjectFileV3, "schemaVersion"> & { schemaVersion: 4; mix }`, `serializeProject` writes `mix` last after `guests`, `dropDanglingRefs` drops strips for missing banks and guests, `bad-schema-version` names the number for a version above 4 or a non-integer number. `projectMigrate.ts`: `migrateV2` returns `ProjectFileV3`, new `migrateV3`, `migrateProject` chains 1 to 2 to 3 to 4. `projectState.ts` `initialProject` and `useProject.build` set `mix: DEFAULT_MIX` (task 7.3 makes `build` read live state).
- `tests/app/desk-generators.ts`: `GenProjectV4` removed, `projectV4` and `projectV4Default` are typed `ProjectFile`; `projectV3` is now typed `ProjectFileV3` (it strips any `mix` from `projectFile()`).
- Passing: `purity.test.ts`, `frozen-reference.test.ts`, `deskModel.test.ts` (146 tests). No frozen file imports `projectSchema` types; none broke.
- `npm run typecheck`: no error under `src/`. Errors only in tests that task 2.12 updates: `tests/app/generators.ts` (`projectFile()` still builds version 3, line 482), `P50-migration-lossless.property.test.ts`, `P92-take-invariants.property.test.ts`, `a11y/song-builder.test.tsx`, `audio/projectMigrate.test.ts`, `audio/projectSchema.test.ts`, `components/ProjectFileBar.test.tsx`, `components/announcements.test.tsx`, `components/section-options.test.tsx`, `lib/projectFile.test.ts`.
- Failing at run time (expected until 2.12): `projectSchema.test.ts` (4), `projectMigrate.test.ts` (3), `ProjectFileBar.test.tsx` (6), `section-options.test.tsx` (1), `announcements.test.tsx` (1), `song-builder.test.tsx` (1), `P50-migration-lossless` (1), `P73-guest-migration-lossless` (4), `lib/projectFile.test.ts` (12). `P92` has a type error only (it was in the run list and not reported failing).
- Additions to the "Existing tests that change" table for 2.12: `tests/app/generators.ts` (`projectFile()` and `guestProject()` return version 3 values typed `ProjectFile`; type them `ProjectFileV3` or add `mix`) and `tests/app/P50-migration-lossless.property.test.ts` (passes a `ProjectFileV3` where `ProjectFile` is expected).

### Task 2.13 (P107, storage and migration)

- **Owner decision:** the owner rejected the first draft, which compared `serialize(parse(serialize(p)))` against itself on a second pass ("once parsed, the text is canonical and stable") and hid non-canonical generator output behind a local `fitMix` remapper. The rule is: for every valid version 4 Project, `parseProjectText(serializeProject(p))` equals p and `serializeProject(parsed) === serializeProject(p)` on the first pass. A second-pass check is not accepted. `fitMix` is removed.
- **Counterexample 1** (seed 1739865162, shrunk 27 times): a Project with one bank `b1`, empty pads, 8 null scenes, empty song, patches and guests, the Default_Mix, built with `schemaVersion` as the last key. The parsed Project was equal but the text differed: `serialize(p)` put `schemaVersion` after `patches` (the generator's key order), and `serialize(parsed)` put it right after `format`.
- **Cause 1:** `serializeProject` spread `...rest` of its input, so the text depended on the input's key order. Defect in `serializeProject`, not the generator.
- **Fix 1:** `serializeProject` in `src/app/audio/projectSchema.ts` now writes the keys in a fixed order (format, schemaVersion, recordId, tempo, banks, scenes, song, patches, guests, mix).
- **Counterexample 2** (seed 1389526570, shrunk 33 times): `mix.strips = [{id:"part:4", level:0, pan:0, send:0, mute:true, solo:false}]`, `master: -Infinity`, room `off`, on a one-bank Project. Parsing failed (`back.ok` false).
- **Cause 2:** the generator was wrong. `projectV4()` paired any Project with a mix of random ids (`part:4`, banks, guests and lanes the Project does not have).
- **Fix 2:** `tests/app/desk-generators.ts`: new `deskMixFor(ids)` and `projectV4()` rebuilt on `guestProject()`. The mix is drawn only from the Project's own Tracks (`original`, `drums`, up to 4 lanes, its banks, `part:0..3`, the guests its Pads borrow), non-default strips, unique, sorted. The Project is assembled in the parser's key order. `deskMix`, `mixTrackId` and the other generators are unchanged.
- **Result:** P107 passes with 100 runs for every property (timeout 120 s kept). Example test added in `tests/app/audio/mixSchema.test.ts` for the normalising case (missing bank dropped, strips sorted, default strip dropped, then exact round trip). All 21 test files that use `serializeProject` or `projectV4` pass; `npm run typecheck` is clean.

### Task 2.14 (`src/app/audio/deskText.ts`)

- Exports: `ROOM_LABELS`, `formatLevel`, `formatPan`, `formatSend`, `levelWords`, `panWords`, `sendWords`, `announceText(name, control, spoken)`, `skipReasonText(reason: SilentReason)`. Type-only imports from `deskModel.ts` and `mixParams.ts`.
- `announceText` joins with spaces ("Voice level minus 3.5 decibels", R2.10). The accessible name of R13.9 has a comma ("Voice level, minus 3.5 decibels"); the component builds that as `${name} ${control}, ${spoken}`. The design lists no helper for it, so none was added.
- `skipReasonText` maps `muted` to "muted", `solo-elsewhere` to "solo on another strip", `level-off` to "level at minus infinity".
- Purity list is picked up by `readdirSync`; the purity test passes (123 tests). `npm run typecheck` passes.
- No deviations from the Standing rules.

### Task 2.15 (`tests/app/audio/deskText.test.ts`)
- Added a pure helper `valueText(name, control, spoken)` to `src/app/audio/deskText.ts`, returning `${name} ${control}, ${spoken}` (the R13.9 comma form). It supersedes the 2.14 note that no helper was added: the component should call `valueText` for `aria-valuetext`, so the test and the component share one definition.
- Tests cover every exact string in the task, the five R13.9 strings, -0 inputs (`formatLevel`, `formatPan`, `formatSend`, `levelWords`, `panWords`, `sendWords`) and levels -0.5, 6 and -60. No bug found in `deskText.ts`.

### Task 2.18 (`src/app/audio/mixTracks.ts`)

- Imports only from `src/app/audio/` (`bounceSchedule`, `deskModel`, `guestEntry`, `guestProvenance`, `padBank`, `padStepRow`, `stemPartition`, `trackPlan`, `songTimeline`). No type from `screens/` was needed. `Song` is the existing `songTimeline` type.
- `deskStripsOf(rows, guests)` returns `MixTrackId[]` (ids only). Rows are taken structurally (`Pick<TrackRow, "id">`), guests as `Pick<GuestEntry, "id">`. Guest ids are `guest:<id>`, after all rows, repeated ids kept once. Transitions never appears because `tracksOf` has no such row. Greyed lanes keep their entry.
- `stripOfEvent(event, banks)` as in the design. Row ids match the bounce: `trackOfEvent` in `stemPartition.ts` gives `drums`, `bank:<id>`, `part:<i>`, and the strip differs only for a borrowed slice (`guest:<record>`).
- `soundingStrips(events, laneKinds, banks, unavailable, only?)` returns `Set<MixTrackId>` (the type `outputPlan`/`needsDesk` take). `only` is a `BounceTrackId`; events are filtered by `trackOfEvent(e) === only`, so a bank file keeps the guest strips its Pads borrow. `"transitions"` gives an empty set. A lane kind `original` maps to `original`.
- `stripNeverPlays(song, ctx, events, id, unavailable?)`: one optional fifth parameter beyond the design's four, so a guest whose record is unavailable reads as playing nothing. Host Tracks use `cellState` over the Song's Sections; a bank also needs one own host (non-borrowed, non-original) pad hit in `events`.
- Purity list: picked up by `readdirSync`; `purity.test.ts` reports `mixTracks.ts` with no violations (125 tests pass). `npm run typecheck` passes. No deviations from the Standing rules.

### Task 2.20 (`src/app/audio/meterMath.ts`)

- Exports: `OVER_HOLD_MS` (1000), `MeterState` (`{ db, over, lastOverMs: number | null }`), `METER_CLEAR`, `peakToDb(peak)`, `barFraction(db)`, `meterStep(prev, peak, nowMs): MeterState`, `meterClear()`. The design names only the first three functions; the state shape, `METER_CLEAR` and `meterClear` are choices made here. Imports only `LEVEL_FLOOR` and `LEVEL_MAX` from `deskModel.ts`, so the bar range has one source.
- `peakToDb`: 0, negative, NaN and non-finite give -Infinity (including +Infinity, per the task text). `barFraction`: linear from -60 (0) to +6 (1), -Infinity and NaN give 0.
- Hold rule: the mark is on while `nowMs - lastOverMs <= 1000` (R11.9 says "at least 1 second", so at exactly 1000 ms it is still on). A peak above 1 sets `lastOverMs = nowMs`. A non-finite peak never starts a hold. A clock that runs backwards keeps the mark on. Once the hold ends, `lastOverMs` is null.
- Purity list: picked up by `readdirSync`; `purity.test.ts` reports `meterMath.ts` with no violations (126 tests pass). `npm run typecheck` passes. No deviations from the Standing rules.
- Checkpoint 3: `npm run typecheck` passed (exit 0). `npx vitest --run` over tests/app/audio, P100, P101, P102, P107, P110 and frozen-reference (plus the eight named audio test files, all present): 57 files, 678 tests, all passed. No fixes needed.

## Task 4.1: deviations

- `tests/app/engine/frozenRun.ts` (not one of the four frozen files, not the manifest or goldens) was parametrised: new `FixtureImpl` and `runFixtures(impl)`; `runFrozenFixtures()` now calls it with the frozen modules, and `frozenDeps` is exported. Fixtures and output are unchanged. This lets the new `tests/app/engine/bounceDefaultPath.test.ts` run the real src modules on the same fixtures and compare with `bounce-goldens.json`.
- `deskPlanFor(input, schedule, plans, opts)` returns a `DeskPlan` or `undefined` (always `undefined` until task 4.2). The design says it is called with the context unknown, so `DeskPlan` carries `build(ctx, dest)`, called once `dest` exists, and `tailSeconds` and `channels` for the context. 4.2 should implement `build` with `buildOfflineDesk`.
- Added a `RouteId = MixTrackId | "transitions"` type, since risers route to the sum and "transitions" is not a Mix_Track_Id.
- Desk path only: a null route for drums skips building the kit; pads route to `guest:<record>` when the slice has a record, else `bank:<id>`.
- `renderChannels` takes the `planned` pair like `renderTrack`.

## Task 4.2: deviations and choices

- `roomBuffers(room, sampleRate)` returns the cached `{ left, right }` impulse (Float32Arrays), not an `AudioBuffer`. `deskOffline.ts` makes the 2-channel `AudioBuffer` per context with `ctx.createBuffer` and `copyToChannel`. Extra export `roomCacheSize()` for the test. Unsupported rates throw the `RangeError` of `roomImpulse`.
- `buildOfflineDesk(ctx, dest, plan)` takes `plan = { params: MixParams, sounding, dry, applyMaster }` and returns `{ input(id) }` (`id` may be `"transitions"`, which is the sum). The sum is the master gain node when `master !== 1` and `applyMaster`, else `dest`. Room wet output goes to the sum, so Master_Level applies to it.
- Strip head: the Level gain when `level !== null`. When Pan or a send needs a node to branch from and Level is neutral, the head is a unity gain (one source output cannot feed two gains otherwise). So a panned strip with neutral Level has three gains (unity head, left, right) and one merger. A send taps the head (after Level, before Pan). Strips not in `sounding` return the sum (or null when silent only if sounding), so they build nothing.
- `deskPlanFor` (bounce.ts): `sounding` = `soundingStrips(schedule.events, laneKinds of every Section, banks, unavailableGuests, opts.only)`. Stem renders (`opts.chain === false`) resolve with `master` forced to 1 (R8.2). Dry mode returns a plan only when some sounding strip is silent (mono, tail 0); otherwise `undefined`. Mixed mode returns undefined when `needsDesk` is false.
- Channels and tail go into `createContext(length + tail, rate, channels)` already in 4.1/4.2. `renderSamples` still returns channel 0 only, so a stereo desk render keeps only the left channel through `bounce()`; `wavOfChannels`, the `bounce()` limit check with tail and `renderChannels` use are task 4.3.
- Tests: `tests/app/engine/deskOffline.test.ts` (recording context, no real AudioContext; default-path identity runs the fixture Projects with a neutral `desk` and compares with `bounce-goldens.json`). Frozen files, manifest and goldens untouched.
- Results: `npx vitest --run tests/app/engine`: 29 files, 237 passed, 1 todo. `npm run typecheck`: passed.

## Task 4.3: deviations and choices

- `writeWavChannels(channels, sampleRate, info)` is appended to `src/app/audio/wav.ts` (`writeWav` not edited). One channel gives the same bytes as `writeWav`. Zero channels throws `RangeError`; a channel shorter than the first reads as silence past its end.
- `bounce.ts`: added `wavOfChannels`, `describeOutput` and the `OutputDescription` type. `wavOf` is untouched; `wavOfChannels` repeats its INFO comment text rather than sharing a helper, so `wavOf` stays as it was. `render()` takes the stereo path (`renderChannels` + `wavOfChannels`) only when `deskPlanFor(...).channels === 2`; mono results still go through `renderSamples` and `wavOf`. `bounce()` tests `bounceLimit(totalSeconds + tailSeconds)` before rendering. `BounceResult.seconds` stays the schedule length (without the tail).
- `describeOutput(input)` returns `{ plan, mode: "mixed" | "dry", records: string[] }`. `records` are the guest record ids (the host is not in the list), from `audibleGuests` minus guests whose `guest:<id>` strip is a Silent_Strip, computed in `describeOutput` itself. `audibleGuests` in `guestProvenance.ts` was not edited (its optional `silent` parameter is a later task). The dry plan is mono with no tail.
- `stemBounce` is not changed: stereo stem files are a later task (8.x), so `renderTrack` still returns channel 0.
- Process note: my first edit script ran past a failed string match and left duplicated import lines and a duplicate `describeOutput` block in `bounce.ts`. I removed both before any test run; `bounce.ts` keeps its CRLF line endings.
- Tests: `tests/app/engine/bounceDesk.test.ts` (16 tests). The stand-in `TwoChannelStandIn` is local to that file: merger and convolver pass through, and a stereo render returns the left channel and the left at half level, so the tests check plumbing (header, INFO, common gain, length), not reverb or pan sound.
- Results: `npx vitest --run tests/app/engine`: 30 files, 253 passed, 1 todo (includes frozen-reference, bounceDefaultPath, deskOffline: default path unchanged). `npm run typecheck`: passed. Frozen_Reference files, manifest and goldens untouched.

## Task 4.5: deviations and choices

- `bounce.ts`: only change is `export` on `deskPlanFor`, so `stemBounce` reads each file's channel count and tail from the same plan the render uses. No statement or order changed.
- `stemBounce.ts`: `StemBounceResult.skipped` is now `SkippedTrack[]` (`BounceTrack` plus an optional `reason`). A Track that plays nothing keeps no `reason` key, so default-Mix output equals the Frozen_Reference's list. A Silent_Strip Track is appended after those, with `reason` from `skipReasonText`. Skip rule: every strip in `soundingStrips(..., only)` is silent (the reason is the first silent strip's). A Track with no strip (Transitions_Track, original-only bank) is never skipped.
- When every Track is a Silent_Strip, the result is `{ ok: false, reason: "empty", message: ALL_SILENT_MESSAGE }` (exported). `StemBounceResult` has no `skipped` on failure, so the dialog (task 7.5) has to rebuild the list if it wants to show it.
- Limit: before any file is rendered, each file's `schedule.totalSeconds + tailSeconds` is tested with `bounceLimit`; one failure refuses the whole archive with `reason: "too-long"` and the existing message, and no context is created.
- A thrown error in plan or render (including `wavOf`) returns `reason: "failed"` naming the Track; no files are returned.
- Existing `stem-bounce.test.ts` unchanged and passing. `TwoChannelStandIn` was not extended: tests check plumbing only (which files, channel counts in headers, frame counts, INFO fields, per-file gain), not the pan law or reverb sound. The 600 s refusal test checks only the refusal (a full 598 s dry render is too slow on the stand-in; an attempt took 132 s and was dropped).
- Tests: `tests/app/engine/stemBounceDesk.test.ts` (19). `deskBounceHelpers.ts` already existed from 4.3 and was not changed.
- Results: `npx vitest --run tests/app/engine`: 31 files, 272 passed, 1 todo (frozen-reference, bounceDefaultPath, deskOffline pass). `npm run typecheck`: passed. Frozen_Reference files, manifest and goldens untouched.

### Task 4.6 (Provenance_File and Bounce run)

- Done: `audibleGuests` and `prepareGuests` gained the optional trailing `silent`; `describeOutput` now passes its silent set to `audibleGuests` (one rule); `bounceRun.ts` has `BounceProject.mix?/deskIds?`, `silentRecords(p)`, `BounceInput.desk` set once at start, and `createContext` uses `channels ?? 1`.
- Deviation: `createStemBounceRun` takes `getDry` as a trailing parameter after `songTag`, defaulting to `() => false`, so existing callers (including `SeanceTable.tsx`, `bounceTagged.test.ts`, `StemBounceRun.test.tsx`) are unchanged. Task 7.5 wires the real getter.
- Deviation: `silentRecords` is exported from `bounceRun.ts` (for the test); `guestsFor` computes it from the project, so it stays undefined when no Mix is given.
- Tests: new `tests/app/screens/guestBounceDesk.test.ts`. No existing test edited. `npx vitest --run tests/app`: 244 files, 2138 passed, 1 todo. `npm run typecheck`: clean.

### Task 4.8 (P103, `tests/app/P103-default-mix-equals-frozen.property.test.ts`)

- Result: P103 passes, 100 runs for each of five properties (main, set back to default, v1, v2, v3), plus one example for the failure report. No counterexample, no `src/` change, no frozen file, manifest or golden edited. `npx vitest --run`: 293 files, 2645 passed, 1 todo. `npm run typecheck`: exit 0.
- Main property: a generated small Project (1 or 2 Scenes with drum hits, optional Theremin part, optional Pad_Bank with pads that borrow 0 to 2 guests, 1 or 2 Sections of mostly 1 Bar, 180 to 240 BPM, optional transition, any subset of the voice and band stems) runs through the frozen modules and through the real path. Compared bytes: the full Bounce, each Scene Bounce, each Stem file (dry off; and dry on for the two desk variants, against the same frozen file), the skipped-Track list, the left-out pads and the Provenance_File. Real variants: `desk` absent, `desk` with `DEFAULT_MIX`, and a Mix neutral for every strip that sounds in the Song or in any Scene Bounce (any setting but solo on strips that never sound; Room on with sends only on those; or Room off with sends anywhere). A refusal is compared as text. A difference reports the file, the first differing byte offset (exact) and the Project.
- Set back to default: a generated `deskMix(6)` is edited back strip by strip with `withStrip(..., DEFAULT_STRIP)`, Master_Level 0 and Room off; the test asserts it equals `DEFAULT_MIX`, then compares the full Bounce on a one-Scene, one-Bar Project.
- Migration: v1, v2 and v3 Projects from the existing generators go through `migrateProject`; the test asserts version 4 and `mix` equal to `DEFAULT_MIX`, then compares the full Bounce of a one-Bar Song built from the Project's tempo (clamped to 180 to 240) and the drum pattern of its first Scene, with the migrated `mix` as `desk`.
- Defect in the test found on the first run, fixed in the test: the neutral Mix was built from the strips that sound in the Song only, so it silenced a Theremin part that sounds only in a Scene Bounce. It now uses the union over the Song and every Scene Bounce. No `src/` defect found.
- Deviations: (1) the migration and set-back cases compare the full Bounce only (not Stem files or Scene Bounces), to save renders; the main property covers those. (2) The migration cases use the migrated Project's tempo and drum pattern, not its parts, banks or Song (generated Projects hold up to 8 Sections of 32 Bars, which would render for minutes). (3) Tempo is 180 to 240 BPM in the generated Projects, outside the 60 to 180 session range, to keep each render short; equality does not depend on tempo.
- **Run time against the requirement (R17.9: existing Bounce tests plus 50 percent): NOT met.** Reference machine: Windows 11, Intel Core Ultra 9 285K, Node 22.
  - Existing Bounce tests (`bounce.test.ts`, `bounce-parity.test.ts`, `bounce-transitions.test.ts`, `stem-bounce.test.ts`, `frozen-reference.test.ts`, `bounceDefaultPath.test.ts`, run together): 8.92 s wall time. Limit with 50 percent: 13.4 s.
  - P103 file, after shrinking: about 97 s wall time (main 56 s, set back 3 s, v1 9 s, v2 13 s, v3 14 s; the three migration cases are mostly the cost of the existing v1 to v3 Project generators). Before shrinking it was 148 s to 184 s.
  - Cause: one stand-in render of a 1 Bar Song at 240 BPM costs 11 to 14 ms, and one main-property run does about 25 to 40 renders (frozen once, then three real variants, plus dry Stem files, plus one Scene Bounce per Scene). 100 runs of that cannot fit in 13.4 s alongside 400 further runs. Fixture size is already near its floor (one Bar, 1 to 2 Sections, 180 to 240 BPM). The remaining options all cut coverage or runs, which the task forbids, so I stopped here. Owner decision needed: raise the limit in R17.9 for P103, or accept fewer variants per run.
- **Decision taken under the owner's standing instruction (contradiction: R17.9 run time vs. R17.2 runs and R6.10 coverage):** keep 100 runs and full byte coverage, and accept that P103 runs about 97 s, over the 13.4 s limit. Reason: the byte-identity check of the Default_Mix is the safeguard the owner asked to protect; cutting runs or variants would weaken it. R17.9 is not met; the owner may raise the limit or trim variants after review.

### Task 4.9 (P104, `tests/app/P104-audible-change-differs.property.test.ts`)

Result: passed. 20 tests (3 properties at 100 runs each, 16 examples, 1 oracle check). Full `npx vitest --run`: 294 files, 2665 passed, 1 todo. `npm run typecheck` clean. No `src/` change was needed.

- **New stand-in (tests only):** `ChannelModelContext` and `channelModelDeps()` in `tests/app/engine/deskBounceHelpers.ts`. It models per-channel gains, ChannelMerger input i to output channel i, mono up-mixed to every channel at a wider node, the destination at the context's channel count, and a ConvolverNode as a linear time-invariant FIR (256 taps from the first non-zero impulse sample, pre-delay kept as a pure delay, `normalize = false` only; it throws on `true`). `TwoChannelStandIn` is unchanged, so no existing test moved. P105 can reuse the same stand-in. The property depends only on linearity.
- **Why the 256-tap window starts at the first non-zero sample:** the Parlour pre-delay is 4 ms (192 samples), so the first 256 samples of the impulse hold almost nothing. Starting at the first non-zero sample keeps a real wet signal.
- **Peak guard and 24-bit rounding:** stems are tones of peak 0.1. Drum hits are closed and open hats only (0.18 each), at most 3 per Scene. The kick (0.9) is above the -1 dBFS ceiling (0.891) on its own, so it is left out of the generators. The test asserts the Default_Mix Bounce gain is 0 dB (the guard did nothing), so a boost cannot be cut back to the default. Levels are on 0.5 dB stops, so every change is at least 0.5 dB; the smallest finite Level used is -60 dB (about 800 steps of 24 bits on a 0.1 tone).
- **Oracle:** `audible()` in the test decides from the generated data only. It does not call `resolveMix`, `stripNodePlan`, `needsDesk` or `soundingStrips`.
- **Deviations:**
  1. A Pan other than 0 changes the file from mono to stereo, so those bytes differ by construction. The Level, send, mute, solo and master cases test the signal.
  2. The converse for "a Silent_Strip's other settings" compares against the Mix that only silences that strip, not against the Default_Mix, because silencing the strip is itself audible.
  3. Beyond the three listed inaudible cases, the converse also covers a Room choice with no send above 0 and a solo on every sounding strip (both inaudible by the oracle), and these pass.

### Task 4.10 (P105, `tests/app/P105-stems-sum-to-bounce.property.test.ts`)

Result: passed. 3 tests (the property at 100 compared runs, one example where every file sends to the Room, one example that shows deviation 1). No `src/` change. Final `npx vitest --run`: 295 files, 2668 passed, 1 todo. `npm run typecheck` clean.

- **Stand-in change (`tests/app/engine/deskBounceHelpers.ts`, `ChConvolver` only):** the FIR now sums in a `Float64Array` and rounds to Float32 once per output sample. Before, every one of the 256 tap additions rounded to Float32, and that rounding alone broke the identity. Counterexample (seed 906652847): 180 BPM, kick on step 1, band lane panned -100 with send 10, drums -0.5 dB with send 50, Dance hall, sum below full scale; difference 1.25e-7 inside the Song. The change makes the stand-in match its own description (an ideal linear convolver, cut to 256 taps). The default path never builds a convolver, so frozen-reference, bounceDefaultPath, deskOffline and P103 are unaffected; they pass, and so does P104.
- **Flaky tests seen, not caused by this task:** `P104` failed on 2 of 6 repeated runs and on one full-suite run, all with Room `off` (no convolver involved), and once while the helper was still the original Float32 version. Counterexamples: seed 622632538 (converse property, 232 BPM, open or closed hat on step 13, Song [0, 0], no stems, every strip at minus infinity) and seed -441137833 (main property, same hit, Song [0, 1]). `tests/app/audio/patchFile.test.ts` ("export then import (R7.8) returns equivalent Patches") failed once in the full suite and passed when run alone. Neither was investigated here.

- **Method:** the Tracks are the ones `stemBounce` actually writes (its `files`, so Silent_Strip Tracks and Tracks that play nothing are left out). Each is rendered as `stemBounce` does, before attenuation: `renderChannels` when its `deskPlanFor(..., { only: track.id, chain: false })` has 2 channels, else `renderTrack`. The full signal before Master_Level, master chain and peak guard is `renderChannels(..., { only: null, chain: false })`. Files are summed per channel (mono on both channels, shorter files padded with zeros) and compared with the full render per sample at 1 / 2^23. Generated Songs: 1 or 2 Scenes with up to 3 hits of any drum voice, 1 or 2 one-Bar Sections with an optional riser, drop or tape-stop, any subset of the voice and band stems; Mixes on every strip with any Level, Pan, send, mute and solo, any Master_Level and Room. The tape stage, the drop and the riser are linear and per render, so they do not break the identity. A stereo file never met a mono full render (asserted every run).
- **Deviation 1 (contradiction R8.16 vs R7.7 / R8.6 / R8.8):** a file whose own strips have no audible send has no Room tail (its length is the Song's), while the full render is extended by the tail when any other strip sends. A source that rings past the Song's end (a kick on the last beat, decaying for longer than the remaining time) then sounds in the full render's tail but is cut from its own file. Counterexample: 180 BPM, one Bar, kick on step 12, voice lane send 50 percent into the Parlour; difference 0.00399 at sample 64034 (34 samples past the Song's end of 64000). Neither fix is inside the design: extending every file by the tail breaks R8.8 (only a file with a send is extended) and R7.7; cutting sources at the Song's end in the full Bounce changes what the producer hears. Kept as built (the default-Mix Bounce has no tail, so it is untouched). The property compares every sample of the Song itself for every case, and the whole render, tail included, whenever no file is shorter than the full render (95 of 100 runs on the recorded run). The "deviation 1" example asserts the cut case still matches within the Song and differs in the tail.
- **Deviation 2 (Float32 precision above full scale):** a pre-master signal of 1.0 or more has a Float32 step of 2^-23, so each addition at the destination can round by 2^-24, and a sum of three files can differ by more than 2^-23 from rounding alone (seen: 1.6e-7 and 2.4e-7, with sums up to 1.31). Cases where the per-sample sum of |file| or the full render reaches 1.0 are skipped with `fc.pre` (7 skipped on the recorded run). Below 1.0 the step is at most 2^-24 and the tolerance holds. Tolerance not changed.
- Frozen_Reference, manifest, goldens untouched; `src/rights`, `tests/rights`, `src/worker` untouched.

### Task 4.10 follow-up: P104 flakiness
Result: P104 fixed (a test-harness assumption, not an oracle or `src/` defect). No `src/` change. The `audible` oracle was correct against R6.11 and was not changed.
- **Counterexamples, reproduced exactly** (by running a temporary copy of the file with `seed` added to `run100`, then deleting it). Both seeds fail the same two properties, the main one and the converse, with the same harness assertion "the Default_Mix Bounce must stay below the -1 dBFS ceiling" (received gain -0.7829305645915876 dB, expected 0).
  - Seed 622632538, path `68:7:11:12:...`: `{tempo:232, scenes:[{hits:[[2,13]]}], song:[0,0], kinds:[]}` with every strip (original, drums, lane:voice, lane:band, bank:ghost, part:3) at Level -inf, Pan -100, send 0, no mute, no solo; master -inf; Room off.
  - Seed -441137833, path `78:7:7:13:...`: `{tempo:232, scenes:[{hits:[]},{hits:[[2,13]]}], song:[0,1], kinds:[]}` with the same Mix.
  - Voice 2 is the closed hat. The failure is in `defaultBounce`, before any Mix is rendered.
- **Cause:** the header's assumption "a hat peaks at 0.18" holds only in the first Bar. The hats are real Tone MetalSynth voices run through the stand-in, and a hat's peak depends on its start time. Measured on the Default_Mix path: the closed hat at step 13, 232 BPM, gives gain 0 dB when the Song is one Bar and -0.7829 dB when it plays in the second Bar (Songs [0,0], [0,1], [0,0,0]). The Default_Mix Bounce is then cut by the guard, so the property's own precondition (guard does nothing) fails. It is deterministic for a given Song; it looked intermittent because only some generated Songs (a hat hit at some steps in a later Bar, at some tempi) hit it. The failures with Room off fit: no convolver is involved. It does not involve Map order, random or Date: both renders of each probe Song gave the same gain.
- **Not a `src/` defect:** the default path (`needsDesk` false) is untouched by the desk code, and the Song does not use the desk at all in the default render. R2, R5 and R6.11 are not affected: the guard cutting the Default_Mix Bounce is correct behaviour (R6.11 cannot be shown on a Song whose default is already at the ceiling, which the property excludes on purpose).
- **Fix (test only):** `unguardedDefault(fx)` in `tests/app/P104-audible-change-differs.property.test.ts` renders the Default_Mix and calls `fc.pre(gainDb === 0)`; both generated properties use it. The audible set is unchanged, and the strict `expect(gainDb).toBe(0)` stays in `defaultBounce` for the fixed examples. The main property counts a case only after the guard check, so it still needs 100 compared runs. The header comment now says the 0.18 figure is for the first Bar.
- **Runs:** both seeds pass (20 of 20 each); 5 runs with random seeds pass (20 of 20 each). Not re-run, because nothing in `src/` or the stand-in changed in this follow-up: frozen-reference, bounceDefaultPath, deskOffline, P103.
- **`tests/app/audio/patchFile.test.ts` ("export then import (R7.8) returns equivalent Patches"):** passed 30 of 30 runs here (5, then 25 more), so not reproduced and no seed. Reading: the property uses an unseeded `fc.assert` over `patch()` from `tests/app/generators.ts` and `exportPatchFile`/`validatePatchFile` in `src/app/audio/patchSchema.ts`; the generator already normalises `-0` (`v + 0`). It belongs to the song-builder spec, and nothing in the mixing-desk task touches `patchSchema.ts`, `patchLibrary.ts`, the generator or this test, so the one full-suite failure is a pre-existing flaky test unrelated to this spec. Whether it also fails at the base commit's code was judged by reading only (no checkout): the files it exercises are not in this spec's changed set. Not changed. If it fails again, rerun with the seed fast-check prints to find the generated Patch that does not round-trip.

## Task 4.11 (`tests/app/P106-dry-stems-unchanged-by-mix.property.test.ts`)

- **Clarification (R8.4 against R8.17).** R8.17 compares a dry Stem_Bounce with the Default_Mix "with the same Strip_Mute and Strip_Solo settings, whatever the Level". R8.4 skips a Silent_Strip in dry mode, and a Level of minus infinity makes a Silent_Strip (reason "level at minus infinity"). Read literally, a strip at minus infinity in the Mix would have no file while the same strip in a Default_Mix reference would have one, so the two could never be byte-identical. Reading chosen: the reference is the Default_Mix plus the same Strip_Mute, the same Strip_Solo and the same silent-by-Level status. A Level of minus infinity stays minus infinity in the reference; every other Level becomes 0, and Pan, Room_Send, Master_Level and Room_Choice are reset to their defaults. This keeps the Default_Mix output byte-identical (R6.2) and matches R8.4. The reference keeps the same cause for every Silent_Strip, so the skipped list is compared with its reasons ("muted", "level at minus infinity", "solo on another strip") and not only the names. No `src/` change; the requirement text is unchanged.
- **Compared:** ok flag (or the refusal reason and message), file list (Track id and name), the bytes of every file, every file's gain in dB, the skipped list with reasons, `leftOut` and `seconds`. Each file must also parse as a mono WAV.
- **Stand-in:** `channelModelDeps` from `tests/app/engine/deskBounceHelpers.ts`; fixtures as in P105 (1 to 2 Scenes, up to 2 Bars, voice and band stems). Mix generator has Levels including minus infinity (weighted), Pan, Send, mute, solo, Master and all four Rooms.
- **Result:** `npx vitest --run tests/app/P106-dry-stems-unchanged-by-mix.property.test.ts`: 2 tests passed (100 runs for the property, about 2 s). `npm run typecheck` passed. PBT status: passed.
## Checkpoint 5 (offline render)
- **Checkpoint 5:** `npm run typecheck` passed (about 3.4 s). The listed `npx vitest --run` command plus `tests/app/screens/guestBounceDesk.test.ts` and `tests/app/engine/frozen-reference.test.ts`: 39 files passed, 319 tests passed, 1 todo, 0 failed (111.3 s vitest, 113.0 s wall). P104 rerun twice: 20 of 20 tests passed both times (10.4 s and 9.7 s wall), so the flakiness fix holds. No failures, so no code changes; Frozen_Reference files, manifest and goldens untouched.
## Task 6.1 (`src/app/engine/meterClock.ts`)
- **Deviation / addition:** `add(key, reader, sink, disconnect?)` takes an optional fourth argument, the caller's analyser teardown, because the clock owns no analyser. It runs once on the remove function, when the same key is added again, and on `dispose` (R11.6, R11.7).
- **Choices:** the frame time for `meterStep` is `deps.now()`, not the frame argument. A sink that has had `unavailable()` called keeps that state (a stop does not overwrite it with silence) and its reader is not read again. A throwing sink or disconnect is swallowed so one meter cannot stop the others. Adding the same key again retires the old entry.
- **Result:** `npm run typecheck` passed. No test yet (task 6.x tests come later). No git commit, nothing staged.

## Task 6.3 (`src/app/engine/deskGraph.ts`)

- **API:** `createDeskGraph(ctx, out, deps)` returns `{ head, sum, apply, activate, watch, notice, snapshot, dispose }`. `DeskDeps = { meterClock: Pick<MeterClock, "add">, setTimer(fn, ms), clearTimer(handle), onSet?(DeskSet), onNotice?(string | null) }`. Exports `DESK_RAMP_S` (0.01), `ROOM_FADE_S` (0.05), `ROOM_DISCONNECT_MS` (60), `DeskSet`, `DeskDeps`, `DeskGraph`.
- **Test hook for P99:** `deps.onSet` gets `{ key, value, how: "direct" | "ramp" }` for every parameter set; `snapshot()` returns the current target of every parameter that has a node. Keys: `level:<id>`, `pan-left:<id>`, `pan-right:<id>`, `send:<id>`, `master`, `return:<room>`. A parameter with no node is neutral (1; send 0). Values equal `stripNodePlan` values: level `plan.level ?? 1` (0 for a Silent_Strip), pan `plan.pan ?? [1, 1]` once a pan tail exists, send `plan.send ?? 0` once a send gain exists, master `params.master`, return 1 when active, else 0.
- **Deviation 1:** heads are created on first `head(id)` (or `watch(id)` or a non-default `apply`), not "from the start". The Mix_Track_Id set is open and the design's interface says "created once, on first call". `deskOut` (`sum`) exists from the start.
- **Deviation 2:** the strip meter taps the head (after Level, before Pan), and the master meter taps `sum`. Analysers are created on `watch` once `activate()` has run (a `watch` before `activate` is held and registered by `activate`), one sink per key (a second `watch` of a key replaces the first). The analyser is disconnected on unwatch and on dispose (through the `disconnect` argument of `meterClock.add`). If `createAnalyser` throws, the reader answers `"unavailable"`.
- **Choice:** a pan tail is built on the first non-null pan: the head is disconnected from the sum after the pan chain is connected, in one tick. Pan back to centre keeps the tail with gains (1, 1). The first Room takes return gain 1 directly; a Room arriving over another starts at 0 and ramps to 1 in `ROOM_FADE_S`; the old return ramps to 0 and is disconnected from the bus and the sum after `ROOM_DISCONNECT_MS` (the timer is cleared if that Room is chosen again, and a kept Room is reconnected on reuse). A send gain with the Room failed or off feeds the bus with no convolver (silent).
- **Notice:** after a `RangeError` from `roomBuffers`, the previous Room stays, `notice` is "Rooms need 44100 or 48000 Hz and this device runs at N Hz. The Bounce still has the room." and `requestedRoom` is remembered so `apply` does not retry each call. A successful Room or `off` clears it. Other errors are rethrown.
- **Result:** no test written (the task lists none; P99 is 6.6). `npm run typecheck`: no error in `deskGraph.ts`. It fails with 13 errors, all in `tests/app/engine/meterClock.test.ts` (task 6.2: `read` returning `undefined`, and indexing under `noUncheckedIndexedAccess`), not touched here.

## Task 6.4 (`tests/app/engine/deskGraph.test.ts`)
- **Carry-over (task 6.2):** the 13 `npm run typecheck` errors in `tests/app/engine/meterClock.test.ts` are fixed with no assertion changed. The stand-in `reader` throws a clear error if it is asked for a peak it was not given (the `undefined` case), a `lastOf(items)` helper replaces `calls[calls.length - 1]`, the `seen[0]` reads go through one checked `first`, and the two disconnect counters are `count0` and `count1` instead of an indexed array. All 15 meterClock tests still pass.
- **Tests:** 25 examples. The recording context (written in the test file, because `standInAudio.ts` has no convolver, analyser or merger) logs creates, direct value sets and connects in order and records each parameter's `cancelScheduledValues`, `setValueAtTime` and `linearRampToValueAtTime` calls. A manual timer replaces `setTimeout`. The meter clock is the real `createMeterClock` with a frame clock that never fires.
- **Performance (R15.8):** `resolveMix` + `apply` for 64 strips with one changed Level: 0.027 to 0.029 ms, best of 25 runs, three vitest runs, `performance.now`, Node 22. Budget 5 ms. Reference machine: Windows 11 Pro, Intel Core Ultra 9 285K, 63 GB RAM. The stand-in nodes are cheap, so a real AudioContext adds the browser's own parameter-scheduling cost, which this test does not measure.
- **Bugs in `deskGraph.ts`:** none found; it was not edited.
- **Result:** `npx vitest --run tests/app/engine`: 33 files, 312 passed, 1 todo. `npm run typecheck`: clean. No git commit, nothing staged.

### Task 6.5 (desk wired into `tableCore.ts`)

- Done: `prime()` builds the meter clock and `createDeskGraph(native, deskDest, …)` where `deskDest` is what `master` connected to (tape stage input, chain input, or `out` when there is no chain). `master` now only feeds the pad meter's analyser; `desk.sum` connects to `master` so that tap still hears the mix. Lanes: `r.vol → desk.head("original" | "lane:<kind>")`. Kit: `desk.sum`. Synth parts: `desk.head("part:<i>")`. Bank pads: `desk.head("guest:<record>")` if the slice borrows, else `desk.head("bank:<id>")`. Risers: `desk.sum`. The Transport_Bar `out` volume is untouched. New table API: `setDesk(params: MixParams)`, `watchDesk(id, sink): () => void`, `activateDesk()`, `deskNotice` (getter; `emit()` runs when it changes), `setMetersRunning(playing, shown, visible)`.
- Choices and deviations:
  - The desk is built after the per-lane gain/vol loop, so `prime()` still creates master, out, the pad analyser and the lane nodes in the same order (`gains(r)` in `table.test.ts` indexes by creation order). The lane `vol.connect` loop therefore sits after the desk is created.
  - Phrase_Selection pads (`soundPad`) and previews (`previewPad`, no bank) and synth parts whose id is not a number (auditions) belong to no Mix_Track, so they connect to `desk.sum` (unmixed). The design lists `soundPad` as a call site without naming a strip.
  - `soundFilled` has a new optional trailing `bankId` parameter (the strip needs the bank id; `key` is `bank:pad`).
  - With no master chain, the kit now goes through `out` (via `deskOut`) instead of straight to `destination`. Production always has a chain; only tests build without one.
  - `setDesk` before `prime()` stores the params; `prime()` applies them. `setDesk` activates the desk when the params are not the Default_Mix (master not 1, a Room, or a non-neutral strip), which is the first edit or a non-default load. `watchDesk` before `prime()` is kept and attached on `prime()`.
  - The meter clock is made in `prime()` with arrow wrappers around `requestAnimationFrame`, `cancelAnimationFrame`, `performance.now`, `setTimeout` and `clearTimeout` (so nothing global is read before the user acts, and the Node tests need no stubs). `halt()` calls `setRunning(false, …)`, `dispose()` disposes the clock and the desk.
- Existing tests changed (listed in the table first): two tests in `tests/app/engine/tableSynth.test.ts` (kit destination and chain placement; the second one now uses part id `"0"` so the part gets a head). No assertion weakened. All other tableCore tests (`table`, `tableParts`, `sceneTiming`, `boundary`, `padStepPlayer`, `pad-render`, `tableSynth` others) pass unedited.
- New: `tests/app/engine/tableCore.desk.test.ts` (8 tests). Pads are not driven there (needs a full slice and voice fake); the pad call sites are covered by typecheck and the unedited pad tests.
- Results: `npx vitest --run tests/app`: 253 files, 2222 passed, 1 todo. `npm run typecheck`: exit 0.

### Task 7.1 (desk tokens)

- Added the 13 tokens of the design table to `src/app/styles/tokens.css` after `--card-min-w`. Colours are aliases only (`--groove-b`, `--line-control`, `--tx-bakelite`, `--amber`, `--line-strong`, `--oxblood`); no new colour literal.
- `--fader-cap` is a gradient (`--tx-bakelite`), so the cap-mark contrast test reads the gradient's hex stops and checks each one (3:1).
- The fader groove against the surfaces is not tested as a contrast pair: the groove is near black and the 3:1 boundary is the channel edge (`--fader-groove-edge`), tested on `--surface-1`, `--surface-2` and the groove.
- The existing spacing test covers only `--space-*`, `--radius-*` and `--miniplayer-h`; the new sizes get their own multiple-of-8 test in the new block (cap at least 44 px).
- Results: `npx vitest --run tests/app/colour.test.ts tests/app/build` 6 files, 214 tests passed (colour-literal scan included). `npm run typecheck` exit 0. The full suite was not run.

### Task 7.2 (strip parts and stylesheet)

- Files under `src/app/screens/SeanceTable/`: `DeskSlider.tsx` (also exports `DeskNumberField` and the position maths `levelFraction`, `levelAtFraction`, `fractionOf`, `valueAtFraction`, `KEY_RUN_MS`), `PeakMeter.tsx`, `MixStrip.tsx`, `DeskResetConfirm.tsx`, `mixpanel.css`. The only engine import is `import type { MeterSink }`.
- **Token value changed: `--desk-strip-h` 400px to 832px** (still a multiple of 8, contrast and spacing tests pass). Reason: 44 px minimum touch controls (Level field, Pan and Send sliders and fields, Mute and Solo, Reset strip, Clear over) plus the 160 px fader and 8 px gaps add up to about 800 px in a 94 px wide strip, so 400 px would let the panel shift when data arrives (R14.3). The figure is estimated from the CSS, not measured in a browser. Task 9.6's screenshots or the owner should check it; it is the one number to tune.
- Draft and gesture contract (for 7.3): `DeskSlider` keeps no value. It calls `onPreview(v)` on every drag or key step, `onCommit(v)` once for a pointer release, for a key run that ends (blur, unmount, or `KEY_RUN_MS` = 600 ms after the last key) and for Home (its own gesture, ending any open run first), and `onCancel()` for Escape, a pointer cancel, or a drag or key run that ends on the value it began with. `DeskNumberField` calls `onCommit(v)` on Enter only; an invalid entry shows the stored value again; Escape and blur restore with no save. `MixStrip` passes the strip id and the control to its callbacks, so 7.3 can pass one stable handler for all strips.
- `MixStrip` takes `silencedBySolo` (boolean) and not a `SilentReason`. R2.11 marks every strip with solo off while another is solo, and `resolveMix`'s reason precedence would hide that for a muted strip. The panel computes `anySolo && !strip.solo`.
- Disabled strip (`disabledReason` set): sliders, number fields, Mute and Solo carry `aria-disabled` and `aria-describedby` to the reason text and ignore keys and pointer. **"Reset strip" stays live** on a disabled strip, so a stored mute or solo on a Track the Song never plays can still be cleared. A Greyed_Lane renders name, "didn't come through cleanly" and nothing else (no meter, no buttons).
- `PeakMeter` takes `watch(sink) => detach` and `onClearOver`. The sink writes `--meter-level`, the dB text and the "over" row through refs. `aria-valuenow` and `aria-valuetext` are written at most once per second (a trailing timer applies the latest value, so a stop to silence still lands). `aria-valuetext` ends in ", over" while the mark is on. "Clear over" hides the mark locally and calls `onClearOver`, because the frame clock holds the mark and has to be told. The over row reserves its 44 px with `visibility`, so it causes no layout shift. The bar has no transition.
- The meter wrapper is `display: contents`, so its bar, value and over row join `.mx-faderrow`'s grid next to the fader. `.mx-strips` (the scrolling row) is in the stylesheet; the rest of the panel's classes (title, master strip, Room control) are left to task 7.4.
- Fader cap movement uses `--dur-flash` only when not dragging, and none under `prefers-reduced-motion`. No duration literal, no colour literal, no `@media (prefers-color-scheme)`.
- Visible-name-in-accessible-name: "Mute Voice", "Solo Voice", "Reset strip Voice", "Clear over, Voice".
- Tests: `tests/app/components/DeskStripParts.test.tsx` (10 smoke tests, server-rendered markup, no DOM environment exists in the repo; interaction tests are task 7.6). `npm run typecheck` passes. `npx vitest --run tests/app/components/DeskStripParts.test.tsx tests/app/colour.test.ts tests/app/build tests/app/styles tests/app/a11y`: all pass (including the colour-literal scan, which covers `mixpanel.css` and the new components).
- No git commit or staging; nothing under `src/rights`, `tests/rights`, `src/worker`; Frozen_Reference untouched.

### Task 7.3 (`useDesk`, `useProject`, `useScenes`, `useTable`)

- **Existing tests touched: none.** No existing test or fixture was edited, so no row was added to the "Existing tests that change" table. New file: `tests/app/screens/useDesk.test.tsx` (23 tests; hook level, in `tests/app/renderHook.ts`, over a fake storage and fake table; it also holds the new `useProject` Mix tests). Component tests stay in task 7.6.
- `useProject.ts`: `mix` and `setMix` state; `mix` in `latest`, `build()` (now `mix: l.mix`), the `seen` snapshot, both change comparisons and the autosave effect deps, so a commit autosaves once through the existing path. `load()` reads the stored Mix; `replaceProject` calls `setMix(p.mix)`, which is how an import and a song switch (`adoptSong`) load the new song's Mix (R1.8, R9.10). Export uses `currentProject()`, which now carries the live Mix.
- **Deviation (extra field):** `UseProject.loadId` counts `replaceProject` calls. `useScenes` drops a Mix Undo when it changes, so an Undo made in song A cannot put A's Mix into song B after a switch or import (R1.8). Other Undo kinds are untouched.
- `useScenes.ts`: `UndoSlot` gains `{ kind: "mix"; mix; label }`, `keepMixUndo(prev, label)`, `undoLabel` for it, and an `onUndo` branch (one level, replaces any other Undo): `project.setMix(prev)` and `say("Undid <label>. Your mix is back.")`. The save is the autosave; the live graph follows because `useDesk` applies the Mix from one effect.
- **Deviation (`useTable.ts`):** the hook did not expose the engine's desk calls, so `UseTable` gained `setDesk`, `activateDesk`, `setMetersRunning`, `watchDesk` and `deskNotice` (reactive through `useSyncExternalStore`). `watchDesk` keeps its watches in a ref and attaches them when the engine is built, so a panel can ask before the engine exists. `useDesk` re-sends the Mix when `status` becomes ready, because `setDesk` does nothing until the engine exists.
- **Deviation (`SeanceTable.tsx`, one line):** `projectForFile`'s `useMemo` deps now include `project.mix`, otherwise an export after a Mix change would carry the old Mix. No other edit there: `useDesk` is not mounted yet, task 7.4 does that.
- Guests and import: `ProjectFileBar` passes `result.project` (a parsed version 4 `ProjectFile`, with `mix`) to `onImportProject`, which calls `replaceProject`. The `recordId` refusal happens before that, so a refused file leaves the Mix alone (R9.11).
- **R1.7 and `dropDanglingRefs` (recorded behaviour):** strips for Tracks the Program no longer lists stay in the in-memory Mix. `ids` come from `deskStripsOf`, so they are not shown, not sent to the engine and cannot silence anything by solo (`resolveMix` only reads strips for `ids`). The saved file loses them (`dropDanglingRefs` drops missing banks and guests; the validator also ignores them on load, R9.4). When Undo restores the Track in the same page visit, the strip is back with its settings and the next autosave writes it again. After a reload the strip of a removed Track is gone, which matches R9.4. Tested ("a removed Track keeps its strip in memory...").
- Strips for a Track kept in memory count toward nothing at save time (they are dropped first), so the 64-strip limit of R9.3 applies to live Tracks only.
- `useDesk.ts` API (see the report): drafts are held in a map keyed `id|control`; the shown Mix is the stored Mix with drafts applied (`withStrip`); `resolveMix(viewMix, ids)` goes to `table.setDesk` from one effect. A gesture that does not change the Mix does not save, say or keep an Undo. "Reset strip" and "Reset the desk" on values already at default say "already at its start" and do not save. "Reset the desk" has no confirmation state in the hook: the panel shows `DeskResetConfirm` and calls `resetDesk()` only on confirm (cancel never calls it).
- Announcements: `announceText(name, control, spoken)` for levels, pan and room send ("Voice level minus 3.5 decibels", "Band pan 40 left", "Band room send 30 percent"); toggles say "drums solo on"; master "Master level minus 6 decibels"; Room "Room Dance hall."; resets "Voice strip reset." and "The desk is reset." Guest strips are named by `guestShortTitle`.
- The 600 ms key-run end, blur, Escape and pointer handling live in `DeskSlider` (7.2) and arrive as `onPreview`, `onCommit` and `onCancel`; `useDesk` does not run its own timer.
- `activateDesk()`: called from an effect once the engine is ready and the desk is "active" (first preview or commit, or a non-default stored Mix); the Default_Mix on load never calls it.
- Results: `npx vitest --run tests/app`: 256 files before the type fix in the new test (all passed; the new file adds 23 tests), `npx vitest --run tests/app/screens/useDesk.test.tsx`: 23 passed after it. `npm run typecheck`: exit 0.
- No git commit or staging; nothing under `src/rights`, `tests/rights`, `src/worker`; Frozen_Reference files, manifest and goldens untouched.

### Task 7.4 - MixPanel
- Added MixPanel.tsx and panel/master styles in mixpanel.css; SeanceTable renders it in Arrange between SectionEditor and StarterConfirm and passes mix and deskIds to both Bounce runs. No existing SeanceTable test changed.
- Deviation: PeakMeter's onClearOver is not wired to the engine because MeterClock has no clear call; the meter clears its own mark in the DOM only. The engine holds the over mark up to 1000 ms, so it re-shows only if the peak is still over.
- Deviation: the marker is exported from MixPanel.tsx and not written to the DOM. Guest strip glow is the glow of the guest's first stem kind. Never-plays set comes from scheduleSong + stripNeverPlays, computed in Arrange only.
- Master strip sits outside the .mx-strips scroller (wraps under the strips at 640 px and below). Reserved height is --desk-strip-h on the strips area.

#### Task 7.4 follow-up (clear over, chunk marker)
- Supersedes the two deviations above. `MeterClock.clear(key)` resets that entry to `METER_CLEAR` and sets its sink to silence with over false; unknown key or a retired entry does nothing; a failed meter keeps "Meter unavailable". Exposed as `deskGraph.clearOver(id | "master")` (deps type takes `clear` as optional so existing `{ add }` stubs still typecheck), `tableCore.clearOver`, `useTable.clearOver`, and `MixPanel`'s optional `clearOver` prop, wired to every MixStrip's and the master PeakMeter's `onClearOver`.
- Tests added in meterClock.test.ts: after an over and `clear`, the next quiet frame inside the old hold window shows over false, and a new over shows the mark again; `clear` of an unknown key makes no sink call. No existing test changed.
- Marker: the repo's pattern is assigning the string to the exported component (`Turntable.chunkMarker = ...`, `createTable.chunkMarker`), so `MixPanel.chunkMarker = MIX_DESK_CHUNK_MARKER` now follows it; no DOM attribute. check-bundle (task 9.5) still has to list `__GRAMOPHANTOM_DESK_CHUNK__`.
- `npm run typecheck`: passed (all four tsc projects).
- `npx vitest --run tests/app`: 256 files passed, 2293 tests passed, 1 todo.

### Task 7.5 (Bounce dialog and "Dry stems")

- No existing test was edited, so no row was added to the "Existing tests that change" table. `BounceDialog.test.tsx` and `StemBounceRun.test.tsx` pass as they were (the report still says "Skipped as silent: voice." for a Track that plays nothing).
- New: `src/app/screens/SeanceTable/bounceFacts.ts` (pure statements). `BounceRun` gains an optional `describe(dry)`. Before the start it reads the Mix now (keys-only stems map, `describeOutput`); after the start it returns the description built from the same input the start used (guests prepared), so the listed records match the Provenance_File. A stem run states "Stems: mixed|dry", "The master level and master chain are not applied to stems" and the records, but no mono/stereo or tail line (those are per file).
- `ConfirmUs` gained an optional `children` slot (rendered between its text and its buttons), so the statements and the toggle show when the dialog opens. The dialog's first screen is the existing US-use confirmation; the toggle and statements sit inside it.
- "Dry stems": a button with `aria-pressed`, 44 px minimum, brass focus outline, state in a module-level `let` in `BounceDialog.tsx` (`getDryStems`/`setDryStems`), off on every page load, never stored. `SeanceTable` passes `getDryStems` as `getDry`. The toggle is hidden once the run starts; the text then states the choice the start read.
- Announcement: one `say()` at confirm: "Stems: mixed. Bouncing the song stems. 0 percent." (the choice and the usual start line in one message, so the second cannot overwrite the first in the Live_Region).
- Deviation: for the all-silent refusal the dialog shows only the existing message (`ALL_SILENT_MESSAGE`); it does not rebuild the skipped list. Skipped Tracks with reasons show in the report after a successful run ("Skipped: Voice (muted), ...").
- Deviation: the statements are cached per phase and stems choice (not recomputed on each progress tick). During rendering before the first progress above 0 they are the pre-start ones; they refresh once the render reports progress or ends.
- Tests: `tests/app/screens/bounceDialogFacts.test.ts` (16). The dialog component tests in `BounceDialog.desk.test.tsx` belong to task 7.6.
- Results: `npm run typecheck` clean. `npx vitest --run tests/app`: 257 files, 2309 passed, 1 todo.

### Task 7.6 (component tests for the panel and the dialog)

- New: `tests/app/components/MixPanel.test.tsx` (28 tests) and `tests/app/components/BounceDialog.desk.test.tsx` (8). No existing test or assertion was edited.
- Approach: the repo has no DOM environment, so the panel and the dialog render to static markup (`renderToStaticMarkup`), with a plain-object stand-in for `UseDesk`. The keyboard steps run through the real `DeskSlider` under `hookHarness.mount`, calling its `onKeyDown` and `onBlur` props with fake timers (steps, 600 ms run end, blur, Escape, Home as its own gesture, End, Ctrl/Alt/Meta ignored, disabled). The Peak_Meter "no transition" check reads `mixpanel.css`: no meter rule has a transition or animation, the only transitions are on the slider cap with duration tokens, and the reduced-motion block removes them.
- **Deviation from R17.5 (recorded as the owner asked):** R17.5 asks for the component test "at 360 x 780, 768 x 1024 and 1280 x 800" checking strip widths, no horizontal page scroll and the 44 by 44 px minimum on every touch control. None of that can run in this node project (no DOM, no layout). The markup tests above do not depend on viewport width. Those layout checks are moved to the browser scenario script (task 9.6). The CSS declares `min-width: 44px` and `min-height: 44px` on the cap and buttons, but a declaration is not a measurement.
- **Not covered by 7.6, and why:** "one save and one Undo step per gesture", "Undo restoring a removed Track's strip", "switching the Active_Song" and the no-network `fetch` test need `useDesk` and `SeanceTable` running with state and effects; the harness does not run effects. The one-save and one-Undo logic of `useDesk` (`complete`) is covered by whatever test of task 7.3 exists; I did not add new ones here. Left for the owner to decide whether a stateful renderer is wanted.

#### TODO for task 9.6 (`scripts/check-desk-scenario.ts`): checks that need real layout

Add each to `desk-results.json` as a named check, at all three viewports (360 x 780, 768 x 1024, 1280 x 800) with the Program open in Arrange mode and a Song with at least 8 strips (several lanes, drums, a bank, a part, a guest):

- [ ] Strip count and names in the DOM equal the Program's row order, guests last, no Transitions strip (R1.1 to R1.3, R17.5).
- [ ] Strip widths: each strip is at least `--desk-strip-w` wide and the Master strip `--desk-master-w`; the strip row scrolls sideways inside `.mx-strips`, the Master strip stays in view (R1.5, R12.8).
- [ ] No horizontal page scroll: `document.documentElement.scrollWidth <= clientWidth` (R1.9, R17.5).
- [ ] Every touch control (`role=slider`, `role=radio`, `button`, the number fields, "Clear over") measures at least 44 x 44 px with `getBoundingClientRect` (R12.7, R17.5). Include the slider cap.
- [ ] No layout shift: the layout-shift total while a fader is dragged, a meter runs and "silenced by solo" appears stays 0 (the text and "Room is off" slots are reserved) (R14.8).
- [ ] The sticky transport plate does not cover a focused strip control (`scroll-padding-top` follows `--transport-h`), and the Mini_Player does not cover the Master strip.
- [ ] Reduced motion (`prefers-reduced-motion: reduce` emulated): the meter bar and value change with no transition (`getComputedStyle(...).transitionDuration` is `0s` on `.mx-meter-fill` and the cap).
- [ ] A real keyboard run (focus a Level slider, press ArrowUp, wait 600 ms) saves once and the value survives a reload.

### Orchestrator note after task 7.6
- The gesture items 7.6 listed as uncovered are covered by `tests/app/screens/useDesk.test.tsx` (task 7.3, 23 hook-level tests): one save and one Undo step per gesture, Escape, single-level Undo, the song-switch Undo drop, save failure, and a removed-and-restored Track keeping its strip. The R16.4 no-network check moves to task 9.1 as a static scan (desk modules hold no `fetch`, `XMLHttpRequest` or API-client import).

Checkpoint 8: `npm run typecheck` passed (all four tsc projects, about 3 s). `npm test` passed: 306 files, 2845 tests passed, 1 todo, 0 failed, vitest duration 131.7 s, wall time 133 s. No fixes were needed and nothing was flaky.

## Task 9.2: colour and duration literals

- `tests/app/build/colour-literals.test.ts` walks every .css, .ts and .tsx under `src/app/` (except `styles/tokens.css` and `lib/colour.ts`), so it already covers `mixpanel.css`, `bounceDialog.css`, MixPanel, MixStrip, DeskSlider, PeakMeter, DeskResetConfirm and BounceDialog. Zero violations; the file was not edited.
- New `tests/app/desk-literals.test.ts` scans those eight files for duration literals (CSS transition/animation declarations and TSX style props only, so `KEY_RUN_MS` and similar constants are not flagged) and re-checks colours. Findings name file and line. A self-test plants `transition: left 120ms` and `#fff` and asserts both are reported.
- Real violations found in source: none. Both transitions in `mixpanel.css` and the animation in `bounceDialog.css` use `var(--dur-*)`.

## Task 9.5: bundle marker check
- `scripts/check-bundle.ts`: added `DESK_MARKERS = ["__GRAMOPHANTOM_DESK_CHUNK__"]`, added it to the eager-chunk leak list beside `TABLE_MARKERS` and `GUEST_MARKERS`.
- Deviation (additive): the guest and table markers have a presence check ("no chunk holds ..."), so the desk marker follows it exactly: `holders(DESK_MARKERS)` must be non-empty, so a tree-shaken marker cannot make the leak check pass vacuously. It checks any chunk, not specifically the Seance chunk, same as the existing markers; the desk may be split into its own lazy chunk.
- Test: `tests/app/build/bundle-scan.test.ts` gets a "desk marker" case (leak in an eager chunk is reported; marker only in a lazy chunk is not).
- `npm run typecheck` passed; `vitest --run tests/app/build/bundle-scan.test.ts`: 11 passed. Build and `check:bundle` not run (tasks 10.3/10.4).

### Task 9.6 (`scripts/check-desk-scenario.ts`)

- Run: `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/mixing-desk/checks/desk-scenario` against the Dev_Server. Final run: exit 0, 45 checks, 42 passed, 0 failed, 3 not-run (two "bounce at 1280 only" notes, one reproducibility measurement, see below). Output: `desk-results.json` and one viewport screenshot per size. `npm run typecheck` passes.
- All eight items of the 7.6 TODO list are named checks at 360 x 780, 768 x 1024 and 1280 x 800 (strip count/order with 14 strips including a guest, strip and Master widths with sideways scroll, no page scroll, 138 touch controls at 44 x 44 or more, layout shift 0 over a fader drag + running meters + "silenced by solo", plate and Mini_Player not covering 124 focused controls, reduced motion, a keyboard run that saves once). The Mini_Player is made for real: a 15 second preview on the shop floor, then a client-side route to the table.
- Scenario at all sizes: fader (keyboard), pan and room kept over a reload. At 1280 only: Bounce, Bounce with the changed desk (two-channel, 21.5 MB), "Reset the desk" (confirm), Bounce again.
- **Frozen_Reference comparison, what was and was not possible.** Not possible: byte equality with `bounce-goldens.json`. Those hashes are of unit-fixture Projects with synthetic stems rendered under Node; the scenario bounces the Check_Record's real stems in the browser's Web Audio. No equality with the goldens is claimed. The SHA-256 of each browser Bounce is in `desk-results.json` under `bounces`. Not possible: a Bounce "with the desk absent" (the app has no switch for it); the untouched-desk Bounce stands in. Possible and done: default-mix WAV is mono (1 channel, 48 kHz, 24 bit); the changed-desk WAV differs from the default-mix WAV; default-mix Bounce after Reset against an untouched-desk Bounce after a reload.
- **Finding, not a desk defect: a browser Bounce is not byte-reproducible.** Three Bounces of the untouched desk (before any desk gesture, in one session and after a reload) differ from each other in about 37% of samples, by at most 15 steps of 24 bits (-115 dBFS, rms 0.7); headers are equal. So the same-bytes test cannot be made in the browser, and the check "default-mix Bounce after Reset matches the untouched-desk Bounce" passes on the noise floor (largest step 14 against a floor of 15), with the detail saying it is not byte equality. The byte-for-byte guarantee stays with the Node frozen tests. Likely source: Chromium's offline render or the stretcher; not traced. The desk is not involved (no desk node is added for the Default_Mix).
- **Deviation from the TODO, reduced motion.** The TODO asked for computed `transitionDuration` `0s` on `.mx-meter-fill` and the cap. The browser computes 0.2s, because `base.css` has a global reduced-motion rule (`transition-duration: var(--dur-fade) !important` and `transition-property: opacity, color, background-color, border-color !important`) that overrides `transition: none` in `mixpanel.css`. The moved properties (`transform` on the bar, `bottom` and `left` on the cap) are not in that list, so nothing eases. The check passes on that: no moved property has a running transition, with the computed values in the detail. The rule is the design language's ("a fade of at most 300 ms"), so I left the CSS alone.
- **Script defects fixed in my first run (not app defects):** the "saves once" check waited 900 ms but the keyboard run (600 ms) plus the Project autosave (500 ms) needs about 1.1 s; the Mini_Player gap was measured at the page end, not at the focused control. The cap of a horizontal slider measures 24 x 32; the pointer target is the slider's own box (48 px high), which is what the 44 px check measures. The script reports both.
- The 7.6 TODO boxes above are done by this script.

### Orchestrator note after task 9.6 (browser bounces are not byte-reproducible)
- `src/app` has no `Math.random` call (checked by search). The likely source of the run-to-run difference (at most 15 steps of 24 bits, about -115 dBFS) is the noise in the Tone.js drum voices, which the bounce used before this spec. The default-mix offline path builds no desk node (`deskPlanFor` returns `undefined`), so the difference predates the desk. It was not traced to a line. The byte-identity guarantee (R6) is proven by the Node tests against the Frozen_Reference (frozen-reference, bounceDefaultPath, deskOffline, P103). In the browser, the scenario checks the default-mix bounce only within that noise floor.

## Verification (step 10)

### 10.1 Typecheck

`npm run typecheck` (cf workers types, then tsc for the app, worker, cli and spike configs) ran once in the foreground. Exit code 0, no errors. No fix was needed.

### 10.2 Full test suite

`npm test` ran once in the foreground. Exit code 0. Test Files 310 passed (310). Tests 2870 passed, 1 todo (2871 total). Duration 129.31 s. No failure, so no fix was needed.

The one todo is `it.todo("live Tone drums versus offlineDrums ...")` in `tests/app/engine/bounce-parity.test.ts`. It is a browser-check placeholder from an earlier spec, not a desk test of this spec.

A search of `tests/` for `.skip`, `.todo`, `.fails`, `it.only`, `describe.only`, `test.only`, `xit` and `xdescribe` found no match in any desk test file (P99 to P111, desk-*, deskModel, deskText, deskKeys, mixParams, mixSchema, mixTracks, meterMath, roomImpulse, engine desk tests, MixPanel, BounceDialog.desk, useDesk, guestBounceDesk, bounceDialogFacts). The only other matches are `pytest.skip` calls under `tests/pipeline/`, which are outside this spec.

P103 (`tests/app/P103-default-mix-equals-frozen.property.test.ts`) run alone once more: 6 tests passed, 100.97 s (tests 99% of it).

### 10.3 Production build

- `npm run build` (vite build, run once in the foreground): exit code 0. No warnings printed. No fix needed. Output was not redirected to a file.
- Worker bundle: `index.js` 842.73 kB (gzip 199.84 kB), 142 modules.
- Client: 1199 modules, 13 chunks. Main chunks (kB, gzip):
  - `index-C3kjvf0Y.js` (entry) 275.18 (86.13)
  - `SeanceTable-D83qRKBX.js` 337.25 (106.35)
  - `table-DnuYK69R.js` 367.85 (89.41)
  - `SignalsmithStretch-DjTVxuJv.js` 99.17 (44.38)
  - `waveform-D8psxFOM.js` 53.33 (15.47)
  - `Turntable-z88bauNJ.js` 21.12 (7.10)
  - `ExportSheet-DhIu_sX2.js` 7.69 (3.02), `export-D8zEMeTt.js` 7.86 (3.34), `GuestPicker-CvLHlcTz.js` 7.21 (2.71), `padBank-BsqCaLTV.js` 5.47 (2.24), `peaks` 0.31, `tokens` 0.14
- CSS: `SeanceTable-CdBlgSth.css` 78.28 (11.66), `index-CrFNSHCy.css` 26.42 (6.77), `turntable` 8.43, `export` 5.76, `GuestPicker` 2.37.

### 10.4 Bundle check

`npm run check:bundle` ran once in the foreground. Exit code 0: "check:bundle: ok". The desk marker is in `assets/SeanceTable-D83qRKBX.js` only. It is absent from the entry chunk. Tone, the stretcher and the table marker are still lazy. The three route markers are in their own lazy chunks. Sizes below are the ones `check:bundle` prints (its own gzip, which differs slightly from vite's 86.13 kB figure in 10.3).

| Chunk | Before (1.2) raw / gzip | After raw / gzip | Change |
|---|---|---|---|
| Entry (`index-pbRE7MzN.js` before, `index-C3kjvf0Y.js` after) | 275184 B / 85221 B | 275184 B / 85224 B | raw 0 B, gzip +3 B |
| `SeanceTable` | 299747 B / 93644 B | 337258 B / 105421 B | raw +37511 B, gzip +11777 B (11.5 KiB) |

- Entry budget printed by the check: 85224 B gzip against 93184 B. Pass.
- Seance growth is 11.5 KiB gzip, under the R15.10 limit of 40 KiB.
- Entry search: `validateMix`, `schemaVersion`, `mixSchema`, `-inf`, `__GRAMOPHANTOM_DESK` and `deskModel` each occur 0 times in `index-C3kjvf0Y.js`. The raw size is identical to the byte, so no module moved into the entry.
- **Deviation (R15.2, owner decision needed):** the entry is 3 B larger in gzip and equal in raw. The cause is not a moved module. Rebuilding changed the hashed names of the lazy chunks that the entry names as strings (for example `SeanceTable-D83qRKBX.js`), and different hash text compresses a few bytes differently. Any change to a lazy chunk shifts this by a few bytes, so no code change removes it. No source change was made. Under a strict byte reading of R15.2 the gzip figure is 3 B over; the owner decides whether raw equality (the figure that shows no code growth) satisfies R15.2.

### 10.5 Licence check

`npm run check:licenses` ran in the foreground. The first attempt returned no exit code (the tool reported -1 after the four typeface lines), so it was run once more and finished normally. Exit code 0. Final line: "check:licenses: no GPL, LGPL, AGPL, empty or missing licenses found, apart from the allowed exceptions above."

- The script does not print a count of packages checked, so none is recorded. No dependency was added by this spec (`tests/app/desk-package-deps.test.ts` confirms `package.json` is unchanged).
- Typefaces, each "SIL Open Font License" read from its LICENSE file: `@fontsource-variable/bodoni-moda`, `@fontsource/big-shoulders-display`, `@fontsource/atkinson-hyperlegible`, `@fontsource/ibm-plex-mono`.
- Allowed exceptions (the existing owner-accepted entries in `ALLOWED_EXCEPTIONS`, dev-time tooling via miniflare, not in the bundle): `@img/sharp-win32-x64@0.35.5` ("Apache-2.0 AND LGPL-3.0-or-later") and `@img/sharp-wasm32@0.35.5` ("Apache-2.0 AND LGPL-3.0-or-later AND MIT").
- No failing finding. No fix was needed. Output was not redirected to a file.

### 10.6 Browser check of earlier features

`$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/check-browser"; npx tsx scripts/check-browser.ts` ran once in the foreground against the running Dev_Server (http://localhost:5173). Exit code 0. Final line: "All checks passed." Every printed check line was PASSED (screens at 1280x800, 768x1024 and 360x780, the pads and chop checks, the greyed lanes, the song-builder scenario at three widths, the starter scenario at three widths, and `song-builder:no-other-host`). No check failed, so no spec-caused or pre-existing failure was found and no app or script change was made. Output went to the terminal only (not redirected). Screenshots and other files the script writes went into `.kiro/specs/mixing-desk/checks/check-browser`. `GRAMOPHANTOM_CHECKS_DIR` was cleared afterwards with `Remove-Item Env:GRAMOPHANTOM_CHECKS_DIR`.

### 10.7 Look v2 screenshots

`$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/look-v2-shots"; npx tsx scripts/look-v2-shots.ts; Remove-Item Env:GRAMOPHANTOM_CHECKS_DIR` ran once in the foreground against the running Dev_Server (http://localhost:5173). Exit code 0. The script printed 30 lines, all `OK`, with no failure. The 30 PNG files are in `.kiro/specs/mixing-desk/checks/look-v2-shots`: for each of 1280x800, 768x1024 and 360x780, the shop floor, and the record, séance and export screens for the records down-home-blues, cecilia and silver-threads (10 per width). The folder holds exactly those 30 files. `git status --porcelain` shows no new path outside `.kiro/specs/mixing-desk/` and the spec's own earlier source and test files, which were already untracked before the run. No check failed, so no app or script change was made. Output went to the terminal only.
### 10.8 First-visit check
`$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/first-visit"; npx tsx scripts/check-browser.ts --only first-visit; Remove-Item Env:GRAMOPHANTOM_CHECKS_DIR` ran once in the foreground against the running Dev_Server (http://localhost:5173). `--only first-visit` is the right flag: `check-browser.ts` hands it to `runFirstVisitChecks` in `scripts/first-visit-checks.ts`, which honours `GRAMOPHANTOM_CHECKS_DIR`. Exit code 0. `results.json` holds 53 checks, 0 failed. They cover Hear it built, the starter and the playhead at three widths, the guide (region, not dialog, at most half the viewport, Got it, Escape, reload, blocked storage), the lane-to-pad drag, and `no request left the Dev_Server origin`. No check failed, so no app or script change was made.
Files written in `.kiro/specs/mixing-desk/checks/first-visit`: `01-shop-floor-1280x800.png`, `02-arrange-after-hear-it-built-1280x800.png`, `02-arrange-after-hear-it-built-768x1024.png`, `02-arrange-after-hear-it-built-360x780.png`, `03-guide-1280x800.png`, `03-guide-360x780.png`, `05-blues-chord-row-1280x800.png`, `06-lane-to-pad-drop-1280x800.png`, `results.json`, `summary.md`.

### 10.9 Guest-scenario check

- Command: `GRAMOPHANTOM_CHECKS_DIR=.kiro/specs/mixing-desk/checks/guest-scenario; npx tsx scripts/check-guest-scenario.ts`. Exit code 0. 103 of 103 checks passed (34 per viewport at 1280x800, 768x1024 and 360x780, plus only-the-dev-server-origin).
- Covers R10.4, R10.5, R10.8: the Provenance_File names the host then the guest, has one closing sentence, and gives each record its rule and transfer credit. The guest track WAV is named for the guest record and has sound. No WAV mixes two records. An unavailable guest pad reads unavailable and loads no audio.
- Files in checks/guest-scenario: 18 PNGs (six per viewport: picker-record, picker-spirit, picker-stretch, bank-with-guest-pads, bounce-stems-done, unavailable-pad) and guest-results.json.
- No failures; no fix needed.


### 10.10 Song-shelf scenario
- Command: `npx tsx scripts/song-shelf-checks.ts --out .kiro/specs/mixing-desk/checks/song-shelf`, run once in the foreground against the running Dev_Server (http://localhost:5173). Exit code 0. Output: "All song-shelf checks passed."
- Checks: 29 passed, 0 failed. 10 at 1280x800 (including bounce-one-with-song-tag), 9 at 768x1024, 10 at 360x780 (including controls-44-by-44). They cover write-three-takes, rename-one, delete-and-undo, keyboard-switching (1 tab stop), reload-keeps-all-three (3 rows after reload), no-sideways-scroll, edited-time-in-full, no-blank-area-under-buttons, no-layout-shift-in-shelf, and at 1280x800 bounce-one-with-song-tag (song "Take 1", tag `take-1`, WAV plus provenance file).
- Covers R1.8 and R9.14: switching the Active_Song and a reload both keep each song's own state.
- Files in checks/song-shelf: `shelf-1280x800.png`, `shelf-768x1024.png`, `shelf-360x780.png`, `shelf-results.json`.
- No failures; no fix needed.

### 10.11 First-load check ("after")

- Build was current: no file under `src/` is newer than the 10.3 build output (`index.html` of the build).
- Command: `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/mixing-desk/checks/first-load`, once, foreground, Dev_Server on 5173. Exit code 0: "all checks passed". The script keeps other labels in `results.json` (one key per label) and rebuilds `summary.md` from all of them, so the folder is the same as task 1.2 and holds both `before` and `after` (the 1.2 run used the label `before`). Nothing was overwritten. New files: `after-*.png` screenshots.
- The script's own "after" checks also passed: CLS under 0.05 in every run at both viewports, needle drop median 6.9 ms (limit 50), click to record title 71 ms (limit 400), fallback shows and nothing moves.

| Figure | Before (1.2) | After | Change |
|---|---|---|---|
| Entry chunk, raw (`check:bundle`) | 275184 B | 275184 B | 0 B |
| Entry chunk, gzip (`check:bundle`) | 85221 B | 85224 B | +3 B (hash text in lazy chunk names, see 10.4) |
| Entry JS transferred before idle (both viewports) | 85265 B | 85268 B | +3 B |
| All bytes before idle | 260942 B | 261041 B | +99 B |
| Seance_Chunk raw | 299747 B | 337258 B | +37511 B |
| Seance_Chunk gzip | 93644 B | 105421 B | +11777 B (11.5 KiB, limit 40 KiB) |
| CLS median, 1280x800 | 0 | 0 | 0 (every run 0) |
| CLS median, 360x780 | 0.0001 | 0.0001 | 0 (every run 0.0001) |
| FCP = LCP median, 1280x800 | 1508 ms | 1492 ms | -16 ms |
| FCP = LCP median, 360x780 | 1548 ms | 1464 ms | -84 ms |

- CLS is within before + 0.001 at both viewports, so no Mix-panel investigation was needed. The Mix panel renders only in Arrange on the Seance table, which the first-load check never opens.
- The Seance_Chunk is not loaded on first load; its figures are the `check:bundle` ones from 10.4. The +3 B entry gzip deviation stays as recorded in 10.4 (owner decision).
- FCP/LCP differences are within run-to-run noise (runs vary by about 100 ms); no regression.
- Reference machine: Windows 11 Pro, Intel Core Ultra 9 285K, 63 GB RAM, Node 22, headless Edge. Throttle: 1.6 Mbps down, 750 kbps up, 150 ms RTT, CPU 4x slower. Medians of 3 runs per viewport.
- No staging, no commit, nothing outside `.kiro/specs/mixing-desk/`.

### 10.12 Desk browser scenario and screenshots

- Command: `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/mixing-desk/checks/desk-scenario`, once, foreground, against the running Dev_Server (http://localhost:5173). Exit code 0. "42 of 45 checks passed, 0 failed." So 42 passed, 0 failed, 3 not-run. No fix to the app or script was needed, and no re-run.
- Not-run checks:
  - `bounce-and-reset-comparisons` at 360x780 and at 768x1024 (2 checks): a Bounce renders the whole song and does not depend on the viewport, so it runs at 1280x800 only.
  - `default-mix-bounce-is-byte-reproducible-in-the-browser` at 1280x800: two Bounces of the untouched desk are not byte-equal (935109 of 3584136 samples differ, largest step 15 of 8388608, about -115 dBFS; after a reload 209902 differ, largest step 14). This is the known Tone noise from the orchestrator note after 9.6, so the script records it as not-run and uses it as the noise floor.
- What the script compared for the default-mix bounce: it did NOT compare with the Frozen_Reference, and byte equality with `bounce-goldens.json` is not claimed (the goldens are Node renders of synthetic fixture stems; the browser bounces the real stems). It compared the default-mix bounce after "Reset the desk" with the first untouched-desk bounce: header equal, 226951 of 3584136 samples differ, largest step 13 (-116.2 dBFS), under the measured floor of 15. Both are mono, 48000 Hz, 24-bit, 10752000 data bytes. The byte-identity guarantee (R6) stays with the Node tests (frozen-reference, bounceDefaultPath, deskOffline, P103).
- Shown by the script: fader, pan and room kept after reload (lane:voice level 1.5, lane:band level -2, pan 10, room Parlour, all at three widths); the changed-desk bounce differs from the default-mix bounce (changed 4eaea165d350ded2, stereo, 21504454 bytes; default ddcc9ed15a60b447, mono, 10752454 bytes); no horizontal page scroll at 360, 768 and 1280 (before and at the end); 138 touch controls measured at each width with 0 under 44 x 44 (the 24 x 32 drawn knob sits inside a slider whose own box was measured); Reset the desk restores the default values; the Bounce delivered a WAV and provenance file three times.
- Screenshots (in `.kiro/specs/mixing-desk/checks/desk-scenario`): `360x780-desk.png`, `768x1024-desk.png`, `1280x800-desk.png`. Results also in `desk-results.json`.

## Task 11.2 (ticks)
- Every task in `tasks.md` is ticked. None failed or was blocked. The open items for the owner are listed in the Summary under "Left open for the owner": R15.2, R17.9, a stateful component renderer, the P105 tail clash and `--desk-strip-h`. They are recorded decisions, not failed tasks.

## Follow-ups (after review, commit a27b4e0)

The owner reviewed and committed the spec as a27b4e0. The P103 run-time decision and the other deviations above stand. Four follow-ups, tasks 12.1 to 12.5 in tasks.md:

1. Meter readout: the idle meter's "-inf" beside the "0.0 dB" level field reads like the Level. Make it clearly a peak (12.1).
2. Strip height: `--desk-strip-h` (832px) was a CSS estimate. Measure it in the browser at three widths and set it to fit (12.2).
3. Largest project: "the largest valid Project" now carries the Default_Mix. Give it a maximal Mix and keep the 1 MiB assertion (12.3).
4. P103 coverage: count the generator's features over one 100-run and require at least 5 percent each (12.4).

Results are recorded below as each task finishes.

### Task 12.1 (meter readout reads as a peak)

- **Change:** `PeakMeter.tsx` shows a "peak" caption (`.mx-meter-caption`: `--font-label` 600, capitals, `--parchment-3`, `--text-small`) above the value, in one `.mx-meter-readout` block. Both lines always exist (`min-height` from `--space-2` and `--space-3`), so nothing shifts. The value shows "—" (U+2014, `METER_IDLE_TEXT`) before the first frame and after the meter goes idle, and the live `formatLevel` text while playing. The readout is `aria-hidden`; the meter keeps `role="meter"`, the name "<Track> peak" and `aria-valuenow`. `aria-valuetext` is "no reading" while idle (also the initial markup) and the spoken dB while playing, still at most one write a second with the trailing write.
- **Choice (how idle is told from a silent frame):** `MeterSink` gained an optional `idle()` in `meterClock.ts`. The clock calls it on `setRunning(false…)` and on `dispose`, right after the existing silent `set(-Infinity, false)` (so the bar and over mark clear as before). `clear()` ("Clear over") and a playing silent frame call only `set`, so a real silent frame keeps "-inf" and "minus infinity decibels". A failed sink gets no `idle()` and keeps "Meter unavailable". It is optional so sinks that only draw frames (many existing tests) need no change. A `playing` prop was rejected: the clock, not the panel, knows when frames stop (hidden or off-screen too).
- **Refactor:** the sink code moved out of the effect into exported `bindMeterSink(elements, clock)` in `PeakMeter.tsx`, behaviour unchanged, so it can be tested in the node environment with plain objects (there is still no DOM renderer).
- **Tests:** new `tests/app/components/PeakMeter.test.tsx` (caption, "—", "no reading", no "-inf" in idle markup, "-inf" kept for a silent playing frame, throttle with trailing write) and three cases in `tests/app/engine/meterClock.test.ts`. No existing assertion changed or weakened; the "Existing tests that change" table has the rows.
- **Result:** `npm run typecheck` passed. `npx vitest --run tests/app`: 264 files, 2378 passed, 1 todo, 0 failed. Nothing under `src/rights`, `tests/rights` or `src/worker` touched; Frozen_Reference untouched; nothing committed or staged.

### Task 12.2 (strip height measured, `--desk-strip-h` set)

- **How measured:** `scripts/check-desk-scenario.ts` gained `STRIP_HEIGHT_SOURCE` and the checks below, plus a `--strip-height-only` flag (open the desk at each width, run only these checks, print `MEASURE` lines; used with `--out $env:TEMP\desk-measure` so nothing is written in the repo). Song: Down Home Blues in Arrange, starter summoned, guest band borrowed (14 strips: 13 Program rows and 1 guest; includes a Greyed_Lane strip "tuba" and four disabled strips with their reason). To make every strip show the tallest state, the measurement adds the "plays nothing in this song" reason and the "silenced by solo" line to any strip without them, then removes them. The over row always reserves its height. Natural height is read with `min-height: 0` on the strips and the strips area and `align-items: flex-start` (so nothing stretches), then restored.
- **Measured (identical at all three widths):** tallest strip, natural: scrollHeight 866 px, border box 867.8 px (min-height is a border-box size). Greyed strip: 115 px (117.4 border box). Master strip natural: 645 px (647.4 border box); it is shorter than a strip, so it does not set the reserved height. With the old token (832 px) every strip was 866 px client height, so 832 was too small by 36 px and the strips grew past the reservation (a layout shift when the data arrived).

| Width | Strip scrollHeight | Strip border box | Master natural (border box) | Strips area client height (new token) |
|---|---|---|---|---|
| 1280 x 800 | 866 | 867.8 | 645 (647.4) | 886 |
| 768 x 1024 | 866 | 867.8 | 645 (647.4) | 886 |
| 360 x 780 | 866 | 867.8 | 645 (647.4), wraps under the strips | 870 (Master wraps) |

- **Token:** `--desk-strip-h` 832px to **872px** (smallest multiple of 8 at or above 867.8). Blank below the tallest strip 4.2 px.
- **One extra CSS change:** the strips area (`.mx-desk > .mx-strips, .mx-empty`) now has `min-height: calc(var(--desk-strip-h) + var(--space-2))`, since the area adds 8 px padding top and bottom around the strips; with the bare token it would still grow on load. Strips keep `min-height: var(--desk-strip-h)`. A horizontal scrollbar, where the browser draws one that takes space, is not reserved.
- **New permanent checks (all three widths):** `strip-no-clip` (every strip and the Master: scrollHeight <= clientHeight + 1) and `strip-no-extra-blank` (tallest non-greyed strip's natural border-box height within 8 px of `--desk-strip-h`, and not above it). With 872 px all six passed. The full scenario was not run (task 12.5).
- **Checks run:** `npm run typecheck` passed; `npx vitest --run tests/app/colour.test.ts tests/app/components`: 37 files, 497 tests passed (the multiple-of-8 check for `--desk-strip-h` included). The design.md table still lists 400px for this token, untouched.

### Task 12.3 (largest valid Project with a maximal Mix)

- **Size:** the serialized Project is **514,645 bytes**; headroom under 1 MiB (1,048,576) is **533,931 bytes** (about 51 percent). The Mix itself is a small share of it.
- **Strips:** exactly 64 (`MAX_MIX_STRIPS`). The Project holds 26 banks, 8 guests, `original`, `drums` and 4 parts (40 Tracks), plus 24 `lane:` strips. The validator does not check lane ids against the Project (lanes belong to the host record), so a lane strip survives. Strips for banks and guests survive only when the Project has them. A guest also survives only when a Pad borrows from it, so all 8 Guest_Entries (100-character ids, 120-character text, 12 stems) are used by the Pads (`slice.record`).
- **Values:** every strip has level, and master, -59.99999999999999 (the longest finite form), pan -100, send 100, mute true, solo true (`false` is the longer text but is a default value, so "off default" won), room `picture-palace`. Lane ids are 69 characters, guest ids 106.
- **Test fix of an input order:** the case's section overrides listed `fill` after `trackMutes`; the stored form puts `fill` first, so `serialize(parse(text)) === text` failed. The input now lists `fill` first. No assertion changed.
- **Added assertions:** parse ok, 64 strips, room, `serialize(parse(text)) === text`. The under-1 MiB and validates assertions are unchanged.
- **Result:** `projectMigrate`, `projectSchema` and P107: 3 files, 28 tests passed. `npm run typecheck` passed. Nothing under `src/rights`, `tests/rights` or `src/worker` touched; nothing committed or staged.

### Task 12.4 (P103 generator coverage)
- **Counter:** the main 100-run property in `tests/app/P103-default-mix-equals-frozen.property.test.ts` now counts per compared run (there is no `fc.pre`, so all 100 runs are compared), prints the counts once with `process.stderr.write` after `fc.assert`, then asserts each feature is at least `ceil(0.05 × runs)` = 5. Guests and Pad steps are counted only when the Project has a Pad_Bank, because the render ignores them otherwise. Transitions are read from the Song overrides.
- **Generator change:** the first draw would have put guests 1 and 2 near 6.7 percent each, too close to the 5 percent floor. `bank` weights went from (false, false, true) to (false, true, true), and `guests` from (0, 0, 0, 1, 2) to (0, 0, 1, 2). The property, the 100 runs and the timeout are unchanged. The other P103 cases use their own generators and are unaffected.
- **Counts (compared runs 100):** synth parts 42, pad steps 56, Pad_Bank 65, guests 0: 71, guests 1: 13, guests 2: 16, riser 19, drop 21, tape-stop 22, 2-section Songs 26. All at or above 5.
- **Result:** the P103 file passed (6 tests, about 110 s). `npm run typecheck` passed. The P103 file was run twice because the first run's output was lost to a pipe; both passed. Frozen_Reference files, manifest and goldens untouched; nothing under `src/rights`, `tests/rights` or `src/worker`; nothing committed or staged.

### Task 12.5 (checks and the desk scenario)
Every step ran alone, in the foreground. No fix was needed and nothing was edited. Dev server was already on http://localhost:5173 and was not started.
- **1. `npm run typecheck`:** exit 0 (all four tsc projects clean).
- **2. `npm test`:** exit 0. 311 test files passed (0 failed). 2878 tests passed, 1 todo, 0 failed (2879 total). Duration 140.12 s.
- **3. `npm run build`:** exit 0. Entry `index-VZgODefj.js` 275.18 kB, gzip 86.13 kB (Vite's own gzip figure). `SeanceTable-DzmaaGkU.js` 337.55 kB, gzip 106.45 kB. Other chunks: table 367.91 kB, SignalsmithStretch 99.17 kB, waveform 53.33 kB.
- **4. `npm run check:bundle`:** exit 0, "ok" (entry within its 93184 B gzip budget).

| Chunk | Now (raw / gzip) | Task 1.2 baseline | Change vs 1.2 | a27b4e0 | Change vs a27b4e0 |
|---|---|---|---|---|---|
| Entry | 275184 / 85218 | 275184 / 85221 | 0 / -3 | 275184 / 85224 | 0 / -6 |
| SeanceTable | 337555 / 105529 | 299747 / 93644 | +37808 / +11885 | 337258 / 105421 | +297 / +108 |

  The Seance chunk growth since a27b4e0 is the 12.1 meter readout (caption, idle text, `bindMeterSink`) plus the 12.2 CSS.
- **5. `npm run check:licenses`:** exit 0. No GPL, LGPL, AGPL, empty or missing licences, apart from the two owner-accepted dev-time exceptions (`@img/sharp-win32-x64`, `@img/sharp-wasm32`). The four typefaces are SIL OFL.
- **6. `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/mixing-desk/checks/desk-scenario`:** exit 0. 51 checks: **48 passed, 0 failed, 3 not run.** Wrote `360x780-desk.png`, `768x1024-desk.png`, `1280x800-desk.png` and `desk-results.json` in that folder.
  - **New checks:** `strip-no-clip` passed at 360, 768 and 1280 (0 of 14 strips and the Master with scrollHeight over clientHeight + 1). `strip-no-extra-blank` passed at all three (tallest strip 867.8 px against `--desk-strip-h` 872 px, difference 4.2 px, limit 8).
  - **Not run (3):** `bounce-and-reset-comparisons` at 360x780 and at 768x1024 (by design, run at 1280 only). `default-mix-bounce-is-byte-reproducible-in-the-browser` at 1280x800: two untouched browser Bounces differ (about 941k of 3.58M samples, largest step 22 of 8388608, -111.6 dBFS), so byte equality can't be tested; the reset comparison passed against that noise floor.
  - **Meter readout:** the scenario has no dedicated check for it. I read the 1280x800 screenshot: every strip and the Master show the caption "PEAK" with "—" beneath it while idle, apart from the "0.0 dB" Level field. During playback the scenario saw live values (for example "-10.9 dB", "0.7 dB") and "-inf" for a silent playing frame, with 0 layout shift.
- Nothing under `src/rights`, `tests/rights` or `src/worker` touched; Frozen_Reference files, manifest and goldens untouched; nothing committed or staged.

### Follow-ups closed
- Tasks 12.1 to 12.5 are ticked. The Summary's open item on `--desk-strip-h` (832px estimate) is resolved by 12.2: the token is now 872px, set from a browser measurement (tallest strip 867.8 px at all three widths). The browser scenario checks it with strip-no-clip and strip-no-extra-blank.
