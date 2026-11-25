# Implementation Plan: Mixing Desk

## Overview

Eleven steps, in the owner's order. First freeze today's Bounce and Stem_Bounce path as the Frozen_Reference, and take the "before" measurements, before any file under `src/` is edited. Then the pure modules with their property tests, the offline render, the live graph, the UI, the static scans, the verification runs, and `notes.md`. Pure modules go under `src/app/audio/`, Engine code under `src/app/engine/`, screen code under `src/app/screens/SeanceTable/`. The language is TypeScript in strict mode (no `any`). Property tests are `tests/app/P<N>-<slug>.property.test.ts` with the numbers P99 to P111 fixed by the requirements, at least 100 cases each, with shared generators in one file, `tests/app/desk-generators.ts`.

## Standing rules for every task

- **Hard ordering rule from the owner:** task 1.1 (the Frozen_Reference) and task 1.2 (the "before" baseline) finish before any file under `src/` is edited. Do not start task 2 until both are ticked.
- Run commands in PowerShell 7 only, one command per line, in the foreground. No `Start-Process`, no `Start-Sleep`, and no log file written into the repository (do not redirect output to a file in the repo). The only files the check scripts write are the ones they write themselves into the Checks_Folder.
- The Dev_Server on `http://localhost:5173` is started by the owner. No task starts it. A browser script that cannot reach it exits with code 2; then leave the task open and record it in `notes.md`.
- Run tests once with `npx vitest --run <path>`, never in watch mode. Typecheck with `npm run typecheck`.
- No edits under `src/rights/`, `tests/rights/` or `src/worker/`. No `cf deploy`, nothing `--remote`, no `cloudflare.config.ts` change, no change to the `dependencies` or `devDependencies` of `package.json`.
- The Frozen_Reference files, `frozen-manifest.json` and `bounce-goldens.json` are never edited after task 1.1. If a task seems to need such an edit, stop, leave the task open, record it in `notes.md` and ask the owner.
- `level.ts` and `wav.ts` edits are append-only. `peakOf`, `sliceLevels`, `spanPeak`, `peakGuard` and `writeWav` are not edited. The default render path keeps its statements and order.
- Colours, sizes, spaces and durations come from `src/app/styles/tokens.css` only. A new token goes into that file first, with its contrast pair in the existing contrast test.
- Never weaken an existing assertion. Edit an existing test only where this spec changes its subject, and write the edit into `.kiro/specs/mixing-desk/notes.md` first.
- No slurs, artist photos, label logos or performer names anywhere, including test data and default names.
- No sub-agent of the kirocrew family is used for any task.
- Make no git commit and stage nothing in any task. The owner commits after review.
- No test-related sub-task is optional in this plan: the owner wants every test written and run, so no sub-task carries the `*` postfix.
- If a task would break one of these rules, leave it open and record the task and the rule in `notes.md`.

## Tasks

- [x] 1. Freeze today's behaviour and measure (before any edit under `src/`)
  - [x] 1.1 Make the Frozen_Reference, its manifest, goldens and tests
    - First run `git status --porcelain -- src`. If it prints anything, stop and ask the owner. Then record `git rev-parse HEAD`.
    - Copy from `HEAD` into `tests/app/engine/frozen/`: `bounceFrozen.ts` (from `src/app/engine/bounce.ts`), `stemBounceFrozen.ts` (from `src/app/engine/stemBounce.ts`, importing `./bounceFrozen.js`), `guestProvenanceFrozen.ts` (from `src/app/audio/guestProvenance.ts`) and `guestBounceFrozen.ts` (from `src/app/screens/SeanceTable/guestBounce.ts`, importing the frozen provenance). Change only import paths and export names, as `tests/app/audio/starterLegacy.ts` does. `src/` never imports these files.
    - Write `frozen-manifest.json` with the commit hash and the SHA-256 of each of the four files.
    - Add `scripts/capture-bounce-goldens.ts` (runs with `tsx`, typechecks under `tsconfig.cli.json`). It runs the frozen code on fixed fixture Projects (a Song with several Sections, a Scene Bounce, a Song with a Pad_Bank, a Song with a Guest_Record) with the stand-in contexts the existing bounce tests use (no real `AudioContext`, no clock, no random), and writes `bounce-goldens.json` with the SHA-256 of the WAV bytes of the full Bounce, each Scene, each Stem file and each Provenance_File. Run it once with `npx tsx scripts/capture-bounce-goldens.ts`.
    - Write `tests/app/engine/frozen-reference.test.ts`: a manifest test (each frozen file's hash equals the manifest) and a golden test (the frozen code's output hashes equal `bounce-goldens.json`, reporting file, first differing byte offset and Project on failure).
    - Run `npx vitest --run tests/app/engine/frozen-reference.test.ts`. Make no git commit and stage nothing: the owner commits after review. The Frozen_Reference files are written once and left unedited.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.8, 6.9_
  - [x] 1.2 Baselines before any `src/` edit, and create `notes.md`
    - Run `npm run typecheck`, then `npm test`, and record both results in `.kiro/specs/mixing-desk/notes.md`.
    - Run `npm run build`, then `npm run check:bundle`, and record the entry chunk size and the Seance_Chunk size in bytes.
    - With the Dev_Server running, run `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/mixing-desk/checks/first-load`. Record the entry chunk size, the Seance_Chunk size, the cumulative layout shift, and the reference machine.
    - Save `tests/app/fixtures/package-deps-before.json` holding the `dependencies` and `devDependencies` objects of `package.json` as they are now.
    - In `notes.md` put the base commit hash from task 1.1 (used by the scope scan in task 9.4), the "Existing tests that change" table from the design (to be filled as edits are made), and a section for deviations and results.
    - _Requirements: 15.2, 15.9, 16.5, 17.12_

