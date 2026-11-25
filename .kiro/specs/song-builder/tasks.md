# Implementation Plan: Song Builder

## Overview

The implementation language is TypeScript in strict mode, as set in the design. Every task leaves the app working and the tests green. The order is the owner's decision:

1. The `musicalKey` read path and `parseRecordKey` (task 1).
2. All the pure modules, each with unit tests and its property test, P35 to P44 (tasks 1 and 2).
3. The Store and autosave (task 3).
4. Scenes, the Scene_Strip and the scene applier (task 4).
5. The Pad_Step_Row with record and undo (task 5).
6. The master chain and the synth voices on `BaseAudioContext`, with the Sampler and one Generated_Engine, the Theremin (task 6).
7. Synth parts, the Melodic_Roll and the Patch library (task 7).
8. Keyboard play (task 8).
9. The Dance_Card and the song player (task 9).
10. Bounce of the Song and of one Scene (task 10), then a checkpoint (task 11).
11. After the checkpoint: the four other engines with Factory_Presets (12), Web MIDI (13), patch file import and export (14), Project file import and export (15).
12. Phone tabs and layout polish, reduced motion, tokens and the design-language update (16), the purity sweep and accessibility tests (17), the browser check scripts (18) and the final guard-rails task (19).

Standing constraints for every task:

- Never edit anything in `src/rights/` or `tests/rights/`. If a change there would be needed, stop that task, leave it open, and record the task and the blocking criterion in `.kiro/specs/song-builder/notes.md` (R16.9).
- Never edit the P10, P12, P13, P20, P21 or P22 test files, `src/app/lib/fileName.ts` (`exportFileName`), or the Export_Sheet's offer rules. New code only calls them.
- Make no git commit and no push. The owner commits after review.
- Run no `cf deploy` (with or without `--dry-run`), use no `--remote` flag, create no Cloudflare resource, and add no Wrangler config file. The App makes no network request to any origin other than its own.
- Add no runtime dependency and run no `npm install`. If a task finds one is unavoidable, it stops, records it in `notes.md`, and stays open (R15.6).
- Start no dev server. The Dev_Server on `localhost:5173` is started by the owner. Tasks that need it only read from it. If it is not reachable, the task records in `.kiro/specs/song-builder/notes.md` that the check did not run and why, and stays open (R17.7).
- Make every file edit with the file tools. Run no command that writes a file as a way of editing.
- Every command and script runs in PowerShell 7 on Windows 11, with no bash-only syntax. Run tests with `npx vitest --run <path>`, never in watch mode.
- No `any`. New code compiles under strict mode for the app and the Worker, and scripts compile under `tsconfig.cli.json`.
- Write no slur anywhere (code, tests, fixtures, generators, notes). Describe it instead. Add no artist photo and no label logo.
- Render every user-entered name (Scene, Patch, Project) as text, never as markup.
- Test files live under `tests/`, mirroring `src/`. Property tests are named `P<N>-<slug>.property.test.ts` under `tests/app/`, run at least 100 cases (`fc.assert(..., { numRuns: 100 })`), carry the P-ID in the file comment and the test title, and keep any failing seed as a regression example. Shared generators go in `tests/app/generators.ts`.
- Engine code under `src/app/engine/` is tested only through functions that take their dependencies as arguments (a stand-in context or a fake table), as `tests/app/engine/pad-render.test.ts` does.
- Pure files under `src/app/audio/` import nothing from `src/rights/`, `src/catalog/`, `src/worker/` or `src/app/engine/`, and do no I/O, DOM access, clock read or Web Audio call.
- Every colour, size, space step, radius, shadow and duration comes from `src/app/styles/tokens.css`. A new token is added there first.

## Tasks

- [ ] 1. The record's musical key (read path and `parseRecordKey`)
  - [ ] 1.1 Add `musicalKey` to the Worker record route
    - In `src/worker/routes/tempo.ts` add `isValidMusicalKey(text)` (the regex `^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (major|minor) ([+-]\d{1,2})c$` plus the code check -50 to +50) and extend `StemMarks` with `musicalKey?: string`. `loadStemMarks` reads the `musical_key` column and sets the field only when valid, parsing it on its own so a bad key never hides other marks
    - In `src/worker/routes/api.ts`, in the cleared branch only, add `musicalKey` to each published stem entry when present. Change no other route, no header and no withheld or arriving answer
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [ ] 1.2 Add `musicalKey` to the App's API types and client
    - In `src/app/api/types.ts` add `musicalKey?: string` to `StemInfo`
    - In `src/app/api/client.ts` accept an answer without it, set `stem.musicalKey` when it is a string of the valid form, and refuse the answer as malformed when it is present but not a string of that form
    - _Requirements: 1.6_

  - [ ] 1.3 Implement `src/app/audio/recordKey.ts`
    - Export `Tonic`, `RecordKey { tonic, mode, cents }`, `parseRecordKey(text): RecordKey | null` (sharps only, signed cents from -50 to +50) and `formatRecordKey(key): string` as the design specifies
    - _Requirements: 1.8, 1.9, 1.10_

  - [ ] 1.4 Write the Worker and client tests for `musicalKey`
    - Create `tests/worker/musical-key.test.ts` covering a valid key, a missing key, an invalid key (flat, cents 99, wrong mode) and a record that is not cleared (no `musicalKey` in the withheld listing or an arriving answer). Add a client test in `tests/app/api/musical-key-client.test.ts` for an answer without the field and an answer with a malformed one. Do not edit the existing Worker tests; they must pass unchanged
    - _Requirements: 1.3, 1.4, 1.6, 1.7_

  - [ ] 1.5 Write property test P35 and unit tests for `recordKey`
    - Add a `recordKey()` generator to `tests/app/generators.ts`
    - **Property 35: Record key round-trip** in `tests/app/P35-record-key-round-trip.property.test.ts`: for any valid `RecordKey`, `parseRecordKey(formatRecordKey(k))` equals `k`
    - Add `tests/app/audio/recordKey.test.ts` for example strings (`C minor -18c`, `G major +5c`), refusals and the "no key" fallback value
    - **Validates: Requirements 1.8, 1.9, 1.10**

