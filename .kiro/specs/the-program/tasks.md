# Implementation Plan: The Program

## Overview

Eight steps, in the order of the requirements: pad banks, chop, modes and the Program grid, chords and forms, transitions, polish, multitrack bounce, checks. Each top-level task ends with the app building, loading old projects and passing its tests. Pure modules go under `src/app/audio/`, anything that touches Web Audio goes under `src/app/engine/`, and screens go under `src/app/screens/SeanceTable/`. The language is TypeScript in strict mode (no `any`). Property tests are `tests/app/P<N>-<slug>.property.test.ts`, at least 100 cases each, with shared generators in `tests/app/generators.ts`.

## Standing rules for every task

- Run commands in PowerShell 7 only. Run tests once with `npx vitest --run <path>` (never watch mode), and typecheck with `npm run typecheck`.
- No edits under `src/rights/` or `tests/rights/`. No `cf deploy`, nothing `--remote`, no git commit. No `cloudflare.config.ts` or Wrangler changes.
- No new runtime dependency. If one looks unavoidable, stop, record it in `.kiro/specs/the-program/notes.md`, and continue only if the licence is MIT, ISC, BSD, Apache or OFL and `npm run check:licenses` and `npm run check:bundle` pass.
- Do not edit `chop.ts`, `exportSheet.ts`, `fileName.ts`, `tempo.ts`, `exportFileName`, `runExport`, `exportRun`, `exportOffer`, or the P10, P12, P13, P20, P21, P22 and P29 test files.
- Edit an existing test only if it is on the list in the "Existing tests that change" section below, and write the edit into `notes.md` before making it. Any other existing test that fails is a bug in the new code.
- Colours come from `src/app/styles/tokens.css` only. A new token goes into that file first. No slurs, artist photos, label logos or performer names in bank names.
- No sub-agent of the kirocrew family is used for any task.
- If a task would break one of these rules, leave it open and record the task and the rule in `notes.md` (R29.10).

## Tasks

- [ ] 1. Task zero: golden fixtures and notes
  - [ ] 1.1 Confirm the baseline and capture the version 1 fixtures
    - Run `npm run typecheck` and `npx vitest --run` and record the result in `.kiro/specs/the-program/notes.md`. The P48 timeout fix is already done and is not part of this spec; note that and do not touch it.
    - Before any source edit, add a one-off `scripts/capture-v1-fixtures.ts` (runs with `tsx`, typechecks under `tsconfig.cli.json`) that builds the song-builder starter for a fixed fixture record using the current `buildStarter`, `serializeProject` and `scheduleSong`, and writes `tests/app/fixtures/v1-starter-project.json`, `v1-starter-file.json` and `v1-starter-schedule.json`. Use fixed inputs only: no clock, no random.
    - Run it once with `npx tsx scripts/capture-v1-fixtures.ts`. No `package.json` change.
    - _Requirements: 6.12, 29.5_
  - [ ] 1.2 Create `notes.md` with the changing-tests list
    - Create `.kiro/specs/the-program/notes.md` holding: the baseline result, the table from "Existing tests that change" below, and a section for blocked tasks and results of later checks.
    - _Requirements: 5.11, 29.10_