- [x] 2. Pure modules and their property tests
  - [x] 2.1 Implement `src/app/audio/deskModel.ts`
    - Types `MixTrackId`, `RoomChoice`, `DeskStrip`, `DeskStripEntry`, `DeskMix`; constants (`DEFAULT_STRIP`, `DEFAULT_MIX`, `LEVEL_STEP`, `LEVEL_STOPS` 134, pan and send ranges, `MAX_MIX_STRIPS` 64); `isDefaultStrip`, `isDefaultMix`, `stripOf`, `withStrip` (drops default strips, keeps sorted order), `normalizeMix`, `snapLevel`, `snapWhole`, `parseLevelText`, `parseWholeText` (clamp, then round a tie away from zero; `-inf` and `-infinity` in any case; NaN, empty and infinity numerals refused). Add the file to the explicit list in `tests/app/audio/purity.test.ts`.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 3.1, 3.2, 9.2_
  - [x] 2.2 Create the shared generators and example tests for `deskModel`
    - `tests/app/desk-generators.ts`, built on `tests/app/generators.ts`: `DeskMix`, `MixTrackId`, Level, Pan, Room_Send, Room, version 1 to 4 Projects, and a separate generator of out-of-range and damaged values for P107. In-range generators produce only values inside the ranges of Requirements 2, 3 and 9.
    - `tests/app/audio/deskModel.test.ts`: exact-value examples for the 134 stops, `withStrip`, clamping, rounding at ties, and the typed-value refusals.
    - _Requirements: 2.2, 2.6, 2.7, 2.8, 17.3_
  - [x] 2.3 Implement `src/app/audio/panLaw.ts`
    - `panGains(pan)` as the design gives it: clamp to -100..100, NaN is 0, `left = √2·cos θ`, `right = √2·sin θ`, with exact special cases at -100, 0 and 100. Add to the purity list.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.10_
  - [x] 2.4 Write property test for the pan law
    - **Property 100: The pan law is equal-power, monotonic and mirrored**
    - **Validates: Requirements 5.3, 5.4, 5.12**
    - File `tests/app/P100-pan-law.property.test.ts`, with examples for (1, 1) at 0, left 0 at 100, right 0 at -100, NaN and out-of-range input.
  - [x] 2.5 Add the level functions to `src/app/audio/level.ts`
    - Append `LEVEL_FLOOR_DB`, `LEVEL_MAX_DB`, `levelToGain`, `gainToLevel` and `peakGuardCommon` (one common gain, same formula as `peakGuard`, same result as `peakGuard` for one channel). No existing function is edited. Re-run `npx vitest --run tests/app/engine/frozen-reference.test.ts` afterwards.
    - _Requirements: 5.6, 5.10, 7.3, 8.11, 10.9_
  - [x] 2.6 Write property test for the level gain round trip
    - **Property 102: Level-to-gain and gain-to-level round trip**
    - **Validates: Requirements 5.6, 5.14**
    - File `tests/app/P102-level-gain-round-trip.property.test.ts`, plus an example test that `peakGuardCommon` on one channel equals `peakGuard` and that two channels keep their left to right ratio.
  - [x] 2.7 Implement `src/app/audio/roomImpulse.ts`
    - `ROOM_SPECS` with the numbers of the design (lengths 0.9, 1.5, 3.6 s; RT60 0.6, 1.0, 2.4 s; pre-delay, taps and seeds as the table gives), `ROOM_SAMPLE_RATES`, `ROOM_TOTAL_ENERGY`, `roomImpulse` (seeded `mulberry32` from `prng.ts`, triangular noise tail, damping low-pass, early taps, 10 ms fade-out, one energy normalisation to 2), `roomTailSeconds`. A bad room or sample rate throws `RangeError` naming the argument. Add to the purity list.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8, 4.11_
  - [x] 2.8 Write property test for the Room_Impulse
    - **Property 101: Room_Impulse is deterministic, finite, ordered and energy-matched**
    - **Validates: Requirements 4.1, 4.2, 4.4, 4.5, 4.6, 5.13**
    - File `tests/app/P101-room-impulse.property.test.ts`. Add examples in `tests/app/audio/roomImpulse.test.ts`: the last 5 percent is at least 60 dB below the total, left and right differ, the two `RangeError` messages, and the 48 kHz generation time of the longest Room against 250 ms (record the measured figure in `notes.md`).
  - [x] 2.9 Implement `src/app/audio/mixParams.ts`
    - `resolveMix` (silent reason precedence `muted`, `level-off`, `solo-elsewhere`; `anySolo` counts only strips in `ids`; a missing strip resolves as `DEFAULT_STRIP`; send is 0 when the Room is `off`), `stripNodePlan`, `outputPlan`, `needsDesk` and their types. Imports only from `src/app/audio/`. Add to the purity list.
    - _Requirements: 2.9, 2.10, 2.11, 2.12, 2.13, 5.1, 5.9, 7.1, 7.2, 7.6, 7.7_
  - [x] 2.10 Write example tests for `mixParams`
    - `tests/app/audio/mixParams.test.ts`: Default_Mix gives only neutral strips and `needsDesk` false; solo silencing; precedence of reasons; Room off gives send 0; `outputPlan` causes `pan`, `room`, `pan-and-room`, and tail 0 for a Room with no audible send; a missing strip.
    - _Requirements: 2.10, 2.11, 2.12, 5.9, 7.1, 7.2, 7.6, 7.7_
  - [x] 2.11 Implement `src/app/audio/mixSchema.ts` and the version 4 Project_File
    - `validateMix(raw, known)` and `mixToStored` (`"-inf"` for minus infinity, fixed key order, sorted by id, default strips dropped), with the refusal reasons and messages of the design (`field-out-of-range`, never throws, drops strips for a missing bank or guest). In `projectSchema.ts`: `PROJECT_SCHEMA_VERSION = 4`, rename the current interface `ProjectFileV3` (still exported), new `ProjectFile` with `mix`, `serializeProject` writes `mix` after `guests`, `dropDanglingRefs` drops strips for missing banks and guests, `bad-schema-version` names the number for a version above 4. In `projectMigrate.ts`: `migrateV2` returns `ProjectFileV3`, new `migrateV3`, `migrateProject` chains 1 to 2 to 3 to 4. Set `mix: DEFAULT_MIX` in `src/app/lib/projectState.ts` `initialProject` and in `useProject.build`.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.16_
  - [x] 2.12 Update the existing tests that the version 4 change touches
    - First write each edit into the "Existing tests that change" table of `notes.md`. Then edit `tests/app/audio/projectSchema.test.ts`, `projectMigrate.test.ts`, `tests/app/lib/projectFile.test.ts`, `tests/app/a11y/song-builder.test.tsx`, `tests/app/components/announcements.test.tsx`, `section-options.test.tsx`, `ProjectFileBar.test.tsx` and `tests/app/P92-take-invariants.property.test.ts` so `ProjectFile` fixtures use `schemaVersion: 4` with `mix: DEFAULT_MIX` (or one shared helper), and `tests/app/P73-guest-migration-lossless.property.test.ts` so `migrateV2` keeps its expectation and `migrateProject(v2)` adds `schemaVersion: 4, mix: DEFAULT_MIX`. No assertion is weakened.
    - _Requirements: 9.7, 9.8, 9.17_
  - [x] 2.13 Write property test for storage and migration
    - **Property 107: Mix storage, migration and serialization are lossless and total**
    - **Validates: Requirements 9.17**
    - File `tests/app/P107-mix-storage-and-migration.property.test.ts`. Add `tests/app/audio/mixSchema.test.ts` with an example for each refusal reason of Requirement 9, criterion 3 (reason `field-out-of-range`, message naming the field), the default stored shape (`"mix":{"strips":[],"master":0,"room":"off"}`), `"-inf"` round trip, more than 64 strips, a file over 1 MiB, a `schemaVersion` of 5 and of 3.5, and dropping a strip for a deleted bank or guest.
  - [x] 2.14 Implement `src/app/audio/deskText.ts`
    - `formatLevel`, `formatPan`, `formatSend`, `levelWords`, `panWords`, `sendWords`, `announceText`, `skipReasonText`, `ROOM_LABELS`, with the display and spoken forms of the design table. Add to the purity list.
    - _Requirements: 1.10, 2.1, 2.3, 2.4, 3.1, 3.3, 8.4, 13.9_
  - [x] 2.15 Write example tests for `deskText`
    - `tests/app/audio/deskText.test.ts` with exact strings: `-3.5 dB`, `0.0 dB`, `3.0 dB`, `-inf`; `C`, `L 40`, `R 100`; `30%`; "minus 3.5 decibels", "0 decibels", "plus 3 decibels", "minus infinity decibels", "centre", "40 left", "100 right", "30 percent"; the four Room labels "Off", "Parlour", "Dance hall", "Picture palace"; the three skip reasons "muted", "solo on another strip", "level at minus infinity"; "Voice level minus 3.5 decibels".
    - _Requirements: 13.9, 17.4_
  - [x] 2.16 Implement `src/app/audio/deskKeys.ts`
    - `stepValue(control, value, key)` for `level` (virtual -60.5 at minus infinity, Arrow 0.5, Page 6, Home 0, End minus infinity, clamp at 6, below -60 gives minus infinity), `pan` and `send` (Arrow 1, Page 10, Home 0, End null, clamp), null for other keys. Add to the purity list.
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6_
  - [x] 2.17 Write property test for keyboard steps
    - **Property 110: Keyboard stepping matches the pure step function**
    - **Validates: Requirements 13.15**
    - File `tests/app/P110-keyboard-steps.property.test.ts`: fold generated key sequences, check the 134 stops, the minus infinity round trips (Arrow Up from minus infinity gives -60, Arrow Down from -60 gives minus infinity), clamping, and Home returning the default.
  - [x] 2.18 Implement `src/app/audio/mixTracks.ts`
    - `deskStripsOf(rows, guests)` (the Program's row order, guest strips after the last Pad_Bank, none for Transitions), `stripOfEvent(event, banks)` (drums, `part:<i>`, `guest:<id>` for a borrowed slice, else `bank:<id>`, null for an unresolved Pad), `soundingStrips`, `stripNeverPlays`. Add to the purity list.
    - _Requirements: 1.3, 1.6, 8.10, 10.4, 14.10_
  - [x] 2.19 Write example tests for `mixTracks`
    - `tests/app/audio/mixTracks.test.ts`: strip order and count, a guest-only bank, an unavailable guest, an original slice left out, a Track no Section turns on.
    - _Requirements: 1.3, 1.6, 14.10_
  - [x] 2.20 Implement `src/app/audio/meterMath.ts`
    - `peakToDb`, `barFraction` (clamped to -60..+6), `meterStep` with the 1000 ms "over" hold and a clear. Add to the purity list.
    - _Requirements: 11.8, 11.9_
  - [x] 2.21 Write example tests for `meterMath`
    - `tests/app/audio/meterMath.test.ts`: `-inf` for silence, one decimal text, clamping of the bar, the over mark held for 1000 ms and cleared on stop or on "Clear over".
    - _Requirements: 11.8, 11.9_

- [x] 3. Checkpoint - pure modules
  - Run `npm run typecheck`, then `npx vitest --run tests/app/audio tests/app/P100-pan-law.property.test.ts tests/app/P101-room-impulse.property.test.ts tests/app/P102-level-gain-round-trip.property.test.ts tests/app/P107-mix-storage-and-migration.property.test.ts tests/app/P110-keyboard-steps.property.test.ts tests/app/engine/frozen-reference.test.ts`. Ensure all tests pass, ask the user if questions arise.

- [x] 4. Offline render
  - [x] 4.1 Refactor `renderSamples` into `renderBuffer` in `src/app/engine/bounce.ts`
    - Move the body, statement for statement, into `renderBuffer(…): Promise<AudioBuffer | null>`. Keep `renderSamples` returning `(await renderBuffer(…))?.getChannelData(0) ?? null`. Add `BounceInput.desk?: DeskInput`, `BounceDeps.createContext(length, sampleRate, channels?)`, `renderChannels`, and `route(id)` at every `connect(dest)` site (`() => dest` when the desk plan is undefined, `null` skips building the source). Default path: same nodes in the same order. Run `npx vitest --run tests/app/engine` after the edit; the frozen tests must still pass.
    - _Requirements: 5.1, 6.1, 6.5, 13.2_
  - [x] 4.2 Implement `src/app/engine/roomCache.ts` and `src/app/engine/deskOffline.ts`
    - `roomBuffers(room, sampleRate)` with a module-level `Map` keyed `room@rate` (each impulse generated once per page). `buildOfflineDesk(ctx, dest, plan)` returning `{ input(id) }`: master gain node only when `master !== 1`, one convolver (`normalize = false`) only when an audible send exists, a strip's nodes created on first use and only for what `stripNodePlan` makes non-null, dry mode returns `null` for a Silent_Strip and `dest` for every other strip. Wire `deskPlanFor` in `bounce.ts` so the desk path uses it. Imports nothing from `src/rights/`.
    - _Requirements: 3.4, 3.5, 4.7, 4.9, 4.10, 5.1, 6.5, 8.2_
  - [x] 4.3 Add `writeWavChannels`, `wavOfChannels`, `describeOutput` and the tail limit
    - Append `writeWavChannels(channels, sampleRate, info)` to `src/app/audio/wav.ts` (same header, bit depth and INFO chunk as `writeWav`; `writeWav` is not edited). In `bounce.ts` add `wavOfChannels(channels, credits, title)` using `peakGuardCommon`, a mono result still going through the untouched `wavOf`, the context length `ceil((seconds + tail) × rate)` and channels from `outputPlan`, `bounce()` testing `bounceLimit(totalSeconds + tail)` before rendering so over 600 s is refused with the existing message, and the pure `describeOutput(input)` for the dialog.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 10.9, 10.10_
  - [x] 4.4 Write property test for the output format
    - **Property 111: Output channel count and length follow the Mix**
    - **Validates: Requirements 7.10**
    - File `tests/app/P111-output-format.property.test.ts`, against the stand-in contexts. Add `tests/app/engine/bounceDesk.test.ts` with examples: the INFO chunk fields equal between mono and stereo, the 600 s refusal writes no file, a Scene Bounce follows the same rules.
  - [x] 4.5 Extend `src/app/engine/stemBounce.ts` for mixed and dry stems
    - Mixed by default (each file with its strip's Level, Pan and Room_Send), `dry` option on the default path (Level, Pan, Room_Send ignored, mono files), Strip_Mute and Strip_Solo applied in both modes with files skipped and listed with a reason, a two-channel file only for a Track with an audible Pan or send, the Room tail per file with the 600 s limit refusing the whole archive, Guest_Record Tracks through their `guest:<id>` strip, the Transitions_Track unchanged by any strip, each file peak-guarded by its own gain (`peakGuardCommon` for two channels), no Master_Level and no master chain, a failed file naming its Track and shipping no archive.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.15_
  - [x] 4.6 Wire the Provenance_File and the Bounce run
    - `audibleGuests` in `src/app/audio/guestProvenance.ts` gains an optional fifth parameter `silent?: ReadonlySet<string>`; absent means identical behaviour. `prepareGuests` in `guestBounce.ts` gains an optional trailing `silent` (still re-checks every used guest with the Worker, skips the audio fetch and decode for a silent record). In `bounceRun.ts`: `BounceProject` gains `mix?` and `deskIds?`, `createBounceRun` and `createStemBounceRun` put them in `BounceInput.desk` (the Mix read once at the start), `createStemBounceRun` takes `getDry: () => boolean`, `silentRecords` comes from `resolveMix`, and `realBounceDeps().createContext` becomes `new OfflineAudioContext(channels ?? 1, length, sampleRate)`.
    - _Requirements: 5.8, 8.3, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_
  - [x] 4.7 Write property test for the Provenance_File set
    - **Property 109: The Provenance_File lists exactly the audible guests**
    - **Validates: Requirements 10.12**
    - File `tests/app/P109-provenance-set.property.test.ts`. Add examples: Host_Record first when every host strip is silent, an Unavailable_Guest never listed, a guest listed once whatever its Level above minus infinity.
  - [x] 4.8 Write property test for the Default_Mix against the Frozen_Reference
    - **Property 103: The Default_Mix equals the Frozen_Reference byte for byte**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.10**
    - File `tests/app/P103-default-mix-equals-frozen.property.test.ts`. Compare bytes from the frozen path and from the real path with `desk` absent, with `desk` carrying the Default_Mix, and with a Mix neutral for the sounding strips; cover the full Bounce, each Scene, each Stem file (dry on and off) and each Provenance_File; on a difference report the file, the first differing byte offset and the Project. Add a case for version 1, 2 and 3 Projects loaded through the migration, and a case for a Mix set back to default by Undo or by editing values back. Keep the run time within the existing Bounce tests plus 50 percent and record it in `notes.md`.
  - [x] 4.9 Write property test for audible changes
    - **Property 104: An audible Mix change changes the Bounce**
    - **Validates: Requirements 6.11**
    - File `tests/app/P104-audible-change-differs.property.test.ts`, excluding the inaudible cases the requirement lists.
  - [x] 4.10 Write property test for stems summing to the Bounce
    - **Property 105: Stem files sum to the full mix before the master stage**
    - **Validates: Requirements 8.16**
    - File `tests/app/P105-stems-sum-to-bounce.property.test.ts`, tolerance 1 / 2^23 of full scale per sample, a mono file counted on both channels.
  - [x] 4.11 Write property test for dry stems
    - **Property 106: Dry stems do not depend on the Mix**
    - **Validates: Requirements 8.17**
    - File `tests/app/P106-dry-stems-unchanged-by-mix.property.test.ts`.
  - [x] 4.12 Write property test for the ceiling
    - **Property 108: No sample passes the -1 dBFS ceiling**
    - **Validates: Requirements 10.11**
    - File `tests/app/P108-ceiling.property.test.ts`, including every Level at +6 dB, every Pan at full left or right and a Master_Level of +6 dB, for a Bounce and every Stem_Bounce file.

- [x] 5. Checkpoint - offline render
  - Run `npm run typecheck`, then `npx vitest --run tests/app/engine tests/app/P103-default-mix-equals-frozen.property.test.ts tests/app/P104-audible-change-differs.property.test.ts tests/app/P105-stems-sum-to-bounce.property.test.ts tests/app/P106-dry-stems-unchanged-by-mix.property.test.ts tests/app/P108-ceiling.property.test.ts tests/app/P109-provenance-set.property.test.ts tests/app/P111-output-format.property.test.ts`. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Live graph
  - [x] 6.1 Implement `src/app/engine/meterClock.ts`
    - `createMeterClock(deps)` with `add`, `setRunning(playing, shown, visible)` and `dispose`: one frame callback reading each reader once into one shared `Float32Array(2048)`, no pending frame while stopped, hidden or not shown, sinks set to silence on stop, a failing reader calls `sink.unavailable()` once.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.13, 11.14_
  - [x] 6.2 Write example tests for the meter clock
    - `tests/app/engine/meterClock.test.ts` with a stand-in frame clock and a stand-in analyser: no analyser read more than once per frame, no frame callback while stopped or while the panel is not shown, the pending frame cancelled and every analyser disconnected on stop and on unmount, the "over" mark held for 1 second, an analyser failure shows "Meter unavailable" and the sound is unchanged.
    - _Requirements: 11.15, 17.6_
  - [x] 6.3 Implement `src/app/engine/deskGraph.ts`
    - `createDeskGraph(ctx, out, deps)` with `head`, `sum`, `apply`, `activate`, `watch` and `dispose`. Heads (a unity gain per Mix_Track_Id) and `deskOut` exist from the start; pan pair and merger, send gain, analyser, the room bus and each Room's convolver and return gain are created on first need and kept. `apply` sets only changed parameters, using a ramp of `DESK_RAMP_S = 0.01`. A Silent_Strip ramps its level gain to 0. A Room change crossfades over `ROOM_FADE_S = 0.05` and disconnects the old return after 60 ms; `off` removes the return the same way. A `roomImpulse` error keeps the previous Room, keeps playing and sets the `desk.notice` text of the design. No analyser exists until `activate()`.
    - _Requirements: 2.13, 3.4, 3.7, 3.8, 3.9, 4.7, 4.9, 4.10, 4.11, 5.7, 11.7, 11.12, 15.5, 15.6, 15.7_
  - [x] 6.4 Write example tests for `deskGraph`
    - `tests/app/engine/deskGraph.test.ts` with the existing stand-in contexts: a Default_Mix visit creates no convolver, analyser or panner; lazy creation order and reuse; ramp length at least 5 ms and the value reached within 30 ms; the 50 ms Room crossfade and the disconnect after it; `off` removes the return; the unsupported sample rate notice with the Room kept; a 64-strip `apply` of one changed Level sets one parameter and resolves within 5 ms (record the figure and the machine in `notes.md`).
    - _Requirements: 3.7, 3.8, 3.9, 4.11, 5.7, 15.5, 15.6, 15.7, 15.8_
  - [x] 6.5 Wire the desk into `src/app/engine/tableCore.ts`
    - In `prime()`, create the desk graph with `out` set to the node `master` connected to before, build the drum kit with `desk.sum`, and replace the connection targets in `r.vol.connect`, `soundPad`, `startPadVoice`, `buildSynthPart` and `playTransition` with `desk.head(id)` or `desk.sum`. Expose `setDesk`, `watchDesk` and `activateDesk` on the table. Edits are limited to those call sites. No `AudioContext` is created before the user acts. Add `tests/app/engine/tableCore.desk.test.ts`: a Default_Mix visit adds only unity heads and `deskOut`, and a first edit calls `activate()`.
    - _Requirements: 3.4, 3.6, 6.5, 14.9, 15.5, 15.6_
  - [x] 6.6 Write property test for live and offline parameters
    - **Property 99: Live and offline node parameters agree**
    - **Validates: Requirements 5.1, 5.11**
    - File `tests/app/P99-live-offline-params-equal.property.test.ts`, against the real `resolveMix` and `stripNodePlan` and the stand-in contexts, comparing the parameter values `deskGraph.apply` sets with those `buildOfflineDesk` sets, exactly and not within a tolerance, for every strip and the master.

- [x] 7. UI
  - [x] 7.1 Add the desk tokens to `src/app/styles/tokens.css`
    - `--fader-groove`, `--fader-groove-edge`, `--fader-cap`, `--fader-cap-mark`, `--fader-tick`, `--meter-ground`, `--meter-over`, `--desk-strip-w`, `--desk-master-w`, `--desk-strip-h`, `--fader-h`, `--fader-cap-size`, `--meter-w`, as the design table gives them, as aliases of existing tokens where possible. Add each new colour pair to the existing contrast test, and keep the colour-literal and spacing tests passing.
    - _Requirements: 12.2, 12.3, 12.6, 12.8_
  - [x] 7.2 Build the strip parts and the stylesheet
    - Under `src/app/screens/SeanceTable/`: `DeskSlider.tsx` (`role="slider"`, pointer drag, `stepValue` keys, ignores Ctrl, Alt and Meta, `aria-valuemin` -60.5 for Level), `PeakMeter.tsx` (`role="meter"`, bar through `--meter-level`, dB text, "over" mark and "Clear over", "Meter unavailable", `aria-valuenow` at most once per second, no transition), `MixStrip.tsx` (name, meter, Level slider and number field, Pan, Room_Send, Mute, Solo, "Reset strip", greyed hatched strip with no controls for a Greyed_Lane, disabled controls with `aria-disabled` and a reason in text, "silenced by solo" in `--oxblood-text` with a dashed edge), `DeskResetConfirm.tsx` (modelled on `StarterConfirm.tsx`) and `mixpanel.css` (`mx-` classes, tokens only, duration tokens only, 44 px touch controls).
    - _Requirements: 1.4, 1.5, 1.9, 2.5, 2.11, 2.14, 2.15, 11.8, 11.9, 11.10, 11.11, 11.13, 12.2, 12.4, 12.5, 12.7, 12.8, 12.13, 12.14, 13.1, 13.5, 13.7, 13.9, 13.10, 13.13, 13.14, 14.7, 14.8, 14.10, 14.11_
  - [x] 7.3 Build the desk state: `useDesk`, `useProject` and `useScenes`
    - `useProject.ts`: `mix` and `setMix` state, `mix` in `build()` and in the change comparison so a commit autosaves through the existing path. `useScenes.ts`: `UndoSlot` gains `{ kind: "mix"; mix: DeskMix; label: string }`, `keepMixUndo(prev, label)` and an `onUndo` branch (one level). `useDesk.ts`: drafts during a drag or a key run applied to the engine through `resolveMix` and `desk.apply` with no save; one `setMix`, one `keepMixUndo` and one `say()` on release, on 600 ms with no key, on blur, on Enter or on a toggle press; Escape restores with no save; Reset strip and Reset the desk as one gesture each; Undo restores the whole previous Mix, saves it and updates the live graph; the first edit or a non-default Mix on load calls `activate()`; `notice` from the engine.
    - _Requirements: 1.6, 1.7, 1.8, 1.10, 2.14, 2.15, 2.16, 9.12, 9.13, 9.14, 9.15, 13.8, 13.13_
  - [x] 7.4 Build `MixPanel.tsx` and place it in `SeanceTable.tsx`
    - `MixPanel.tsx` exports `MIX_DESK_CHUNK_MARKER = "__GRAMOPHANTOM_DESK_CHUNK__"`. A `<section aria-labelledby="mx-title">` titled "Mix" with the help line and "Reset the desk"; `.mx-strips` as a sideways-scrolling row in the Program's row order with guest strips after the Pad_Banks and the Master_Strip last and sticky; the Master level slider and number field, the Room control as a four-button radiogroup (Arrow keys without wrapping), the master Peak_Meter, "Room is off" beside the sends, the device-rate notice, the empty-song line; reserved height `--desk-strip-h` while data has not arrived; focus moves to the title when the focused strip is removed. In `SeanceTable.tsx`, render it only when the Mode is Arrange, right after the `SectionEditor` block and before the `StarterConfirm` block, and pass the Mix to the Bounce buttons.
    - _Requirements: 1.1, 1.2, 1.3, 1.11, 2.10, 3.1, 3.3, 3.10, 13.11, 13.12, 14.1, 14.2, 14.3, 14.5, 14.6, 15.1_
  - [x] 7.5 Update the Bounce dialog and add "Dry stems"
    - `BounceDialog.tsx`: the mono or stereo statement and its cause ("Stereo, because the mix uses pan and a room" and its two siblings), the added tail seconds to one decimal, "Records in this bounce:" from the same computation as the Bounce, "Stems: mixed" or "Stems: dry", the skipped Tracks with their reason, "The master level and master chain are not applied to stems", the "Every track is silent in the mix. Un-mute one, or take one off solo." message, per-file gains, a `say()` of the stems choice within 1 second. The "Dry stems" toggle keeps its state in a module-level variable (off on every page load, never in the Project_File), reports its pressed state and is at least 44 by 44 px.
    - _Requirements: 7.4, 7.6, 8.2, 8.4, 8.5, 8.11, 8.12, 8.13, 8.14, 10.8_
  - [x] 7.6 Write the component tests for the panel and the dialog
    - `tests/app/components/MixPanel.test.tsx` at 360 x 780, 768 x 1024 and 1280 x 800: strip count and names, accessible name of every control, no horizontal page scroll, 44 by 44 px minimum, the keyboard steps of Requirement 13 (including Escape, Enter, 600 ms run end, Home as its own gesture), disabled and greyed strips, Room radiogroup, Peak_Meter under reduced motion (value shown, no transition), one save and one Undo step per gesture, Undo restoring a removed Track's strip, switching the Active_Song. Add a no-network test with a stand-in `fetch` that records zero calls from the panel, the Mix functions and the desk nodes during a full edit, play and Bounce. Add `tests/app/components/BounceDialog.desk.test.tsx` for the dialog strings and the "Dry stems" toggle. Existing a11y and announcement tests that render the Seance screen must still pass with the panel present.
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 2.5, 2.11, 8.14, 9.12, 9.15, 11.10, 11.11, 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 14.1, 14.7, 14.10, 14.11, 16.4, 17.5_

- [x] 8. Checkpoint - everything built
  - Run `npm run typecheck`, then `npx vitest --run tests/app`. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Static scans, bundle marker and browser script
  - [x] 9.1 Write the import scans
    - `tests/app/desk-static-scan.test.ts`: every file under `src/app/audio/`, `src/app/engine/` and `src/app/screens/` that this spec added or edited contains no import, require or dynamic import whose path resolves into `src/rights/`; every desk Audio_Module imports nothing outside `src/app/audio/`; no entry-reachable module imports a desk file. Each scan fails with the offending file path.
    - _Requirements: 10.1, 15.1, 15.3, 16.1, 17.7_
  - [x] 9.2 Check the colour and duration literals
    - Confirm the existing colour-literal test covers `mixpanel.css` and the new components with zero violations, and add `tests/app/desk-literals.test.ts` for a duration literal (any `ms` or `s` value outside the duration tokens) in the desk stylesheet and components, failing with the offending file path.
    - _Requirements: 12.2, 12.14, 14.8, 17.7_
  - [x] 9.3 Check `package.json` is unchanged
    - `tests/app/desk-package-deps.test.ts` compares the `dependencies` and `devDependencies` of `package.json` with `tests/app/fixtures/package-deps-before.json` and fails on any added, removed or version-changed entry.
    - _Requirements: 15.4, 16.5_
  - [x] 9.4 Check the scope guard against the Git diff
    - `tests/app/desk-scope.test.ts` reads the base commit hash from `frozen-manifest.json`, runs `git diff --name-only <base>` (and the untracked files from `git ls-files --others --exclude-standard`), and fails if any path starts with `src/rights/`, `tests/rights/` or `src/worker/`. It also checks that every property test of this spec is named `P<N>-<slug>.property.test.ts` for N from 99 to 111, each number used once.
    - _Requirements: 16.2, 16.3, 16.6, 17.1_
  - [x] 9.5 Add the bundle marker check to `scripts/check-bundle.ts`
    - Add `DESK_MARKERS` (containing `__GRAMOPHANTOM_DESK_CHUNK__`) to the eager-chunk leak check next to `TABLE_MARKERS` and `GUEST_MARKERS`, so the check fails if the marker reaches the entry chunk and passes when the marker is only in the Seance_Chunk.
    - _Requirements: 15.1, 15.2, 17.7_
  - [x] 9.6 Write the desk browser scenario script
    - `scripts/check-desk-scenario.ts` (runs with `tsx`, typechecks under `tsconfig.cli.json`), modelled on `scripts/check-guest-scenario.ts` and `scripts/song-shelf-checks.ts`: origin `http://localhost:5173` only, no server started, other origins aborted, output folder from `--out`, else `GRAMOPHANTOM_CHECKS_DIR`, else `.kiro/specs/mixing-desk/checks/desk-scenario`. Scenario on `columbia-14093-d-down-home-blues`: open the Program in Arrange mode, Summon a starter, set a fader, a pan and a room, reload and find all three kept; Bounce and read the WAV; Bounce again with the Default_Mix (after "Reset the desk") and check that the first WAV differs from the default-mix WAV and that the default-mix WAV equals the Frozen_Reference's bytes (compare SHA-256 with the golden hash for the same fixture recorded in `tests/app/engine/frozen/bounce-goldens.json`, or record the default-mix hash in the results if the browser fixture differs from the unit fixtures, naming the reason). Take viewport (not full-page) screenshots of the desk at 360 x 780, 768 x 1024 and 1280 x 800. Writes `desk-results.json` and the screenshots, and nothing else. Exit 0 on pass, 1 on a failed check, 2 when the Dev_Server is not reachable.
    - _Requirements: 6.1, 6.7, 7.1, 7.2, 9.14, 14.1, 14.5_

- [x] 10. Verification (foreground, one command at a time)
  - [x] 10.1 Typecheck
    - Run `npm run typecheck`. It must pass with no error. Record the result in `notes.md`.
    - _Requirements: 17.12_
  - [x] 10.2 Full test suite
    - Run `npm test`. Every test of this spec must run and pass, none skipped, none marked as expected to fail. Record the counts and the P103 run time in `notes.md`.
    - _Requirements: 6.10, 17.2, 17.9, 17.12_
  - [x] 10.3 Production build
    - Run `npm run build`. Record the result.
    - _Requirements: 15.1_
  - [x] 10.4 Bundle check
    - Run `npm run check:bundle`. It must pass with the entry chunk no larger in bytes than the "before" size of task 1.2 and the desk marker absent from the entry chunk. Record both sizes.
    - _Requirements: 15.1, 15.2_
  - [x] 10.5 Licence check
    - Run `npm run check:licenses`. It must pass with the same result as before the spec.
    - _Requirements: 15.4_
  - [x] 10.6 Browser check of earlier features
    - With the Dev_Server running, run `$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/check-browser"; npx tsx scripts/check-browser.ts` as one line. Record the result.
    - _Requirements: 14.1, 14.9_
  - [x] 10.7 Look v2 screenshots
    - Run `$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/look-v2-shots"; npx tsx scripts/look-v2-shots.ts` as one line. Record the result.
    - _Requirements: 12.1, 14.1_
  - [x] 10.8 First-visit check
    - Run `$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/first-visit"; npx tsx scripts/check-browser.ts --only first-visit` as one line. Record the result.
    - _Requirements: 14.9_
  - [x] 10.9 Guest-scenario check
    - Run `$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/mixing-desk/checks/guest-scenario"; npx tsx scripts/check-guest-scenario.ts` as one line. Record the result.
    - _Requirements: 10.4, 10.5, 10.8_
  - [x] 10.10 Song-shelf scenario
    - Run `npx tsx scripts/song-shelf-checks.ts --out .kiro/specs/mixing-desk/checks/song-shelf`. Record the result.
    - _Requirements: 1.8, 9.14_
  - [x] 10.11 First-load check, label "after"
    - The build of task 10.3 must be current (re-run `npm run build` first if any source file changed since). Run `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/mixing-desk/checks/first-load`. Record, for "before" and "after", the entry chunk size in bytes, the Seance_Chunk size in bytes and its growth (and gzipped growth), the cumulative layout shift (no higher than before plus 0.001), and the reference machine. If the Seance_Chunk growth passes 40 KiB gzipped, report it in `notes.md` and stop for the owner.
    - _Requirements: 14.4, 15.2, 15.9, 15.10_
  - [x] 10.12 Desk browser scenario and screenshots
    - Run `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/mixing-desk/checks/desk-scenario`. It must show fader, pan and room kept after reload, the bounce WAV differing from the default-mix bounce, the default-mix bounce equal to the frozen reference, no horizontal page scroll, and the screenshots of the desk at 360, 768 and 1280 wide. Record the result and name the three screenshot files in `notes.md`.
    - _Requirements: 6.1, 7.1, 7.2, 9.14, 14.1, 14.5, 14.11_

- [x] 11. Notes and ticks
  - [x] 11.1 Write `.kiro/specs/mixing-desk/notes.md`
    - Complete it with: the result of every task of step 10 (pass or fail, counts, sizes), the "before" and "after" figures of Requirement 15 criterion 9 and the reference machine, the measured generation time of the longest Room and the 64-strip `apply` time, the P103 run time against the existing Bounce tests, the final "Existing tests that change" table, every deviation from the design or the requirements, every defect found in existing code with its file and fix (Requirement 16 criterion 7), and anything left open for the owner. State plainly that no test sub-task was left optional.
    - _Requirements: 15.9, 15.10, 16.7, 16.8_
  - [x] 11.2 Tick the tasks
    - Tick every task in this file that is done and verified. Leave any task that failed or was blocked unticked, and name it in `notes.md`.
    - _Requirements: 17.12_

- [x] 12. Follow-ups after review (commit a27b4e0)
  - [x] 12.1 Make the meter readout read as a peak
    - Under each fader the idle Peak_Meter shows "-inf" beside the "0.0 dB" level field, so it reads as the Level. Make the meter value clearly a peak: a small "peak" caption in `--font-label` beside or above the value, and "—" (no reading) while stopped or before the first frame, with the live dB text while playing. Keep the screen-reader text accurate: the meter keeps `role="meter"`, its name "<Track> peak", and an `aria-valuetext` that says "no reading" while stopped and the spoken dB while playing. Tokens only, no layout shift (reserve the caption's space). Update the PeakMeter, MixPanel and meter tests whose expected text changes, recording each in the notes.md "Existing tests that change" table first.
    - _Requirements: 11.3, 11.8, 11.10, 12.7, 14.3_
  - [x] 12.2 Measure the strip height and set `--desk-strip-h`
    - Measure a strip's real content height (`scrollHeight` of `.mx-strip`, and the Master_Strip) in the browser at 1280 x 800, 768 x 1024 and 360 x 780 on the desk scenario song, including a strip with "silenced by solo", a disabled strip with its reason and an over mark shown. Set `--desk-strip-h` in `src/app/styles/tokens.css` to the smallest multiple of 8 px that fits the tallest strip at every width with no clipping. Add a check to `scripts/check-desk-scenario.ts` that no strip clips (`scrollHeight <= clientHeight`) and that the blank space below the tallest strip's content is under 8 px. Keep the reserved height so loading shifts nothing. Record the measured heights and the new value in notes.md.
    - _Requirements: 12.8, 14.1, 14.3_
  - [x] 12.3 Give "the largest valid Project" a maximal Mix
    - In `tests/app/audio/projectMigrate.test.ts`, the "largest valid Project" case now carries the Default_Mix, so it no longer proves the biggest file stays under 1 MiB. Give it a maximal Mix: 64 strips (`MAX_MIX_STRIPS`) for Tracks the Project has, every value off its default and as long as possible when serialized (for example Level -59.5, Pan -100, send 100, mute and solo on), Master_Level and a Room set. Keep the under-1 MiB assertion and check the Project still validates. Record the edit in the notes.md table first.
    - _Requirements: 9.3, 9.6_
  - [x] 12.4 Record P103's generator coverage
    - In `tests/app/P103-default-mix-equals-frozen.property.test.ts`, count across the main 100-run property how often the generator produces: synth parts, pad steps, Pad_Banks, guests (0, 1 and 2), each transition kind, and 2-section Songs. Use a counter like P109's, printed once, and assert a lower bound of at least 5 percent of runs for each feature after `fc.assert`. If a feature is under 5 percent, bias the generator (never weaken the property). Record the counts in notes.md.
    - _Requirements: 6.10, 17.2_
  - [x] 12.5 Run the checks and the desk scenario
    - One at a time, in the foreground: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, then `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/mixing-desk/checks/desk-scenario` with the screenshots at 360, 768 and 1280 wide. Record every result in the notes.md "Follow-ups" section.
    - _Requirements: 14.1, 15.2, 17.12_
## Notes

- Test sub-tasks are not marked optional here. The owner wants every test written and run, which overrides the usual `*` convention.
- Each task references specific requirements for traceability.
- Checkpoints ensure incremental validation.
- Property tests validate universal correctness properties; unit and example tests validate exact strings and edge cases.
- Tasks 1.1 and 1.2 must finish before any file under `src/` changes.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["2.6"] },
    { "id": 8, "tasks": ["2.7"] },
    { "id": 9, "tasks": ["2.8"] },
    { "id": 10, "tasks": ["2.9"] },
    { "id": 11, "tasks": ["2.10"] },
    { "id": 12, "tasks": ["2.11"] },
    { "id": 13, "tasks": ["2.12"] },
    { "id": 14, "tasks": ["2.13"] },
    { "id": 15, "tasks": ["2.14"] },
    { "id": 16, "tasks": ["2.15"] },
    { "id": 17, "tasks": ["2.16"] },
    { "id": 18, "tasks": ["2.17"] },
    { "id": 19, "tasks": ["2.18"] },
    { "id": 20, "tasks": ["2.19"] },
    { "id": 21, "tasks": ["2.20"] },
    { "id": 22, "tasks": ["2.21"] },
    { "id": 23, "tasks": ["4.1"] },
    { "id": 24, "tasks": ["4.2"] },
    { "id": 25, "tasks": ["4.3"] },
    { "id": 26, "tasks": ["4.4"] },
    { "id": 27, "tasks": ["4.5"] },
    { "id": 28, "tasks": ["4.6"] },
    { "id": 29, "tasks": ["4.7"] },
    { "id": 30, "tasks": ["4.8"] },
    { "id": 31, "tasks": ["4.9"] },
    { "id": 32, "tasks": ["4.10"] },
    { "id": 33, "tasks": ["4.11"] },
    { "id": 34, "tasks": ["4.12"] },
    { "id": 35, "tasks": ["6.1"] },
    { "id": 36, "tasks": ["6.2"] },
    { "id": 37, "tasks": ["6.3"] },
    { "id": 38, "tasks": ["6.4"] },
    { "id": 39, "tasks": ["6.5"] },
    { "id": 40, "tasks": ["6.6"] },
    { "id": 41, "tasks": ["7.1"] },
    { "id": 42, "tasks": ["7.2"] },
    { "id": 43, "tasks": ["7.3"] },
    { "id": 44, "tasks": ["7.4"] },
    { "id": 45, "tasks": ["7.5"] },
    { "id": 46, "tasks": ["7.6"] },
    { "id": 47, "tasks": ["9.1"] },
    { "id": 48, "tasks": ["9.2"] },
    { "id": 49, "tasks": ["9.3"] },
    { "id": 50, "tasks": ["9.4"] },
    { "id": 51, "tasks": ["9.5"] },
    { "id": 52, "tasks": ["9.6"] },
    { "id": 53, "tasks": ["10.1"] },
    { "id": 54, "tasks": ["10.2"] },
    { "id": 55, "tasks": ["10.3"] },
    { "id": 56, "tasks": ["10.4"] },
    { "id": 57, "tasks": ["10.5"] },
    { "id": 58, "tasks": ["10.6"] },
    { "id": 59, "tasks": ["10.7"] },
    { "id": 60, "tasks": ["10.8"] },
    { "id": 61, "tasks": ["10.9"] },
    { "id": 62, "tasks": ["10.10"] },
    { "id": 63, "tasks": ["10.11"] },
    { "id": 64, "tasks": ["10.12"] },
    { "id": 65, "tasks": ["11.1"] },
    { "id": 66, "tasks": ["11.2"] },
    { "id": 67, "tasks": ["12.1"] },
    { "id": 68, "tasks": ["12.2"] },
    { "id": 69, "tasks": ["12.3"] },
    { "id": 70, "tasks": ["12.4"] },
    { "id": 71, "tasks": ["12.5"] }
  ]
}
```