- [ ] 2. Pure Audio_Modules with unit and property tests
  - [ ] 2.1 Implement `quantise.ts` and `padStepRow.ts`
    - `src/app/audio/quantise.ts`: `quantiseToStep(positionSteps)` rounding with ties up, clamped to 0 to 15
    - `src/app/audio/padStepRow.ts`: `PadStepRow` (16 entries, `number | null`), `setStep`, `clearStep`, `wrapStep(stepFloat)` (a position in the last half Step goes to Step 0), and a pure Take log (`pushTake`, `undoTake`) that keeps at most 20 Takes and drops the oldest
    - _Requirements: 3.1, 3.2, 3.6, 3.7, 3.10, 3.12_

  - [ ] 2.2 Write property test P36
    - **Property 36: Quantise is total and idempotent** in `tests/app/P36-quantise.property.test.ts`: for any finite position from 0 up to 16 the result is a whole Step 0 to 15, a position within a quarter Step of a whole Step returns it, and quantising a quantised value returns it unchanged
    - **Validates: Requirements 3.12**

  - [ ] 2.3 Implement `scale.ts`
    - `src/app/audio/scale.ts`: `snapToScale(note, key)` (nearest scale note, tie down, clamped 0 to 127) and `scaleRows(key): number[]` for the major or minor scale from the key's tonic
    - _Requirements: 6.7, 6.8, 6.9_

  - [ ] 2.4 Write property test P38
    - **Property 38: Scale snap stays on-scale, closest, idempotent, tie-down, total** in `tests/app/P38-scale-snap.property.test.ts`: for any note 0 to 127, tonic and mode, the result is on the scale, no farther than any other scale note, unchanged when already on the scale, a tie goes down, and the result lies from 0 to 127
    - **Validates: Requirements 6.9**

  - [ ] 2.5 Implement `rollNotes.ts`
    - `src/app/audio/rollNotes.ts`: `RollNote`, `SynthPart` (patchId, volume, mute, snapMode, bars 1 to 4, notes), `placeNote` (snaps in scale mode, default length 1 and velocity 96), `removeNote`, `resizeRoll` (drops notes that start past the new end, cuts a crossing note) and `cutAtEnd`
    - _Requirements: 6.1, 6.4, 6.6, 6.8, 6.10, 6.11, 6.12, 6.13, 6.14_

  - [ ] 2.6 Implement `songTimeline.ts`
    - `src/app/audio/songTimeline.ts`: `Section`, `Song`, `addSection`, `removeSection`, `moveSection`, `resizeSection` (each returning a result with a refusal reason for the 64-section, 256-bar and 1 to 64 length limits), `timelineOf` and `positionToSection`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.8, 10.9_

  - [ ] 2.7 Implement the synth parameter types, ranges and `patchSchema.ts`
    - `src/app/audio/synthParams/types.ts` (`EngineKind`, `VoiceParams`), `synthParams/ranges.ts` (one `RANGES` table per Engine_Kind with every required param and its range from Requirements 4 and 5), `synthParams/detune.ts` (`freq * 2^(cents/1200)`) and `src/app/audio/patchSchema.ts` (`Patch`, `PatchRefusal`, `validatePatch`, `duplicatePatchName`) with hand-written checks and no schema library
    - `validatePatch` never throws, refuses a missing, non-finite, out-of-range or foreign param and does not clamp
    - _Requirements: 4.9, 4.10, 5.8, 7.4, 7.7_

  - [ ] 2.8 Implement `sceneModel.ts`
    - `src/app/audio/sceneModel.ts`: `Scene`, `LaneSceneState`, `SceneSlot` (8 slots), `emptyScene`, `snapshotScene`, `duplicateScene` (deep copy), `clearScene` (keeps the name), `renameScene` (trimmed, at most 24 characters, refusal otherwise) and a `firstEmptySlot` helper
    - _Requirements: 2.1, 2.2, 2.8, 2.9, 2.10, 2.14_

  - [ ] 2.9 Implement `projectSchema.ts`
    - `src/app/audio/projectSchema.ts`: `ProjectFile` (format `gramophantom-project`, `schemaVersion` 1, `recordId`, `tempo`, `scenes`, `song`, `patches`), `ProjectRefusal`, `validateProject(value, expectedRecordId?)` (reusing the Scene, Roll, Song and Patch validators, tempo a whole number 60 to 180, size at most 1 MB, a message naming both ids on a mismatch) and `serializeProject`. It never throws
    - _Requirements: 12.6, 12.8, 12.10, 12.13, 12.14_

  - [ ] 2.10 Implement the WAV writer
    - `src/app/audio/wav.ts`: `writeWav(samples, sampleRate, info)` returning the bytes of a mono 24-bit PCM WAV with a RIFF `LIST` `INFO` chunk holding `INAM`, `IART`, `ICRD` and `ICMT`
    - _Requirements: 11.5, 11.11, 11.14_

  - [ ] 2.11 Write property test P44
    - **Property 44: WAV writer round-trips and reports its true format** in `tests/app/P44-wav-round-trip.property.test.ts`: for any mono `Float32Array`, header sizes equal the real byte lengths, the data length is 3 bytes per sample, the header reads 48000 Hz and 24 bits, and each sample reads back within 1/2^23
    - **Validates: Requirements 11.14**

  - [ ] 2.12 Extend `level.ts` with `peakGuard`
    - In `src/app/audio/level.ts` add `peakGuard(samples, ceilingDb = -1): { samples, gainDb }` that only ever multiplies by 1 or less. Leave the existing exports unchanged
    - _Requirements: 11.7, 11.15_

  - [ ] 2.13 Add the new shared generators
    - In `tests/app/generators.ts` add `scene()`, `rollNote()`, `synthPart()`, `patch()`, `song()` and `projectFile()` (the `recordKey()` generator is added in 1.5), each producing only valid values
    - _Requirements: 17.2_

  - [ ] 2.14 Write unit tests for the first pure modules
    - Create `tests/app/audio/quantise.test.ts`, `padStepRow.test.ts` (set, clear, wrap, the 20-Take cap), `scale.test.ts`, `rollNotes.test.ts` (place, remove, resize, cut, snap on place) and `songTimeline.test.ts` (each limit and each refusal reason)
    - _Requirements: 17.1_

  - [ ] 2.15 Write unit tests for the remaining pure modules
    - Create `tests/app/audio/sceneModel.test.ts`, `patchSchema.test.ts` (every refusal reason, no clamping), `projectSchema.test.ts` (each refusal in R12.10, the message names both ids, tempo range), `wav.test.ts` (a known tiny file, `INFO` fields present) and `peakGuard.test.ts` (a signal above -1 dBFS is attenuated to -1 dBFS within 0.01 dB, a quieter one is returned unchanged)
    - _Requirements: 11.15, 17.1_

  - [ ] 2.16 Write property test P39
    - **Property 39: Roll-note edits keep every note in range** in `tests/app/P39-roll-edits.property.test.ts`: for any sequence of place, remove, resize and cut edits, every surviving note starts at Step 0 or later, ends no later than the roll's last Step, is at least 1 Step long and has velocity 1 to 127
    - **Validates: Requirements 6.14**

  - [ ] 2.17 Write property test P37
    - **Property 37: Scene duplicate-then-clear preserves the original** in `tests/app/P37-scene-duplicate-clear.property.test.ts`: for any Scene and any 8 slots with one empty, duplicating into the empty slot and clearing the copy leaves the original deep-equal to its earlier value
    - **Validates: Requirements 2.14**

  - [ ] 2.18 Write property test P40
    - **Property 40: Patch validator never throws and patches round-trip** in `tests/app/P40-patch-validator.property.test.ts`: for any JSON value `validatePatch` returns a valid Patch or a refusal and never throws, and for any valid Patch, exporting then importing returns an equivalent Patch
    - **Validates: Requirements 7.7, 7.10**

  - [ ] 2.19 Write property test P41
    - **Property 41: Song timeline stays ordered and within limits** in `tests/app/P41-song-timeline.property.test.ts`: for any sequence of add, remove, move and resize operations, Sections keep their order, each start equals the previous end, the total equals the sum of lengths, and the 64-section and 256-bar limits hold
    - **Validates: Requirements 10.8**

  - [ ] 2.20 Write property test P42
    - **Property 42: Every song position maps to exactly one section** in `tests/app/P42-song-position.property.test.ts`: for any position from 0 up to the total (excluded), `positionToSection` returns exactly one index and offset, and moving a Section changes no Section's length
    - **Validates: Requirements 10.9**

  - [ ] 2.21 Write property test P43
    - **Property 43: Project round-trips and the validator never throws** in `tests/app/P43-project-round-trip.property.test.ts`: for any valid `ProjectFile`, `validateProject(JSON.parse(serializeProject(p)))` is deep-equal to `p`, and for any JSON value the validator returns a valid Project or a refusal and never throws
    - **Validates: Requirements 12.13**

  - [ ] 2.22 Add the new pure files to the purity test
    - In `tests/app/audio/purity.test.ts` add every new pure file created so far (`recordKey`, `quantise`, `padStepRow`, `scale`, `rollNotes`, `songTimeline`, `sceneModel`, `patchSchema`, `projectSchema`, `wav`, and the `synthParams/*` files) to its `files` list, and confirm the test still passes. Change nothing else in that test
    - _Requirements: 9.6_