- [ ] 2. Step 1: pad banks, schema v2 and migration
  - [ ] 2.1 Implement `src/app/audio/padBank.ts`
    - Types `PadMode`, `PadSettings`, `PadSlice`, `FilledPad`, `Pad` (null is empty), `PadBank`, `MAX_BANKS` 26, `DEFAULT_PAD_SETTINGS` (pitch 0, 0 dB, attack 3 ms, release 10 ms, 18000 Hz, warble 0, one-shot, reverse off, no choke), ranges, `validatePadSlice` and `validatePadSettings`.
    - Functions `emptyBank`, `bankLetter`, `nextBankId` (with reserved ids), `addBank`, `renameBank`, `duplicateBank`, `deleteBank` (with `BankUndo`), `restoreBank`, `reorderBanks`, `setPadSlice`, `clearPad`, `fillFrom`. Names are trimmed, 1 to 24 characters.
    - _Requirements: 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15, 3.1, 3.2, 3.3, 3.4, 4.5, 10.3, 10.4_
  - [ ]* 2.2 Write property test for bank operations
    - **Property 51: Bank operations keep their invariants**
    - **Validates: Requirements 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15**
    - File `tests/app/P51-bank-operations.property.test.ts`. Add generators `padBank()` and a bank-operation sequence to `tests/app/generators.ts`.
  - [ ] 2.3 Implement `src/app/audio/padVoice.ts` and `src/app/audio/padKeys.ts`
    - `padVoicePlan(slice, settings)` returns pitch ratio `2^(pitch/12)`, linear gain, attack at least 3 ms, release at least 10 ms, cutoff, warble (null at 0 percent, reusing `warbleDepthCents`, `WOW_HZ`, `FLUTTER_HZ` from `synthParams/sampler.ts`), loop crossfade at most 10 ms, reverse, offset and duration, and choke.
    - Voice book `hit` and `release`: cap 16 voices (oldest released), choke groups release across banks within 10 ms.
    - `padKeyAction16`: digits by `code`, letters by `key`, `Shift` plus `Digit1` to `Digit8` selects a bank, ignores repeat, typing, Ctrl, Alt, Meta, and digits while `inStepRow`. Do not edit `chop.ts`.
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.12, 3.3, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.15_
  - [ ]* 2.4 Write property test for the pad voice plan and choke groups
    - **Property 63: The pad voice plan and choke groups**
    - **Validates: Requirements 2.12, 3.3, 3.5, 3.10, 3.15, 3.16**
    - File `tests/app/P63-pad-voice-plan.property.test.ts`. Also add `tests/app/audio/padVoice.test.ts` and `padKeys.test.ts` unit tests for the key map and edge cases.
  - [ ] 2.5 Add schema v2, `PadRef` and the migration (pure)
    - `padStepRow.ts`: `PadRef`, cells become `PadRef | null`, `resolvePadRef`, `maskPadRow`; `setStep` takes a `PadRef`. `sceneModel.ts` follows.
    - `projectSchema.ts`: `PROJECT_SCHEMA_VERSION` 2, `banks`, `SynthPart.followChords?`, validator accepts versions 1 and 2 and refuses others, refuses unknown bank ids, pad index outside 0 to 15, settings out of range and bad slices. Keep `validateProjectV1` and `validateSceneV1`. Add `dropDanglingRefs`. `serializeProject` writes optional fields only where present.
    - `projectMigrate.ts`: `migrateV1` and `migrateProject` as in the design (one bank per distinct phrase in order of first appearance, `sliceSelection` slices into pads 9 to 16, cell n becomes pad `7 + n`, `followChords` true for `upright-bass`, no clock, no random). Version 2 returns unchanged.
    - _Requirements: 5.1, 5.5, 5.7, 5.8, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 17.1_
  - [ ] 2.6 Update generators and the pure-module tests listed for this change
    - Update `tests/app/generators.ts` (`padSteps` as `PadRef`, `projectFile()` v2 with `banks`, new `projectFileV1()`, `padRef()`), `audio/projectSchema.test.ts`, `lib/projectFile.test.ts`, `audio/padStepRow.test.ts`, P37, P43 and P48 (generator and type changes only; assertions unchanged). Each edit is already listed in `notes.md` from task 1.2.
    - Run `npx vitest --run tests/app/audio tests/app/lib` and `npm run typecheck`; fix only the files on the list. Files in the engine and screens that still fail to compile are handled in 2.10 to 2.14.
    - _Requirements: 5.11, 29.5_
  - [ ]* 2.7 Write property test for migration
    - **Property 50: Migration is lossless and idempotent**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 29.11**
    - File `tests/app/P50-migration-lossless.property.test.ts`.
  - [ ]* 2.8 Write property test for the Project round-trip
    - **Property 52: Project round-trip and a validator that never throws**
    - **Validates: Requirements 5.7, 5.8, 14.2, 14.3, 16.11, 19.7**
    - File `tests/app/P52-project-round-trip-v2.property.test.ts`.
  - [ ]* 2.9 Write fixture and size tests for migration
    - `tests/app/audio/projectMigrate.test.ts`: the three v1 fixtures from task 1.1 load, migrate and give the same offline schedule events (compare events, not samples). Add the 1 MB size test for the largest valid Project to `projectSchema.test.ts`.
    - _Requirements: 5.9, 6.12_
  - [ ] 2.10 Starter banks and the `PadRef` schedule
    - `starterBanks.ts` `buildStarterBanks` (voice phrases, band hits, "<Instrument> licks" by highest RMS with alphabetical tie, equal-16 fallback, clamped slices, Greyed lanes excluded, band pads one-shot, longest voice pad hold, no performer names).
    - `starter.ts`: optional bank inputs, returns `banks`, Scene A cells become `PadRef` into bank A. Inputs without the new fields still give the old shape.
    - `bounceSchedule.ts`: pad events carry `bankId` and `padIndex` 0 to 15. Update `audio/starter.test.ts`, P45 and `audio/bounceSchedule.test.ts` as listed.
    - _Requirements: 5.10, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_
  - [ ]* 2.11 Write property test for starter banks
    - **Property 55: Starter banks are valid and deterministic**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.5, 7.7**
    - File `tests/app/P55-starter-banks.property.test.ts`.
  - [ ] 2.12 Engine: pad buffers, pad voices and table additions
    - New `engine/padBuffers.ts` (cache keyed `lane|start|end|rate`, locked lanes through `renderSlices`), `engine/padVoices.ts` (`startPadVoice` on `BaseAudioContext`).
    - `tableCore.ts`: `setBanks`, `playPadRef`, `padDown`, `padUp`, `previewPad`; hold, loop, reverse and choke; release all voices within 100 ms on stop; no audio context before a gesture. Phrase pads (`setPhrase`, `playPad(index)`) stay as they are.
    - `padStepPlayer.ts` swaps `padIndexOf` for `padRefOf` and `firePad(ref, time)`; `recorder.ts` writes the Current_Bank `PadRef`. Update `engine/padStepPlayer.test.ts` and `engine/recorder.test.ts` as listed.
    - _Requirements: 2.2, 2.9, 2.12, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.14, 5.3, 5.4, 27.1, 27.3, 27.4, 27.5, 27.9_
  - [ ] 2.13 Store and load wiring for version 2
    - `lib/projectFile.ts`, the Store's `loadProject`, the import path and `parseProjectText` go through `migrateProject`. `saveProject` runs `dropDanglingRefs` and writes version 2. A stored Project that fails is set aside under `gramophantom.setaside.<record id>` with the existing notice. Update the fixtures typed `ProjectFile` in `announcements`, `ProjectFileBar`, `a11y/song-builder` and `section-options` tests (version 2, `banks: []`).
    - _Requirements: 5.5, 5.6, 5.7, 6.1, 6.11, 29.11_
  - [ ] 2.14 Pad bank panel, bank tabs and Pad_Step_Row
    - `useBanks.ts` (Current_Bank, single-level bank Undo, announcements), `PadBankPanel.tsx` with `BankTabs` (tablist, arrow keys, Duplicate, Delete, Undo, rename, "+ New bank", 26 limit messages), 16 bakelite pads, key map text, empty pads, "original" mark, pad settings as number fields with labels (Knobs come in task 12), Pad_Key listener only while mounted. Replace `Pads.tsx`.
    - `PadStepRow.tsx` shows the bank letter and key letter, offers the Current_Bank pads and a bank choice. Wire the starter's banks and `SeanceTable.tsx`. Add stylesheet rules using tokens only. Update `screens/pads.test.ts`, `screens/seance.test.tsx`, `components/PadStepRow.test.tsx`, `components/desk-tabs.test.tsx` and `components/starter-wiring.test.tsx` as listed.
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.14, 1.16, 2.1, 2.2, 2.3, 2.4, 2.8, 2.10, 2.11, 3.11, 3.12, 3.13, 5.2, 5.3, 28.1, 28.5_
  - [ ] 2.15 Fill, clear and preview pads
    - Drag from a Lane selection onto a pad, "Fill from selection" per pad (disabled with description when no selection of 80 ms), "Clear pad", "Preview", drop-target outlines in `--glow-voice`, Greyed_Lane refusal, replacement announcements.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [ ]* 2.16 Write unit and component tests for step 1
    - `tests/app/engine/padVoices.test.ts`, `tests/app/engine/tablePads.test.ts` (no context before a gesture, empty pad announce), `tests/app/components/PadBankPanel.test.tsx` with the scanner from `tests/app/a11y/scan.ts`.
    - _Requirements: 1.4, 2.1, 2.2, 2.3, 2.4, 27.9, 30.3_