- [ ] 3. Store and autosave
  - [ ] 3.1 Implement `src/app/lib/store.ts`
    - `Store` interface and `createLocalStore(storage)`: `loadProject`, `saveProject` (returns `"ok"` or `"failed"` when `setItem` throws), `setAside`, `loadPatchLibrary`, `savePatchLibrary`. Keys `gramophantom.project.<id>`, `gramophantom.setaside.<id>` and `gramophantom.patches`. JSON only, no audio. A corrupt or invalid saved Project is set aside and `null` returned
    - _Requirements: 12.2, 12.3, 12.5_

  - [ ] 3.2 Write the Store tests
    - Create `tests/app/lib/store.test.ts` with a fake `Storage`: save and load round trip, a full storage (a `setItem` that throws) returns `"failed"` without throwing, a corrupt value is set aside under `gramophantom.setaside.<id>` and `null` returned, and an invalid Project is set aside
    - _Requirements: 12.3, 12.5, 17.4_

  - [ ] 3.3 Implement the `useProject` hook
    - Create `src/app/screens/SeanceTable/useProject.ts`. It holds the Scenes, the Song, the tempo and the Patch_Library, loads the saved Project for the record, restores it, adds embedded Patches the library lacks (renaming a clash with a different setting by ` 2`), autosaves 500 ms after the last change and on unmount, and exposes a `saveFailed` flag and a `setAsideNotice` flag. It embeds a copy of every Patch a Synth_Part uses
    - _Requirements: 12.1, 12.3, 12.4, 12.5, 12.6, 12.7, 12.14_

  - [ ] 3.4 Write the `useProject` tests
    - Create `tests/app/screens/useProject.test.tsx` with fake timers and a fake Store: a change saves once after 500 ms, unmount saves at once, a failed save sets the flag and the in-memory state keeps working, a set-aside Project starts fresh with the notice, and a restore brings back Scenes, Song and Patches
    - _Requirements: 12.1, 12.3, 12.4, 12.5, 17.4_

- [ ] 4. Scenes, the Scene_Strip and the scene applier
  - [ ] 4.1 Add `onNextBoundary` to the table engine
    - In `src/app/engine/tableCore.ts` add `onNextBoundary(cb)` to the `TableEngine` interface. The existing `tick()` loop calls registered callbacks when a Bar boundary fires, using `nextBoundary` from `audio/loop.ts`. Add no timer and no second clock. Change no other behavior
    - _Requirements: 2.4, 9.5, 9.7_

  - [ ] 4.2 Implement `engine/sceneApplier.ts`
    - Take the table API as an argument. Stopped: apply at once. Playing: register through `onNextBoundary` and report the pending tab. Apply only to Lanes the record has, leave Greyed_Lanes greyed, check a stored phrase with `validatePhrase` and keep the current one with an announcement when it is out of range
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.7_

  - [ ] 4.3 Write the scene applier tests
    - Create `tests/app/engine/sceneApplier.test.ts` with a fake table and fake tracks: immediate apply when stopped, boundary apply when playing, a Lane the record lacks is ignored, a Greyed_Lane stays greyed, an out-of-range phrase is kept as it was and announced
    - _Requirements: 2.3, 2.4, 2.6, 2.7_

  - [ ] 4.4 Build the `SceneStrip` component
    - `src/app/screens/SeanceTable/SceneStrip.tsx` and its stylesheet: a tablist of 8 tabs `A` to `H` showing names (text only), empty tabs marked, a pending tab state, arrow-key navigation, `aria-selected`, plus "Duplicate", "Rename", "Clear" and "Undo" controls. Only existing tokens; the pending pulse uses a duration token and becomes a fade of at most 300 ms under reduced motion
    - _Requirements: 2.1, 2.2, 2.8, 2.9, 2.10, 2.11, 2.13, 14.4, 14.7_

  - [ ] 4.5 Write the `SceneStrip` component test
    - Create `tests/app/components/SceneStrip.test.tsx`: 8 tabs, selected state, arrow keys, a name such as `<b>x</b>` shows as text, rename too long is refused with the old name kept, and the markup passes `tests/app/a11y/scan.ts`
    - _Requirements: 2.9, 2.13, 14.4, 14.8_

  - [ ] 4.6 Wire Scenes into `SeanceTable.tsx`
    - In `src/app/screens/SeanceTable/SeanceTable.tsx` mount `SceneStrip` above the Lanes, connect it to `useProject` and `sceneApplier`, snapshot the table into the selected Scene on change, implement Duplicate (first empty slot, or a slot choice when full), Clear, Delete and the single-level Undo (a newer destructive action replaces it), mark a Song Section "empty scene" when its Scene is deleted, and announce each action in the Live_Region. A Project with one Scene and no parts behaves as before
    - _Requirements: 2.3, 2.4, 2.5, 2.8, 2.10, 2.11, 2.12, 2.15, 9.7, 13.1_

  - [ ] 4.7 Write the Scene wiring tests
    - Create `tests/app/components/scene-wiring.test.tsx`: Clear keeps the name, Undo restores it, a second destructive action replaces the Undo, Duplicate with all 8 slots full changes nothing until a slot is picked, and each action is announced
    - _Requirements: 2.8, 2.10, 2.11, 2.12_

- [ ] 5. Pad-step row and recording
  - [ ] 5.1 Implement `engine/padStepPlayer.ts` and its table hook
    - `src/app/engine/padStepPlayer.ts` builds one `Tone.Sequence` at `"16n"` (the pattern `drums.ts` uses) that calls `table.playPad(index)` for each Step that holds a Pad, within the existing look-ahead. In `tableCore.ts` add `setPadSteps(row)` to the table API. Nothing plays without a Phrase_Selection
    - _Requirements: 3.3, 3.4, 9.5_

  - [ ] 5.2 Implement `engine/recorder.ts`
    - A thin wrapper with injected dependencies: when armed and playing, convert `table.beatPosition()` to Steps, apply `wrapStep` and `quantiseToStep`, and write through `setStep`, replacing any Pad already on that Step. Stopping disarms and closes the Take. Pressing record while stopped arms nothing
    - _Requirements: 3.5, 3.6, 3.7, 3.8, 3.9_

  - [ ] 5.3 Build `PadStepRow` and the record controls
    - `src/app/screens/SeanceTable/PadStepRow.tsx` and its stylesheet: 16 roll-paper cells under the 5 drum voices, each showing the Pad's key letter, roving tabindex, a cell name such as "Pad 3, step 5, on" or "step 5, off", a Pad choice per cell, a Record button (at least 44 x 44 px, text "Record", pressed state) and an "Undo take" button disabled when no Take exists. Use the `--roll-*` tokens
    - _Requirements: 3.1, 3.2, 3.5, 3.11, 3.13, 14.1_

  - [ ] 5.4 Write the recorder and `PadStepRow` tests
    - Create `tests/app/engine/recorder.test.ts` with a fake table (a hit at step 15.7 lands on Step 0, a tie goes up, a hit replaces a Pad on that Step, press while stopped shows "Press play first to record", stop closes the Take, Undo take restores the earlier row, a 21st Take drops the oldest) and `tests/app/components/PadStepRow.test.tsx` (names, states, disabled Undo take keeps its name, scanner passes)
    - _Requirements: 3.2, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.13, 14.8_

  - [ ] 5.5 Wire the Pad_Step_Row into the desk
    - In `SeanceTable.tsx` show `PadStepRow` in the Drum roll panel, store the row in the Scene, apply it with the Scene, announce "Recording" on and off and "Take undone", and show and announce "Press play first to record". Keep the Pad_Keys behavior unchanged
    - _Requirements: 3.1, 3.5, 3.8, 3.10, 14.6_