- [ ] 3. Checkpoint - step 1 complete
  - Run `npm run typecheck` and `npx vitest --run`. Confirm an old v1 project loads and plays as before. Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Step 2: chop
  - [ ] 4.1 Implement `src/app/audio/onsets.ts`
    - `findOnsets(samples, sampleRate, stretch, max)`: 5 ms hop RMS in dB, positive difference, median plus MAD threshold, 30 ms minimum gap, keep the 16 strongest, merge slices under 30 ms, return `[]` for silence, empty, constant or stretch under 80 ms, never throw.
    - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - [ ] 4.2 Implement `src/app/audio/slicing.ts`
    - `equalSlices`, `beatSlices` (every 1st, 2nd, 4th or 8th beat, first giving at most 16), `addMarker`, `removeMarker`, `moveMarker` (refuses under 30 ms), `snapToZeroCrossings` (5 ms window, idempotent).
    - _Requirements: 8.4, 8.6, 8.7, 8.9, 8.10, 8.11, 9.5, 9.6_
  - [ ]* 4.3 Write property test for transient slices
    - **Property 53: Transient slices are ordered, bounded and deterministic**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**
    - File `tests/app/P53-onset-slices.property.test.ts`. Add `audioBuffer()` generator (tones, noise bursts, silence, clicks).
  - [ ]* 4.4 Write unit test for onsets on synthetic clicks
    - `tests/app/audio/onsets.test.ts`: clicks at known times found within 10 ms, no real record audio.
    - _Requirements: 9.8_
  - [ ]* 4.5 Write property test for slice invariants
    - **Property 54: Equal, beat, by-hand and zero-crossing slices keep their invariants**
    - **Validates: Requirements 9.5, 9.6, 9.7, 8.4, 8.6, 8.10, 8.11**
    - File `tests/app/P54-slice-invariants.property.test.ts`.
  - [ ] 4.6 Chop panel
    - `useChop.ts` and `ChopPanel.tsx` beside the pad bank panel: stretch from Phrase_Selection, lane select and number fields, waveform, numbered Slice_Markers as sliders named "Slice marker n at t seconds" (arrows 10 ms, Shift 1 ms, Home and End), Add and Remove marker, Insert and Delete, "Preview slice n", "Snap to zero crossings" toggle (on, `aria-pressed`), method choice, "Fill bank X from n", "Add as new bank" ("<Lane> chops", 26 limit). Reads `getBuffers()` only, decodes nothing. Writes go through `fillFrom` as one bank Undo and announce "Filled bank B from pad 1 with 8 slices". Usable while playing.
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_
  - [ ] 4.7 Starter slices by transients
    - The App computes starter slice lists from decoded buffers with `findOnsets` over the Phrase_Selection or the first 10 seconds, keeping 16 equal slices while a buffer is undecoded, and passes them to `buildStarter`. The starter stays a pure function of its inputs.
    - _Requirements: 7.1, 7.4_
  - [ ]* 4.8 Write component tests for the Chop panel
    - `tests/app/components/ChopPanel.test.tsx` with the scanner: disabled states, messages, marker keys, fill and new bank announcements.
    - _Requirements: 8.3, 8.7, 8.8, 8.10, 10.3, 10.5, 30.3_