- [ ] 6. Master chain and synth voices (Sampler and Theremin)
  - [ ] 6.1 Implement the Sampler and Theremin parameter functions
    - `src/app/audio/synthParams/sampler.ts` (pitch ratio `2^((note - root) / 12)`, envelope shape, warble curve with wow at most 1 Hz, flutter at most 8 Hz and at most 40 cents combined, glide, start and end points) and `synthParams/theremin.ts` (sine, vibrato rate 0.5 to 10 Hz and depth 0 to 100 cents, portamento 0 to 1000 ms). Add `synthParams/index.ts` with `paramsFor(kind, patch, note, keyCents)` that applies the detune once and refuses an Engine_Kind not yet built with a clear thrown error caught by the Engine
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 5.4, 5.9_

  - [ ] 6.2 Add the first Factory_Presets
    - `src/app/audio/factoryPresets.ts`: at least 3 Sampler and 3 Theremin presets with names in the Look v2 voice (dry, warm, a little eerie about the room, never about the people on the records), each a valid `Patch`
    - _Requirements: 5.3, 15.8_

  - [ ] 6.3 Write the parameter and preset tests
    - Create `tests/app/audio/synthParams-sampler.test.ts` (octave up is 2, a fifth within 0.001 of 1.4983, the root is 1, warble 0 percent is flat, ranges refused not clamped) and `synthParams-theremin.test.ts`, plus `factoryPresets.test.ts` (every preset passes `validatePatch` and `paramsFor` returns only finite numbers for notes 24 to 108)
    - _Requirements: 4.11, 5.10, 17.1_

  - [ ] 6.4 Implement `engine/masterChain.ts`
    - Build the master bus on a `BaseAudioContext`: a `DynamicsCompressorNode` for glue and a final gain, with settings held in one exported constant so the live and offline paths use the same values
    - _Requirements: 9.4, 11.7_

  - [ ] 6.5 Implement `engine/synthVoices.ts` for the Sampler and Theremin
    - Build nodes on any `BaseAudioContext` only from a `VoiceParams` (compute no frequency or gain in the Engine). Attack at least 3 ms and release at least 10 ms, ramped. A `Map` of active voices per Synth_Part capped at 8; a 9th note releases the oldest with a ramp of at least 10 ms. `releaseAll` ramps to 0 in at most 100 ms and disconnects after a retire delay. The Sampler plays the Phrase_Selection or a Pad slice and plays nothing, with the message "Pick a phrase first", when there is none
    - _Requirements: 4.1, 4.2, 5.2, 5.9, 9.1, 9.2, 9.3_

  - [ ] 6.6 Add synth notes to the Table_API
    - In `tableCore.ts` add `playSynthNote`, `releaseSynthNote` and `releaseAllSynth`, route voices through the master chain, pass the Record_Key's cents when "tune to the record" is on (default), and create the audio context only after the user presses play, a Pad, a Preview, a Live_Play key or a MIDI note. If the context is suspended or fails, report a message that the audio could not start and leave the Project unchanged. Existing Table_API calls behave as before
    - _Requirements: 4.9, 8.11, 9.7, 9.9, 9.10_

  - [ ] 6.7 Write the voice tests
    - Create `tests/app/engine/synthVoices.test.ts` with a stand-in context: gain starts and ends with a ramp (no step change), the 9th note releases the oldest, `releaseAll` leaves no running source after 500 ms, the Sampler with no phrase plays nothing, and no network request is made
    - _Requirements: 9.1, 9.2, 9.3, 5.2, 4.2_

- [ ] 7. Synth parts, the Melodic_Roll and Patches
  - [ ] 7.1 Implement `engine/synthPlayer.ts`
    - One shared `Tone.Sequence` per Scene at `"16n"` that walks every unmuted Synth_Part's notes and calls the voices through the Table_API, within the existing look-ahead. Roll lengths of 1 to 4 Bars repeat to fill the Scene's length (the longest part, minimum 1 Bar), together with the drums and the Pad_Step_Row
    - _Requirements: 6.15, 6.16, 9.5_

  - [ ] 7.2 Add `setSynthParts` to the Table_API
    - In `tableCore.ts` add `setSynthParts(parts, patches)` that feeds `synthPlayer`. A scene with no parts changes nothing
    - _Requirements: 6.16, 9.7_

  - [ ] 7.3 Write the synth player tests
    - Create `tests/app/engine/synthPlayer.test.ts` with a fake sequence and fake table: notes fire on the right Steps, a muted part is silent, a shorter roll repeats to the Scene length, and the sequence count stays at one per Scene
    - _Requirements: 6.15, 6.16_

  - [ ] 7.4 Implement `audio/patchLibrary.ts`
    - Pure functions over a list of Patches: `savePatch` (returns a clash result when the name exists for that Engine_Kind, replace only on confirm), `duplicatePatch` (`<name> copy`, cut to 32), `editFactory` (saves as a new Patch and leaves the preset unchanged), `usageOf(patch, scenes)` for the delete warning, `deletePatch`, and `mergeImported` (renames a clash by ` 2`, ` 3`). Factory_Presets are listed first and marked
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.9_

  - [ ] 7.5 Write the patch library tests
    - Create `tests/app/audio/patchLibrary.test.ts`: clash needs confirmation, duplicate naming and the 32-character cut, editing a Factory_Preset leaves it unchanged, usage lists the Scenes, deleting a Patch leaves each part's embedded copy resolvable, and import renaming
    - _Requirements: 7.3, 7.4, 7.5, 7.9, 12.6_

  - [ ] 7.6 Build the `SynthPanel` component
    - `src/app/screens/SeanceTable/SynthPanel.tsx` and its stylesheet: up to 4 parts (a fifth "Add part" press adds nothing and shows "A scene holds 4 parts"), per part a Patch chooser, volume, mute (pressed state), Chromatic toggle, the "No key known for this record" text when there is no key, and one labelled control (at least 44 x 44 px) for every setting of the part's Engine_Kind read from `RANGES`. Accent in the engine's glow token with a text label. Names rendered as text
    - _Requirements: 6.1, 6.2, 7.2, 7.6, 7.11, 1.10, 14.1, 15.4_

  - [ ] 7.7 Build the `MelodicRoll` component
    - `src/app/screens/SeanceTable/MelodicRoll.tsx` and its stylesheet: cream paper with `--roll-*` tokens, beats of four Steps with a stronger rule, a playing column, 1 to 4 Bars, one octave window (7 rows in scale mode) with "Octave up" and "Octave down" within MIDI 24 to 108 announcing the new range, a grid with roving tabindex (arrows move, Space and Enter toggle, edges leave focus unchanged), cell names like "C4, step 3, on, velocity 96" and "C4, step 3, off", an on or off mark besides colour, and a velocity number field with nudge buttons of 1 and 10
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.10, 6.12, 14.2, 14.3_

  - [ ] 7.8 Build the `PatchBar` component
    - `src/app/screens/SeanceTable/PatchBar.tsx`: name field (1 to 32 characters), "Save patch" with a confirm-to-replace dialog on a clash, "Duplicate", "Delete" with the usage warning, and the Factory_Preset marker. Every control named
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.11_

  - [ ] 7.9 Write the synth UI component tests
    - Create `tests/app/components/SynthPanel.test.tsx`, `MelodicRoll.test.tsx` and `PatchBar.test.tsx`: the fifth part is refused with the message, one control per `RANGES` field, cell names and states, arrow and Space behavior, octave buttons announce the range, scale mode shows only scale rows, Chromatic off snaps and announces the count, a clash asks before replacing, names such as `<b>x</b>` show as text, and each passes `tests/app/a11y/scan.ts`
    - _Requirements: 6.2, 6.7, 6.11, 7.3, 7.11, 14.2, 14.3, 14.8_

  - [ ] 7.10 Wire parts, roll and patches into the desk
    - In `SeanceTable.tsx` add the `synths` value to `deskTab`, mount `SynthPanel`, `MelodicRoll` and `PatchBar`, keep parts inside each Scene, apply them with the Scene through `setSynthParts`, hold the Patch_Library in `useProject`, embed a copy of each used Patch in the Project, show Chromatic-off re-snap as a normal edit (not in the Scene Undo), and let different Scenes and parts use different Patches
    - _Requirements: 6.1, 6.11, 7.5, 7.6, 12.6, 13.1_

  - [ ] 7.11 Write the parts wiring tests
    - Create `tests/app/components/synth-wiring.test.tsx`: a Patch chosen for one part leaves the others unchanged, switching Scenes switches parts, deleting a used Patch keeps the part playable from its embedded copy, and a Project with no parts still behaves as before
    - _Requirements: 7.5, 7.6, 9.7_