- [ ] 5. Checkpoint - step 2 complete
  - Run `npm run typecheck` and `npx vitest --run`. Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Step 3: modes and the Program
  - [ ] 6.1 Implement `src/app/audio/trackPlan.ts` and Track_Mutes
    - `TrackId`, `tracksOf`, `cellState` (off beats empty beats on), `setTrackMute` (drums to `drumsOff`, `part:i` to `mutedParts`, `lane:*`, `original`, `bank:*` to `overrides.trackMutes`), `trackPlan` built on `sectionBarPlan`, `mixWithTrackMutes`.
    - `projectSchema.ts`: `trackMutes` validation (three forms, unique, sorted, at most 128, missing bank ignored, `drums` and `part:*` refused), no `overrides` when empty.
    - New pure `lib/trackGlow.ts` and `lib/programLabels.ts`; add both to the explicit list in `tests/app/audio/purity.test.ts`.
    - _Requirements: 12.2, 12.3, 13.7, 13.8, 14.1, 14.2, 14.3, 14.4, 27.8_
  - [ ] 6.2 Song player and bounce read the Track plan
    - `bounceSchedule.ts` takes optional `ScheduleContext` and returns lane events (kind `lane`), pad events minus muted banks, and the plan's drums and parts. `bounce.ts` reads lane events for Songs and keeps `audibleKinds` for single-Scene bounces. `songPlayer.ts` and `tableCore.ts` apply a Section's Track_Mutes at its first Bar through the same boundary call as the Scene. A Song with no Track_Mutes gives the song-builder plan. P47, P49 and the existing parity test stay green.
    - _Requirements: 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 27.4_
  - [ ]* 6.3 Write property test for Track mutes and the plan
    - **Property 56: Track mutes round-trip and the bounce schedule agrees with the Track plan**
    - **Validates: Requirements 13.9, 14.1, 14.4, 14.5, 14.6, 14.7, 14.8, 14.10, 16.6, 16.7**
    - File `tests/app/P56-track-mutes-plan.property.test.ts`. Also add `tests/app/audio/trackPlan.test.ts` for the cell state truth table and track order.
  - [ ] 6.4 Mode state and Mode_Bar
    - `useMode.ts` (page state, default Play, not stored), `ModeBar.tsx` (tablist "Mode", roving tabindex, arrows, 44 px tabs, focus to the pressed tab, announcement). `SeanceTable.tsx` shows panels per Mode as the design table says; the phone layout keeps the four desk tabs.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 28.11_
  - [ ] 6.5 Program grid and Section_Editor
    - `useProgram.ts`, `Program.tsx`, `SectionEditor.tsx`. Sticky label column, sideways scroll inside the card, Cells as buttons with `aria-pressed`, names "<Track>, section <n>, <Scene label>", marks (wave, flat line, dashed), roving tabindex with arrows, Home, End, Page Up, Page Down, Shift-arrow moves only, Greyed rows, "empty scene" header, drag to move a Section, playhead from `beatPosition()` (no second clock), playing Section `aria-current`, auto-scroll unless the user scrolled in the last 2 seconds, "Summon a starter", "Add section", empty state. Section_Editor keeps every Dance_Card control reachable. Add tokens first: `--program-label-w`, `--program-col-min`, `--cell-wash-opacity`, `--cell-off-opacity`, `--program-playhead`, with contrast pairs in the existing contrast test. Cell wash uses an opacity layer, not a colour function. The Dance_Card stays the Play-mode view.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.9, 13.10, 13.11, 13.12, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 28.1, 28.2, 28.7, 28.10_
  - [ ]* 6.6 Write component tests for the Mode_Bar and the Program
    - `tests/app/components/ModeBar.test.tsx` and `Program.test.tsx` with the scanner: roles, names, states, keys, announcements, empty state.
    - _Requirements: 11.1, 13.3, 13.4, 13.5, 13.6, 30.3_

- [ ] 7. Checkpoint - step 3 complete
  - Run `npm run typecheck` and `npx vitest --run`. Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Step 4: chords and forms
  - [ ] 8.1 Implement `chords.ts`, `forms.ts` and the Section `chords` field
    - `chords.ts`: tables for major and natural minor, `V7`, `chordLabel`, `chordOffset`, `chordNotes`, `chordsOf`, `resizeChords`, `shiftNote` (scale steps in scale mode, semitones in chromatic, octave range rule), `heldUntilBarLine`. C major when no key.
    - `forms.ts`: `twelve-bar-blues`, `aaba-32`, `verse-chorus` as data and `buildForm` (contrast Section uses the next non-empty Scene).
    - `projectSchema.ts` validates `chords` (length equals bars, 8 values). `songTimeline.ts` resize fills with the last Chord, move and duplicate keep chords.
    - _Requirements: 16.1, 16.6, 16.7, 16.8, 16.9, 16.11, 17.6, 18.2, 18.3, 18.4, 18.5, 18.10, 18.11_
  - [ ]* 8.2 Write property test for chord shifts
    - **Property 57: Chord shifts keep notes on the scale**
    - **Validates: Requirements 17.2, 17.3, 17.4, 17.6, 17.9**
    - File `tests/app/P57-chord-shift.property.test.ts`. Also `tests/app/audio/chords.test.ts` for the name tables.
  - [ ]* 8.3 Write property test for forms
    - **Property 58: Forms are in key and have the right length**
    - **Validates: Requirements 18.2, 18.3, 18.4, 18.5, 18.10, 18.11**
    - File `tests/app/P58-forms.property.test.ts`.
  - [ ] 8.4 Synth parts follow the chords
    - `rollNotes.ts` `notesAtStep` gets optional `chordFor(counter)`; absent means no shift. `synthPlayer.ts` and `songPlayer.ts` call a new Table_API `setChords(chords | null, at)` at a Section's first Bar. Held notes end at the Bar line with a release of at least 10 ms. `bounceSchedule.ts` applies the same `shiftNote` to synth events. A part with no Chords plays exactly as before.
    - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.8, 17.10, 14.9_
  - [ ] 8.5 Chord row, Form bar and follow toggle
    - `ChordRow.tsx` above the grid (name and degree per Bar, select of 8 Chords, keys `1` to `7` and `Shift+7` for `V7`, names "Chord, section n, bar b: chord", 44 px, "No key known for this record, chords are in C"), `FormBar.tsx` (three buttons, last applied pressed, named dialog "Replace your dance card with this form?" with Replace, Add after, Cancel, no dialog on an empty Song, limits, single-level Undo, no playback), "Follow chords" toggle with `aria-pressed` in the Synth panel. The Melodic_Roll shows notes as written.
    - _Requirements: 16.2, 16.3, 16.4, 16.5, 16.9, 16.10, 17.1, 17.7, 18.1, 18.6, 18.7, 18.8, 18.9, 28.11_
  - [ ]* 8.6 Write unit and component tests for chords and forms
    - Pre-spec part plays unchanged without Chords (`tests/app/audio/followChords.test.ts`), and component tests for `ChordRow`, `FormBar` and its dialog with the scanner.
    - _Requirements: 16.4, 17.10, 18.6, 18.7, 30.3_

- [ ] 9. Checkpoint - step 4 complete
  - Run `npm run typecheck` and `npx vitest --run`. Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Step 5: transitions
  - [ ] 10.1 Implement `transitions.ts` and Section `transition`
    - `scheduleTransitions` (riser over the last Bar, 12 dB below the loudest Track peak, ending ramp at least 10 ms; drop for the first Bar of the next Section keeping the voice Lane; tape stop over the last beat), `tapeStopDelayCurve` (64 points, `T * (u + (1-u)^3/3 - 1/3)`), `noiseSamples(seed, length)` with mulberry32.
    - `projectSchema.ts` validates `transition` and refuses `fill` with `transition`. `setTransition` is the single setter. `trackPlan.ts` expresses the Drop as lane silences plus plan mutes. A Song with no transitions returns `[]`.
    - _Requirements: 19.1, 19.4, 19.5, 19.7, 19.8, 19.9, 20.1, 20.2, 20.3, 20.4, 20.8_
  - [ ]* 10.2 Write property test for transitions
    - **Property 59: Transitions stay one per boundary and inside their Sections**
    - **Validates: Requirements 19.1, 19.7, 19.9, 20.8**
    - File `tests/app/P59-transitions.property.test.ts`; compares against `v1-starter-schedule.json` for a Song with no transitions.
  - [ ] 10.3 Engine: track bus, transition nodes and schedule events
    - `engine/trackBus.ts` (unity gain, with a delay path only when the Song has a tape stop), `engine/transitionNodes.ts` (`playRiser`), `tableCore.ts` and `songPlayer.ts` boundary calls (riser at the last Bar, tape stop at `+3` beats, Drop at the first Bar), `bounceSchedule.ts` emits `transition` and `tape-stop` events, `bounce.ts` builds the same nodes. No timer is added. Master limiter stays in the chain.
    - _Requirements: 19.6, 20.1, 20.2, 20.3, 20.5, 20.7, 27.1, 27.3, 27.4_
  - [ ] 10.4 Transitions row and Fill sync
    - `TransitionsRow.tsx` aligned under the columns: select named "Transition after section n, <Scene label>" with None, Fill, Riser, Drop, Tape stop, dashed brass chip for a set one, `drop` disabled with "Needs a voice spirit and a section after it". Setting Fill and the "Fill on last bar" toggle stay in step with the same Seed rule. Announce "Section n, <Scene label>: <transition> after".
    - _Requirements: 19.2, 19.3, 19.4, 19.5, 19.10, 28.11_
  - [ ]* 10.5 Write parity, no-click and component tests
    - Extend `tests/app/engine/bounce-parity.test.ts` with the fixed Song (reverse pad, choke pair, chord change with held notes, one transition of each kind), keeping existing thresholds (-60 dBFS RMS; -50 dBFS with live drums). Add the no-click assertion (no neighbouring-sample jump above 0.5) and a `DelayNode` model in the test stand-in. Add `tests/app/engine/trackBus.test.ts`, `transitionNodes.test.ts` and `tests/app/components/TransitionsRow.test.tsx`.
    - _Requirements: 19.2, 19.4, 20.5, 20.6, 27.6, 30.4_