- [ ] 8. Keyboard play
  - [ ] 8.1 Implement `lib/keyboardNotes.ts`
    - `src/app/lib/keyboardNotes.ts` (pure): map `Z X C V B N M , . /` and `Q W E R T Y U I O P` to scale degrees in scale mode (when a Record_Key exists) or semitones in chromatic mode, the upper row one octave above the lower. `A S D F J K L ;` map to nothing
    - _Requirements: 8.2, 8.3, 8.4_

  - [ ] 8.2 Write the keyboard map tests
    - Create `tests/app/lib/keyboardNotes.test.ts`: the Pad_Keys never map to a note, upper row is one octave above, scale degrees follow the key, chromatic follows semitones
    - _Requirements: 8.3, 8.4_

  - [ ] 8.3 Build the `KeyboardPlay` component
    - `src/app/screens/SeanceTable/KeyboardPlay.tsx`: a labelled toggle "Play with keyboard" (off by default, pressed state) and visible key letters. Listeners exist only while on. Ignore `repeat`, ignore keys typed in an input, textarea or select, ignore Ctrl, Alt and Meta, release every held note on window blur, toggle off and table stop. Write nothing to any roll
    - _Requirements: 8.1, 8.2, 8.5, 8.6, 8.11, 8.12_

  - [ ] 8.4 Write the `KeyboardPlay` tests
    - Create `tests/app/components/KeyboardPlay.test.tsx`: auto-repeat ignored, typing in a field ignored, Ctrl held ignored, blur and toggle off release held notes, no audio call before the first key, and the scanner passes
    - _Requirements: 8.5, 8.6, 8.11, 14.8_

  - [ ] 8.5 Wire keyboard play into the desk
    - In `SeanceTable.tsx` mount `KeyboardPlay` for the selected Synth_Part, release notes when the table stops, and keep the Pad_Keys with the Pads
    - _Requirements: 8.4, 8.6_

- [ ] 9. Dance_Card and song player
  - [ ] 9.1 Implement `engine/songPlayer.ts`
    - Take the table API, `sceneApplier` and the timeline as arguments. "Play song" starts at Section 1, Bar 0. "Play from here" starts at that Section's first Bar. Section changes use `onNextBoundary`. Each Scene repeats to fill its Section and is cut at the end. Stems play from the Phrase_Selection start by the existing loop rule. "Loop section" repeats one Section. A live Scene-tab override lasts until the next Section boundary. At the last Bar with no loop it stops and returns the playhead to the start. The Session_Tempo stays operable
    - _Requirements: 10.10, 10.11, 10.13, 10.14, 10.15, 10.16_

  - [ ] 9.2 Write the song player tests
    - Create `tests/app/engine/songPlayer.test.ts` with a fake table: start positions, Section changes at boundaries, a Scene cut at the Section end, loop section, live override clears at the next boundary, end of Song stops and resets
    - _Requirements: 10.10, 10.11, 10.13, 10.14, 10.16_

  - [ ] 9.3 Build the `DanceCard` component
    - `src/app/screens/SeanceTable/DanceCard.tsx` and its stylesheet on `--surface-2` brass-plate rows: the ordered Sections with position, Scene letter and name (text), a length field of 1 to 64, "Add section", "Remove", "Move up" and "Move down" (disabled at the ends, named like "Move up section 2, B"), drag reorder, "Play song", "Play from here", "Loop section" (pressed state), `aria-current` and a highlight on the playing Section, a playhead within 50 ms of the audible position, the "empty scene" mark and the limit messages. Announce moves as "Moved B to position 2 of 4". The highlight slide becomes a fade of at most 300 ms under reduced motion
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.12, 10.13, 10.17, 14.5, 14.7_

  - [ ] 9.4 Write the `DanceCard` component tests
    - Create `tests/app/components/DanceCard.test.tsx`: add, remove and move with announcements, both limits show their reason, a bad length keeps the old one with the reason, Move up and Move down disabled at the ends, operable without a pointer, a Scene name `<b>x</b>` shows as text, `aria-current` follows the playing Section, and the scanner passes
    - _Requirements: 10.3, 10.4, 10.6, 10.7, 10.12, 10.17, 14.5, 14.8_

  - [ ] 9.5 Wire the Dance_Card into the desk
    - In `SeanceTable.tsx` add the `dance` value to `deskTab`, mount `DanceCard`, hold the Song in `useProject`, connect `songPlayer`, and keep the Session_Tempo field, the Scene tabs and the Section list operable while the Song plays
    - _Requirements: 10.15, 10.16, 13.1_

- [ ] 10. Bounce
  - [ ] 10.1 Implement `audio/bounceSchedule.ts`
    - `src/app/audio/bounceSchedule.ts` (pure): `scheduleScene(scene, bars, tempo)` and `scheduleSong(song, scenes, tempo)` returning `ScheduledEvent[]` with absolute seconds for every synth note, Pad hit and drum hit, plus the total seconds
    - _Requirements: 9.8, 11.6_

  - [ ] 10.2 Write the bounce schedule tests
    - Create `tests/app/audio/bounceSchedule.test.ts`: event times at a known tempo, a Scene repeated to fill a Section and cut at its end, an empty Song or silent Scene gives no events
    - _Requirements: 10.11, 11.10_

  - [ ] 10.3 Extract the stretch fallback helper
    - Create `src/app/engine/voiceFallback.ts` holding the existing try-stretch-else-buffer logic and use it from `tableCore.ts`'s `syncVoice` with no change in live behavior. `bounce.ts` uses the same helper
    - _Requirements: 11.6, 9.7_

  - [ ] 10.4 Implement `engine/offlineDrums.ts`
    - Plain Web Audio drum voices on a `BaseAudioContext` (an oscillator with a pitch sweep for the kick, filtered noise for snare, hat and clap) reading the same Drum_Roll pattern data. It never calls `Tone.setContext`
    - _Requirements: 9.8, 11.6_

  - [ ] 10.5 Implement `engine/bounce.ts`
    - `new OfflineAudioContext(1, length, 48000)`, the `masterChain` settings, lanes through `createBufferVoice` and `voiceFallback` (published WAV stems from the Export_Offer only; never the Reference_Lane or a withheld stem), synth voices through `synthVoices`, pads through `renderSlices`, drums through `offlineDrums`. Refuse before building a context when the length is over 600 s (the message states the length and the limit) and when the Song has no Section or the Scene has no audible content. Render in 1-second chunks with `suspend` and `resume`, report whole-percent progress at least once per second, honor Cancel within 1 s and ship nothing, run `peakGuard` at -1 dBFS, and write the WAV with `writeWav` including `ICMT` (the DAHR credit line and link, then the players when listed). A render failure ships nothing and leaves the Project unchanged
    - _Requirements: 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.16_

  - [ ] 10.6 Implement `bounceFileName.ts`
    - `src/app/screens/SeanceTable/bounceFileName.ts`: build the `FileNameParts` from the record and call `exportFileName(parts, ".wav")` with kind `song` or `scene-<letter>`. Do not edit `fileName.ts`
    - _Requirements: 11.12, 11.17_

  - [ ] 10.7 Write the file name tests
    - Create `tests/app/screens/bounceFileName.test.ts`: the name carries artist, title and year, kind is `song` or `scene-a`, and a Scene name with unsafe characters is cleaned by `exportFileName`
    - _Requirements: 11.12_

  - [ ] 10.8 Implement `bounceDeliver.ts`
    - `src/app/screens/SeanceTable/bounceDeliver.ts`: first read the exports of `src/app/screens/ExportSheet/runExport.ts` and `src/app/lib/exportRun.ts`. Fetch the Provenance_File first through `fetchProvenance`, ship nothing and surface the Export_Sheet's refusal message on a 404, then save the WAV and the provenance text byte for byte through the same save path. If reuse needs a change to those files, add an adapter in this file instead and leave them unchanged
    - _Requirements: 11.3, 11.13, 11.17_

  - [ ] 10.9 Write the delivery tests
    - Create `tests/app/screens/bounceDeliver.test.ts` with fake deps: provenance is requested before any save, a 404 ships nothing and shows the Export_Sheet message, and the provenance text is delivered unchanged
    - _Requirements: 11.3, 11.13_

  - [ ] 10.10 Build the `BounceDialog` component
    - `src/app/screens/SeanceTable/BounceDialog.tsx`: a labelled dialog that first shows the existing `ConfirmUs` (with "our reading of US law, not legal advice") and starts nothing, then a `role="status"` progress in whole percent, announcements at start, every 25 percent and end, a reachable "Cancel", and plain-words refusal and failure messages
    - _Requirements: 11.2, 11.8, 11.9, 11.10, 11.16, 14.6_

  - [ ] 10.11 Write the `BounceDialog` component tests
    - Create `tests/app/components/BounceDialog.test.tsx`: no render or provenance request before the confirmation, progress and milestones announced, Cancel stops and ships nothing, over-10-minute and empty refusals, failure message, and the scanner passes (the dialog has a name)
    - _Requirements: 11.2, 11.8, 11.9, 11.10, 11.16, 14.8_

  - [ ] 10.12 Write the offline parity, peak and click test
    - Create `tests/app/engine/bounce-parity.test.ts` with a stand-in offline context as `pad-render.test.ts` does: render a fixed Scene (a Sampler note, a Theremin note, a Pad hit, a drum bar) through the live scheduling path and the bounce path. Synth and pad channels must differ by less than -60 dBFS RMS after a one-shot master gain alignment, the full mix with drums by less than -50 dBFS RMS. Assert peak above 0.001, peak at or below -1 dBFS after the guard, and no jump above 0.5 between neighbouring samples at any Generated_Engine note start or stop
    - _Requirements: 9.8, 11.7, 17.3_

  - [ ] 10.13 Write the bounce refusal and cancel tests
    - Create `tests/app/engine/bounce.test.ts`: over 600 s refused before a context is built, empty Song and silent Scene refused, Cancel resolves with no file, a render failure ships nothing, only published WAV stems are used, and `ICMT` holds the DAHR credit and link
    - _Requirements: 11.4, 11.8, 11.9, 11.10, 11.11, 11.16_

  - [ ] 10.14 Wire Bounce into the desk
    - Show "Bounce song" in the Dance_Card and "Bounce scene" in the Scene_Strip only when the record's Export_Offer says it is cleared with at least one WAV stem choice. Open `BounceDialog`, build the file name with `bounceFileName`, and deliver with `bounceDeliver`. The Export_Sheet is not changed
    - _Requirements: 11.1, 11.12, 11.13, 11.17_

- [ ] 11. Checkpoint - Core song builder works end to end
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. The other four engines and their Factory_Presets
  - [ ] 12.1 Implement the Music box parameters
    - `src/app/audio/synthParams/musicBox.ts`: FM ratio 0.5 to 8, FM depth 0 to 100 percent, decay 100 to 4000 ms
    - _Requirements: 5.1, 5.5, 5.9_

  - [ ] 12.2 Implement the Parlour organ parameters
    - `src/app/audio/synthParams/parlourOrgan.ts`: 9 drawbars of 0 to 8 each
    - _Requirements: 5.1, 5.6, 5.9_

  - [ ] 12.3 Implement the Ether pad parameters
    - `src/app/audio/synthParams/etherPad.ts`: detune 0 to 50 cents, cutoff 100 to 8000 Hz, sweep rate 0.05 to 2 Hz, attack 3 to 4000 ms
    - _Requirements: 5.1, 5.7, 5.9_

  - [ ] 12.4 Implement the Upright bass parameters
    - `src/app/audio/synthParams/uprightBass.ts`: sub level 0 to 100 percent, pluck cutoff 100 to 4000 Hz, decay 50 to 2000 ms
    - _Requirements: 5.1, 5.8, 5.9_

  - [ ] 12.5 Register the four engines in `paramsFor`
    - In `src/app/audio/synthParams/index.ts` dispatch the four new Engine_Kinds so `paramsFor` no longer refuses any of the six
    - _Requirements: 5.9_

  - [ ] 12.6 Add the Factory_Presets for the four engines
    - In `src/app/audio/factoryPresets.ts` add at least 3 presets for each of Music box, Parlour organ, Ether pad and Upright bass, named in the Look v2 voice
    - _Requirements: 5.3, 15.8_

  - [ ] 12.7 Build the voice nodes for the four engines
    - In `src/app/engine/synthVoices.ts` add Music box (an FM oscillator pair), Parlour organ (9 additive oscillators), Ether pad (2 to 3 detuned saws through a low-pass filter with a slow LFO sweep) and Upright bass (a sub oscillator plus a plucked filtered noise burst), all from `VoiceParams` only, with no sample or fetch
    - _Requirements: 5.1, 5.2, 9.1_

  - [ ] 12.8 Write the engine parameter tests
    - Create `tests/app/audio/synthParams-engines.test.ts`: for each of the four engines `paramsFor` returns only finite numbers for notes 24 to 108 and the ranges are refused rather than clamped. Extend `factoryPresets.test.ts` to check at least 3 presets per engine and every preset valid
    - _Requirements: 5.3, 5.10, 17.1_

  - [ ] 12.9 Extend the `SynthPanel` for the new engines
    - In `SynthPanel.tsx` add labels and units for every control of the four engines (the controls come from `RANGES`), each at least 44 x 44 px, and per-engine glow accents with a text label
    - _Requirements: 5.4, 5.5, 5.6, 5.7, 5.8, 7.2, 15.4_

  - [ ] 12.10 Write the new voice tests
    - Extend `tests/app/engine/synthVoices.test.ts` and `bounce-parity.test.ts` to cover the four engines: no step change at note start or stop, no jump above 0.5 between neighbouring samples, and live and offline parity within the thresholds of task 10.12
    - _Requirements: 9.1, 9.8, 17.3_