- [ ] 11. Checkpoint - step 5 complete
  - Run `npm run typecheck` and `npx vitest --run`. Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Step 6: polish
  - [ ] 12.1 Roll window and Melodic_Roll
    - `rollWindow.ts` `openWindow` (busiest octave, lower on tie, C2 for `upright-bass` and C4 otherwise when empty, inside 24 to 108). `MelodicRoll.tsx` opens on it when a part is selected or loaded, keeps the user's octave moves, shows "n notes above" and "n notes below" as 44 px buttons, announces the range.
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6_
  - [ ] 12.2 Implement `knobScale.ts` and `Knob.tsx`
    - `knobScale.ts`: `knobSpecFromRange` (Hz and Ms log, others linear, 0 to 1 integers are toggles), value and position maps, key steps, `formatValue`, `parseTyped`. `Knob.tsx`: `role="slider"`, value attributes, `aria-valuetext` with unit, arrows, Page Up and Down, Home, End, vertical drag with Shift slowdown, `touch-action: none`, typed entry field (Enter commits, Escape restores, refusal names the range). Add tokens first: `--knob-disc`, `--knob-pointer`. Extend `tests/app/a11y/scan.ts` with rules only (slider name and value attributes, tab `aria-selected`, grid cell button `aria-pressed`).
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.10, 28.2, 28.4_
  - [ ]* 12.3 Write property test for the roll window
    - **Property 60: The roll opens on the busiest octave**
    - **Validates: Requirements 23.1, 23.2, 23.5, 23.6**
    - File `tests/app/P60-roll-window.property.test.ts`.
  - [ ]* 12.4 Write component test for the starter's bass line
    - `tests/app/components/MelodicRoll.test.tsx`: the starter's Upright bass shows at least one punched cell on open.
    - _Requirements: 23.7_
  - [ ]* 12.5 Write property test for the knob scale
    - **Property 64: The knob scale**
    - **Validates: Requirements 25.3, 25.5, 25.6, 25.7**
    - File `tests/app/P64-knob-scale.property.test.ts`. Add a `knobSpec()` generator.
  - [ ] 12.6 Use Knobs for synth and pad settings
    - `SynthPanel.tsx` and the pad settings in `PadBankPanel.tsx` use `Knob` grouped by name (Envelope, Filter, Tone), four to a row at 360 px, wrapping. The Knob writes the same Patch field the number field wrote, so validation and Factory_Preset edit-as-new rules are unchanged.
    - _Requirements: 3.11, 25.1, 25.8, 25.9, 25.11_
  - [ ] 12.7 Patch cards
    - `PatchBrowser.tsx` and `PatchBar.tsx`: cards in a grid under a heading per Engine_Kind, accent edge and dot, "Factory" or "Yours", "In use", buttons "Audition <name>", "Duplicate <name>", "Rename <name>", "Delete <name>" (not on Factory), 44 px targets, one column at 360 px, pressing the name selects, closes, returns focus and announces "Selected <name>". Add token `--card-min-w`. Behaviour of song-builder R20.11 to R20.16 unchanged.
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7_
  - [ ] 12.8 Sticky transport
    - Add `--transport-h` (80 px) to `tokens.css` with its use in `scroll-padding-top: calc(var(--transport-h) + var(--space-1))` on the scrolling root and `padding-bottom: calc(var(--miniplayer-h) + var(--space-1))` on the table; the compact phone transport reads the same token. Transport works in all three Modes.
    - _Requirements: 26.1, 26.2, 26.7, 28.2_
  - [ ]* 12.9 Write component tests for knobs and patch cards
    - `tests/app/components/Knob.test.tsx` (role, names, value attributes, each key, typed entry and refusal) and `PatchCards.test.tsx` (text, names, 44 px, no Rename and Delete on Factory), both with the scanner.
    - _Requirements: 24.8, 25.12, 30.3_

- [ ] 13. Checkpoint - step 6 complete
  - Run `npm run typecheck` and `npx vitest --run`, plus the existing colour-literal and contrast tests. Ensure all tests pass, ask the user if questions arise.

- [ ] 14. Step 7: multitrack bounce
  - [ ] 14.1 Implement `stemPartition.ts` and `leftOut`
    - `trackOfEvent`, `partitionEvents`, `bounceTracksOf` (skip silent Tracks, `transitions` when a riser exists), `leftOutPads`. `bounceSchedule.ts` removes Reference_Lane pads from `events` and counts them in `leftOut`.
    - _Requirements: 21.3, 21.4, 21.5, 21.6, 21.15_
  - [ ] 14.2 Implement `zip.ts`
    - Pure stored-only ZIP: `crc32` (table built at load), `writeZip` (local headers, UTF-8 flag, central directory, end record, constant 1980 DOS time), refusals for empty, over 255 byte, path-bearing or repeated names, more than 65535 entries, or a total over 4 GiB. No dependency.
    - _Requirements: 22.1, 22.3, 22.4, 22.5_
  - [ ]* 14.3 Write property test for the stem partition
    - **Property 61: The stem partition**
    - **Validates: Requirements 21.4, 21.5, 21.6, 21.15**
    - File `tests/app/P61-stem-partition.property.test.ts`.
  - [ ]* 14.4 Write property test for the zip round-trip
    - **Property 62: The zip round-trip**
    - **Validates: Requirements 22.1, 22.3, 22.4, 22.5, 22.6**
    - File `tests/app/P62-zip-round-trip.property.test.ts` with the test-only reader `tests/app/audio/zipReader.ts` (not shipped).
  - [ ] 14.5 Stem bounce engine and delivery
    - `bounce.ts` `render` gets `only: BounceTrackId | null` and `chain: boolean`; the full bounce is `{ only: null, chain: true }` and is unchanged. New `engine/stemBounce.ts`: pre-checks in order (non-empty Song, no Track over 600 s, US-use confirmation, Provenance_File fetched first, 404 refuses), one mono 48 kHz 24-bit render per Track without the master chain, own attenuate-only gain to -1 dBFS, INFO `INAM` naming the Track, names `song-<track>` via `exportFileName`, progress in whole percent, cancel within 1 second, any failure ships nothing. `bounceDeliver.ts`: one ZIP with the Provenance_File (byte for byte, once) up to 512 MiB, otherwise separate downloads, and fall back to separate downloads on a zip refusal.
    - _Requirements: 21.2, 21.3, 21.6, 21.7, 21.9, 21.10, 21.11, 21.12, 21.13, 21.14, 22.1, 27.7_
  - [ ] 14.6 Stem bounce dialog and buttons
    - `StemBounceDialog.tsx`: US-use confirmation, progress and announcements at 0, 25, 50, 75 and 100, Cancel, skipped Tracks, per-file gain, left-out Reference_Lane pad hits by bank, riser noise note, failure message naming the Track. "Bounce stems" beside "Bounce song" in the Dance_Card and the Program, same enabling rules and description.
    - _Requirements: 21.1, 21.2, 21.4, 21.5, 21.11, 21.13, 28.11_
  - [ ]* 14.7 Write integration and component tests for stems
    - `tests/app/engine/stem-bounce.test.ts`: on the stand-in renderer, stems before their own attenuation sum to the full signal before the limiter within 2^-23 per sample for a fixed Song. `tests/app/components/StemBounceDialog.test.tsx` with the scanner: no render or request before confirmation, 404 refusal, cancel, failure.
    - _Requirements: 21.1, 21.2, 21.8, 21.11, 21.13, 30.3_