- [ ] 13. Web MIDI
  - [ ] 13.1 Implement `engine/midi.ts`
    - Call `navigator.requestMIDIAccess({ sysex: false })` only from the "Connect MIDI" handler and never on mount. Surface note-on with velocity 1 to 127, note-off and device disconnect, and ignore every other message. Take the navigator as an argument for testing
    - _Requirements: 8.7, 8.9, 8.10_

  - [ ] 13.2 Write the MIDI tests
    - Create `tests/app/engine/midi.test.ts` with a fake navigator: no request before the handler runs, sysex is off, an unavailable or refused access reports "MIDI isn't available in this browser", other messages are ignored, and a disconnect releases held notes and reports "MIDI device disconnected"
    - _Requirements: 8.7, 8.8, 8.9, 8.10_

  - [ ] 13.3 Build the `MidiConnect` component
    - `src/app/screens/SeanceTable/MidiConnect.tsx`: a "Connect MIDI" button that is disabled with the message when MIDI is unavailable, notes snapped by `snapToScale` in scale mode, and announcements
    - _Requirements: 8.7, 8.8, 8.9, 8.10, 14.6_

  - [ ] 13.4 Write the `MidiConnect` component test
    - Create `tests/app/components/MidiConnect.test.tsx`: disabled with the message when unavailable, notes snap in scale mode, and the scanner passes
    - _Requirements: 8.8, 8.9, 14.8_

- [ ] 14. Patch file import and export
  - [ ] 14.1 Add patch file functions to `patchSchema.ts`
    - In `src/app/audio/patchSchema.ts` add `exportPatchFile(patches)` (format `gramophantom-patches`, `schemaVersion` 1, no Factory_Presets) and `validatePatchFile(value)` that refuses the whole file for non-JSON, a non-object, the wrong format name, a `schemaVersion` other than 1, a size over 1 MB, or any Patch failing `validatePatch`
    - _Requirements: 7.8, 7.9, 7.10_

  - [ ] 14.2 Add a small JSON download helper
    - Create `src/app/lib/downloadJson.ts` (a Blob and an anchor click) unless an existing helper in `src/app/lib/exportRun.ts` already fits, in which case reuse it unchanged
    - _Requirements: 7.8, 12.9_

  - [ ] 14.3 Write the patch file tests
    - Create `tests/app/audio/patchFile.test.ts`: each refusal reason refuses the whole file and changes nothing, a good file adds its Patches with clashes renamed ` 2` and ` 3`, and export then import returns equivalent Patches
    - _Requirements: 7.8, 7.9, 7.10_

  - [ ] 14.4 Add import and export to the `PatchBar`
    - In `PatchBar.tsx` (and the pass-through props of `SynthPanel.tsx`) add "Export patches" (downloads `gramophantom-patches.json`) and "Import patches", show a refusal in plain words and announce it
    - _Requirements: 7.8, 7.9, 14.6_

  - [ ] 14.5 Extend the `PatchBar` component test
    - Extend `tests/app/components/PatchBar.test.tsx`: export downloads the right name, a refused import shows the message and changes nothing, and the scanner passes
    - _Requirements: 7.8, 7.9, 14.8_

- [ ] 15. Project file import and export
  - [ ] 15.1 Implement `lib/projectFile.ts`
    - `src/app/lib/projectFile.ts`: `exportProjectFile(project, name)` using `exportFileName`-style cleaning for `<name>.gramophantom.json` (call the existing function, do not edit it), and `importProjectFile(text, openRecordId, hasContent)` that validates with `validateProject`, returns a refusal in plain words (naming both ids on a mismatch) or a result that needs confirmation when the open Project has any non-empty Scene, and merges embedded Patches without changing library Patches that exist
    - _Requirements: 12.7, 12.9, 12.10, 12.11, 12.12_

  - [ ] 15.2 Write the project file tests
    - Create `tests/app/lib/projectFile.test.ts`: a refused import throws nothing and returns nothing to apply, the open Project is kept, every refusal in R12.10 is covered, a non-empty open Project needs confirmation, and embedded Patch merging
    - _Requirements: 12.7, 12.10, 12.11, 12.12, 17.4_

  - [ ] 15.3 Build the `ProjectFileBar` component
    - `src/app/screens/SeanceTable/ProjectFileBar.tsx`: "Export project" and "Import project" buttons, the confirm-to-replace dialog, refusal messages announced, and the "Export project still works" message after a failed autosave
    - _Requirements: 12.3, 12.9, 12.10, 12.12, 14.6_

  - [ ] 15.4 Write the `ProjectFileBar` component test
    - Create `tests/app/components/ProjectFileBar.test.tsx`: refused import changes nothing and is announced, replace asks first, a successful import loads the Project, and the scanner passes
    - _Requirements: 12.10, 12.11, 12.12, 14.8_

- [ ] 16. Wiring, phone layout, motion and tokens
  - [ ] 16.1 Wire MIDI, patch import and project files
    - In `SeanceTable.tsx` mount `MidiConnect` and `ProjectFileBar`, pass patch import and export through `SynthPanel`, and load an imported Project through `useProject` only after confirmation, leaving the table whole if an import is refused
    - _Requirements: 7.8, 8.7, 12.9, 12.10, 12.11, 12.12_

  - [ ] 16.2 Phone tabs and desk layout
    - In `SeanceTable.tsx` and its stylesheet: at 768 px and wider show Synths and Dance card as desk panels with no clipping and no horizontal page scroll. Below 768 px extend `deskTab` to four tabs (Pads, Drum roll, Synths, Dance card) with the selected tab reported. Keep the Transport_Bar sticky, and leave at least 8 px above the Mini_Player after the last control
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.6_

  - [ ] 16.3 Melodic_Roll scroll and motion
    - In `MelodicRoll.css`: scroll inside its own container at 360 px with cells of at least 44 x 44 px so the document's scroll width equals its client width, and under `prefers-reduced-motion: reduce` replace the playhead glow with a fade of at most 300 ms or none while the playhead still shows its position
    - _Requirements: 13.4, 14.7, 15.5_

  - [ ] 16.4 Reduced motion for the other new components
    - In the stylesheets of `SceneStrip`, `PadStepRow` and `DanceCard`: under `prefers-reduced-motion: reduce` turn the pending-Scene pulse, the record light pulse and the Section highlight slide into a fade of at most 300 ms or no movement. Use only the existing duration tokens
    - _Requirements: 14.7, 15.5_

  - [ ] 16.5 Update the design language file
    - In `.kiro/steering/design-language.md` name the new motifs (scene strip, dance card, melodic roll, spirit synth panel) using existing tokens only. If any new colour or texture was needed, add its token to `src/app/styles/tokens.css` first with its contrast pairs
    - _Requirements: 15.1, 15.2, 15.4, 15.7_

  - [ ] 16.6 Run the token, colour and contrast tests
    - Run `npx vitest --run tests/app` and fix any new colour literal, spacing, duration or contrast failure in the new stylesheets by using a token. Confirm no font or asset is loaded from outside the App's origin
    - _Requirements: 15.1, 15.2, 15.3, 15.5_

- [ ] 17. Purity sweep and accessibility tests
  - [ ] 17.1 Sweep the purity test list
    - In `tests/app/audio/purity.test.ts` add every pure file created after task 2.22 (`bounceSchedule`, the four new `synthParams/*` files, `factoryPresets`, `patchLibrary`, and `src/app/lib/keyboardNotes.ts`) and confirm it passes
    - _Requirements: 9.6_

  - [ ] 17.2 Write the combined accessibility scan test
    - Create `tests/app/a11y/song-builder.test.tsx` that renders `SceneStrip`, `PadStepRow`, `SynthPanel`, `MelodicRoll`, `DanceCard` and `BounceDialog` and runs `tests/app/a11y/scan.ts` on each (no control without a name, no toggle, tab or checkable cell without a state, no dialog without a name). If a rule is needed, add it to the scanner without removing any. Add no axe dependency
    - _Requirements: 14.1, 14.8_

  - [ ] 17.3 Write the announcements test
    - Create `tests/app/components/announcements.test.tsx`: a Scene change, recording on and off, a Take undone, a Section moved, Bounce start, 25 percent milestones, end or failure, a refused import and a save failure are each announced once, within 1 second, in the Live_Region
    - _Requirements: 14.6_

  - [ ] 17.4 Write the layout tab test
    - Create `tests/app/components/desk-tabs.test.tsx`: below 768 px the desk shows four tabs with the selected one reported, and at 768 px and wider the Synths and Dance card panels are shown together
    - _Requirements: 13.2, 13.3_

- [ ] 18. Browser checks
  - [ ] 18.1 Extend `scripts/check-browser.ts`
    - Using the existing structure and `playwright-core`, make `columbia-14093-d-down-home-blues` at each Viewport_Size on `http://localhost:5173` check: the Scene_Strip shows 8 tabs; selecting Scene B and adding a Synth_Part with a Factory_Preset works; a note is placed on the Melodic_Roll by keyboard; a hit of Pad 1 while recording lands on a Step of the Pad_Step_Row; a Song of 3 Sections plays and highlights each Section in turn; a Bounce of Scene A runs, reaches 100 percent and delivers a WAV whose header says 48000 Hz and 24 bits, with peak at or below -1 dBFS and `ICMT` present; the document's scroll width equals its client width. Make no request to any other host. Write results to `.kiro/specs/song-builder/checks/`
    - _Requirements: 17.5, 17.9_

  - [ ] 18.2 Extend `scripts/look-v2-shots.ts`
    - Save a screenshot of the Scene_Strip with the Synths panel, the Melodic_Roll, the Dance_Card and the Bounce dialog at each Viewport_Size into `.kiro/specs/song-builder/checks/`, with the measurements and pass or fail
    - _Requirements: 17.6, 17.9_

  - [ ] 18.3 Run the browser checks
    - Run `npm run check:browser` from PowerShell without starting a server. If `localhost:5173` is not reachable, write to `.kiro/specs/song-builder/notes.md` that the checks did not run and why, and leave this task open. If a single check cannot run or fails, name that check and the failing measurement in `notes.md` and leave the task open
    - _Requirements: 17.5, 17.7, 17.8_

  - [ ] 18.4 Run the screenshot script
    - Run `npx tsx scripts/look-v2-shots.ts` with the same rules as 18.3 for an unreachable Dev_Server or a failing check, and record the results in `.kiro/specs/song-builder/checks/`
    - _Requirements: 17.6, 17.7, 17.8_

- [ ] 19. Final guard rails
  - [ ] 19.1 Review the added and changed files
    - List the files this spec added or changed with `git status` and `git diff --stat`. Search them for slurs, artist photos, label logos and colour literals outside `src/app/styles/tokens.css`, and for `any`. Fix each finding or record it in `notes.md`
    - _Requirements: 16.7, 16.8_

  - [ ] 19.2 Run the full verification
    - From PowerShell: `git status --short -- src/rights tests/rights` and `git diff --stat -- src/rights tests/rights` must print nothing (R16.1). `git status --short` must show no change to the P10, P12, P13, P20, P21 or P22 test files, `src/app/lib/fileName.ts` or the Export_Sheet offer rules. Confirm no Wrangler config file exists, no commit was made and no deploy or `--remote` command was run. Then run `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses` and confirm all are green. If any command fails, record it in `notes.md` and leave the task open. Ensure all tests pass, ask the user if questions arise
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.9_

## Notes

- No task carries the `*` optional marker: every test in the design is a required task, as in the shop-redesign plan.
- Property numbers: P35 record key, P36 quantise, P37 scene duplicate and clear, P38 scale snap, P39 roll edits, P40 patch validator, P41 song timeline, P42 song position, P43 project round trip, P44 WAV round trip.
- Scope cut order if the schedule slips (most expendable first): the Sampler's glide and its loop start and end points (R4.6, R4.7); then the Parlour organ and Ether pad engines (tasks 12.2, 12.3 and their voices and presets); then Project file import (tasks 15.1 to 15.4, keeping export and autosave); then the single-Scene bounce (the "Bounce scene" control only). Never cut Scenes, Summon, the whole-Song bounce or the provenance delivery.
- Whatever is cut stays out of the code and is recorded in `.kiro/specs/song-builder/notes.md`, so the validators, the schema and the tests never reference a removed feature.
- Decisions carried over from the design: no pad pre-render beyond the existing 250 ms debounce; offline drums use plain Web Audio, not Tone, so a bounce never rebinds Tone's global context; Chromatic off snaps at once and is not covered by the Scene Undo; the key string is sharps only with signed cents.
- Tasks that need the Dev_Server (18.3, 18.4) never start it. They record any miss in `notes.md` and stay open.
- Tasks that need a change in `src/rights/`, `tests/rights/`, P21, P22 or `fileName.ts` stop, stay open and record the blocking criterion (R16.9).
- Checkpoints ensure incremental validation. Property tests validate universal properties, unit tests validate examples and edge cases.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "2.6", "2.7", "2.10", "2.12", "6.4", "10.6"] },
    { "id": 1, "tasks": ["1.4", "1.5", "2.2", "2.3", "2.11", "4.1", "6.1", "6.2", "10.4", "10.7", "10.8"] },
    { "id": 2, "tasks": ["2.4", "2.5", "5.1", "6.3", "6.5", "7.4", "8.1", "10.9"] },
    { "id": 3, "tasks": ["2.8", "2.14", "5.2", "5.3", "6.6", "6.7", "7.1", "7.5", "7.6", "7.7", "7.8", "8.2"] },
    { "id": 4, "tasks": ["2.9", "4.2", "4.4", "5.4", "7.2", "7.3", "7.9", "8.3", "10.1"] },
    { "id": 5, "tasks": ["2.13", "2.15", "2.22", "3.1", "4.3", "4.5", "8.4", "9.1", "9.3", "10.2", "10.3"] },
    { "id": 6, "tasks": ["2.16", "2.17", "2.18", "2.19", "2.20", "2.21", "3.2", "3.3", "9.2", "9.4", "10.5"] },
    { "id": 7, "tasks": ["3.4", "4.6", "10.10", "10.12", "10.13"] },
    { "id": 8, "tasks": ["4.7", "5.5", "10.11"] },
    { "id": 9, "tasks": ["7.10"] },
    { "id": 10, "tasks": ["7.11", "8.5"] },
    { "id": 11, "tasks": ["9.5"] },
    { "id": 12, "tasks": ["10.14"] },
    { "id": 13, "tasks": ["12.1", "12.2", "12.3", "12.4", "13.1", "14.1", "14.2", "15.1"] },
    { "id": 14, "tasks": ["12.5", "12.6", "13.2", "13.3", "14.3", "14.4", "15.2", "15.3", "17.1"] },
    { "id": 15, "tasks": ["12.7", "12.8", "12.9", "13.4", "14.5", "15.4"] },
    { "id": 16, "tasks": ["12.10", "16.1"] },
    { "id": 17, "tasks": ["16.2", "16.3", "16.4", "16.5"] },
    { "id": 18, "tasks": ["16.6", "17.2", "17.3", "17.4"] },
    { "id": 19, "tasks": ["18.1", "18.2"] },
    { "id": 20, "tasks": ["18.3"] },
    { "id": 21, "tasks": ["18.4"] },
    { "id": 22, "tasks": ["19.1"] },
    { "id": 23, "tasks": ["19.2"] }
  ]
}
```