- [ ] 15. Checkpoint - step 7 complete
  - Run `npm run typecheck` and `npx vitest --run`. Ensure all tests pass, ask the user if questions arise.

- [ ] 16. Step 8: browser checks and screenshots
  - [ ] 16.1 Extend `scripts/check-browser.ts`
    - Open `columbia-14093-d-down-home-blues` on `localhost:5173` with a starter at 1280x800, 768x1024 and 360x780 and check everything in R30.5: Mode_Bar and Program (6 Section columns, a row per Track), Cell toggle by click and Space, arrow movement, bank add, rename, duplicate, delete with Undo, Shift+1 and Shift+2, `1` and `A` schedule a pad event, drag from a Lane fills a pad, Chop on transients fills a bank, Knob by key and typed entry, 12-bar blues gives 12 Bars of Chords, a Transition on a boundary, the Upright bass roll shows a punched cell, Patch cards, "Bounce stems" reaches 100 percent, document `scrollWidth` equals `clientWidth`. At 360 px check the Program has `overflow-x: auto` inside a card no wider than the viewport. Add the sticky-transport check (scroll in steps of viewport minus `--transport-h`, element at each control's centre is the control; focus each control by keyboard and check its top edge is at or below the bar). Write `.kiro/specs/the-program/checks/results.json`. Requests only to `localhost:5173`. If the server is not reachable, record that and exit without starting one.
    - _Requirements: 26.3, 26.4, 26.5, 30.5, 30.6, 30.7, 30.9, 30.10_
  - [ ] 16.2 Extend `scripts/look-v2-shots.ts`
    - Save, at all three Viewport_Sizes, screenshots into `.kiro/specs/the-program/checks/`: the Arrange view with a starter on `columbia-14093-d-down-home-blues`, a pad bank filled by Chop on transients, a pad's knobs, and 12-bar blues applied. Capture by scrolling and taking separate captures, never a full-page capture, and say so in the summary. Write the measurements and pass or fail to `results.json` and `summary.md`. Never write to the song-builder or shop-redesign check folders; restore any file overwritten.
    - _Requirements: 26.6, 30.8, 30.9_
  - [ ] 16.3 Run the checks
    - Only if `localhost:5173` already answers, run `npx tsx scripts/check-browser.ts` then `npx tsx scripts/look-v2-shots.ts` in PowerShell. Do not start a server. Record each result in `notes.md`. If the server is down, or any check fails, record the check name and measurement and leave this task open.
    - _Requirements: 26.5, 30.10, 30.11_

- [ ] 17. Closing work
  - [ ] 17.1 Update the design-language steering file
    - Add to `.kiro/steering/design-language.md` the motifs: Program grid, chord row, transitions row, pad bank and its tabs, chop panel and slice markers, knob, patch card, using existing and new tokens, and the glow token for each Track kind (Lane glow, `--glow-reference` for the original, `--amber` for drums, first-pad Lane glow for a bank, engine accent for a part).
    - _Requirements: 28.8_
  - [ ] 17.2 Final review and rights guard
    - Scan every file added or changed by this spec for slurs, artist photos, label logos, performer names in bank names, and colour literals outside `tokens.css`. In PowerShell run `git status --short -- src/rights tests/rights` and `git diff --stat -- src/rights tests/rights`; both must show nothing. Confirm no commit was made and `package.json` dependencies are unchanged. Record results in `notes.md`.
    - _Requirements: 29.1, 29.2, 29.3, 29.4, 29.5, 29.6, 29.9_
  - [ ] 17.3 Run the final commands
    - In PowerShell run `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`, and record each result in `notes.md`. Scripts must compile under `tsconfig.cli.json`.
    - _Requirements: 29.7, 29.8, 30.12_

- [ ] 18. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Report any task left open (checks not run, blocked guard rails) from `notes.md`.

## Existing tests that change

Each edit is made only for the reason given, and is written into `notes.md` first. All others stay as they are.

| Test | Reason | Task |
|---|---|---|
| `tests/app/generators.ts` | `padSteps` become `PadRef`; `projectFile()` is v2 with `banks`; add `projectFileV1()` | 2.6 |
| `tests/app/audio/projectSchema.test.ts` | refused version becomes 3; v1 literal asserts the migrated result; `project()` is v2 | 2.6 |
| `tests/app/lib/projectFile.test.ts` | `base()` gains `banks`; bad version row uses 3; new row for v1 load | 2.6 |
| P43 and P48 round-trip tests | use the v1 generator and type | 2.6 |
| P37 `scene-duplicate-clear` | sets cells to a number | 2.6 |
| `tests/app/audio/padStepRow.test.ts` | `setStep` and `clearStep` take `PadRef` | 2.6 |
| P45 `starter-arrangement`, `audio/starter.test.ts` | cell checks use `PadRef` | 2.10 |
| `tests/app/audio/bounceSchedule.test.ts` | pad event has `bankId` and `padIndex` 0 to 15 | 2.10 |
| `tests/app/engine/padStepPlayer.test.ts`, `engine/recorder.test.ts` | `padRefOf`; recorder writes a `PadRef` | 2.12 |
| `components/announcements`, `ProjectFileBar`, `a11y/song-builder`, `section-options` tests | fixtures typed `ProjectFile` get `schemaVersion: 2` and `banks: []` | 2.13 |
| `screens/pads.test.ts`, `screens/seance.test.tsx` | 16 pads and the 16-key map | 2.14 |
| `components/PadStepRow.test.tsx`, `components/desk-tabs.test.tsx`, `components/starter-wiring.test.tsx` | cell names with bank letter; Pads tab markup; `PadRef` cells | 2.14 |
| `tests/app/audio/purity.test.ts` | add `lib/trackGlow.ts` and `lib/programLabels.ts` to the explicit list | 6.1 |
| `tests/app/engine/bounce-parity.test.ts` | Scene fixture rebuilt with a bank; new Song cases added, thresholds kept | 2.12, 10.5 |
| `tests/app/a11y/scan.ts` | rules added only | 12.2 |

Must not change, and are the regression net: P10, P12, P13, P20, P21, P22, P29, `audio/chop.test.ts`, P35, P38, P39, P41, P42, P44, P47, P49, the synth parameter tests, `engine/pad-render.test.ts`, `engine/table.test.ts`, and the worker and rights tests.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Pad banks, migration, the Program cell toggles, the rights guard rails and the full bounce are never cut.
- Scope-cut order if time runs short: the zip writer (14.2 and 14.4, delivery falls back to separate downloads), then Drop and Tape stop, then by-hand chop markers, then Form dialogs.
- Each task references the specific requirements it covers. Checkpoints give a green build before the next step.
- Property tests validate universal properties (P50 to P64); unit and component tests validate examples and edge cases.
- The P48 test timeout fix is already done and is out of scope.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.3"] },
    { "id": 2, "tasks": ["2.2", "2.4", "2.5"] },
    { "id": 3, "tasks": ["2.6"] },
    { "id": 4, "tasks": ["2.7", "2.8", "2.9", "2.10"] },
    { "id": 5, "tasks": ["2.11", "2.12"] },
    { "id": 6, "tasks": ["2.13"] },
    { "id": 7, "tasks": ["2.14"] },
    { "id": 8, "tasks": ["2.15", "2.16"] },
    { "id": 9, "tasks": ["4.1", "4.2"] },
    { "id": 10, "tasks": ["4.3", "4.4", "4.5", "4.6"] },
    { "id": 11, "tasks": ["4.7", "4.8"] },
    { "id": 12, "tasks": ["6.1"] },
    { "id": 13, "tasks": ["6.2", "6.4"] },
    { "id": 14, "tasks": ["6.3", "6.5"] },
    { "id": 15, "tasks": ["6.6"] },
    { "id": 16, "tasks": ["8.1"] },
    { "id": 17, "tasks": ["8.2", "8.3", "8.4"] },
    { "id": 18, "tasks": ["8.5"] },
    { "id": 19, "tasks": ["8.6"] },
    { "id": 20, "tasks": ["10.1"] },
    { "id": 21, "tasks": ["10.2", "10.3"] },
    { "id": 22, "tasks": ["10.4"] },
    { "id": 23, "tasks": ["10.5"] },
    { "id": 24, "tasks": ["12.1", "12.2"] },
    { "id": 25, "tasks": ["12.3", "12.4", "12.5", "12.6", "12.7"] },
    { "id": 26, "tasks": ["12.8", "12.9"] },
    { "id": 27, "tasks": ["14.1", "14.2"] },
    { "id": 28, "tasks": ["14.3", "14.4", "14.5"] },
    { "id": 29, "tasks": ["14.6"] },
    { "id": 30, "tasks": ["14.7"] },
    { "id": 31, "tasks": ["16.1", "16.2", "17.1"] },
    { "id": 32, "tasks": ["16.3"] },
    { "id": 33, "tasks": ["17.2"] },
    { "id": 34, "tasks": ["17.3"] }
  ]
}
```
