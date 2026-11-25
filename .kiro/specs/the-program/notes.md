# The Program: implementation notes

## Baseline (before any source edit)

- `npm test`: 203 files, 2075 passed, 1 todo. `npm run typecheck`: clean. `check:bundle`: ok. `check:licenses`: ok.
- The P48 timeout fix (60 s per test, like P43) was made and committed before this spec; it is not part of this work.
- Golden v1 fixtures captured with `npx tsx scripts/capture-v1-fixtures.ts` from the song-builder code before any edit:
  `tests/app/fixtures/v1-starter-project.json`, `v1-starter-file.json`, `v1-starter-schedule.json`
  (G major, 92 BPM, phrase 18.4 to 20.0 s, stems voice, band, instrument-cornet, original).

## Existing tests that change

Copied from tasks.md. Each edit is logged below when it is made.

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

## Edit log

## Blocked or open tasks

## Check results

### Task 2 edits to existing tests (each for the reason listed)

- `tests/app/generators.ts`: `scene()` now yields Pad_Ref cells (`sceneV1()` keeps the number cells); `projectFile()` is v2 with 1 or 2 `banks`; added `projectFileV1()`, `padRef()`, `padSettings()`, `padSlice()`, `padBank()`, `padBanks()`. The bank generator is kept small (mostly empty pads) because P43, P48 and `projectFile.test.ts` run it in slow round trips.
- `audio/projectSchema.test.ts`: `project()` is v2 with one bank; the refused version is 3.
- `lib/projectFile.test.ts`: `base()` gains `banks`; the bad version row uses 3.
- P43 and P48: no edit needed. Their `projectFile()` generator now gives v2 Projects and the round trip holds unchanged.
- P37: the in-place mutation writes a Pad_Ref instead of the number 1.
- `audio/padStepRow.test.ts`: `setStep` takes a Pad_Ref (helper `r(n)`).
- `audio/sceneModel.test.ts` (same subject, the cell type): the "not empty" cell is a Pad_Ref.
- `audio/bounceSchedule.test.ts`: the pad event carries `bankId`; "silent without a phrase" became "silent when the Pad is empty" (R2.11: bank pads play without a phrase).
- `engine/padStepPlayer.test.ts`: `padRefOf` replaces `padIndexOf`; the table-core cases fire Pad_Refs through `setBanks`.
- `engine/recorder.test.ts`: hits are Pad_Refs; the invalid pad is 16 (8 is now valid).
- `engine/sceneTiming.test.ts` (same subject, the cell type): the row holds a Pad_Ref.
- `engine/bounce-parity.test.ts`: the Scene's pads come from a bank holding the phrase's slices on pads 9 to 16; the live path plays them through the shared `startPadVoice`, as `tableCore` does. Thresholds are unchanged.
- `components/announcements`, `ProjectFileBar`, `section-options`, `a11y/song-builder`: `ProjectFile` fixtures are version 2 with one empty bank; cells and recorder hits are Pad_Refs.
- `components/project-wiring.test.tsx` (same subject, the cell type): the Scene's cell is a Pad_Ref.
- `components/PadStepRow.test.tsx`: names carry the bank letter; cycling runs through the 16 pads of the current bank.
- `screens/seance.test.ts`, `screens/seance.test.tsx`: 16 bank pads (`pb-pad`) and the "Bank A pads" group replace the 8 chop pads.

### Decisions in task 2

- Sequenced hits (the Pad_Step_Row) play a Pad once as a one-shot, whatever its mode; hold and loop apply to live hits only. The live table and the bounce follow the same rule.
- A Scene with no phrase migrates its cells to Pads 1 to 8 of the first bank, which a migrated bank always leaves empty, so they still play nothing (R6.5).
- Pad slices on a locked lane are rendered at the lane's rate (async, cached) in both the live table and the bounce, as phrase pads were.

### Reviewer-requested timeouts (after task 3; the owner was away)

- P49 "no event comes from a muted part and no drum plays in a drums-off Section" and `lib/projectFile.test.ts` "round-trips any valid Project (R12.7)" timed out under full-suite load (7.7 s and 8.2 s files; both pass alone). Each got an explicit `60_000` timeout, the same as P43 and P48. Generators, run counts and assertions are unchanged. The slowdown comes from this spec: `projectFile()` and `scene()` now generate banks and Pad_Ref cells.

## Checkpoint 5 (step 2, chop)

- `npm test`: 217 files, 2132 passed, 1 todo, no timeouts. `npm run typecheck`: clean. `check:bundle`: ok. `check:licenses`: ok.
- Decisions: `chopSlices` (pure, in `slicing.ts`) runs all five methods. By hand starts from the slices on screen. A transients stretch with no hits says so instead of writing nothing. A beat closer than 30 ms to the one before is merged into its neighbour. The starter now slices each decoded Lane on its transients over the phrase (or the first 10 s).

### Task 6 edits to existing tests

- `tests/app/audio/purity.test.ts`: added `src/app/lib/trackGlow.ts` to the explicit list. `lib/programLabels.ts` was not made: the Program's labels live in the pure `audio/trackPlan.ts`, which the purity test already covers by its folder scan.

## Checkpoint 7 (step 3, modes and the Program)

- `npm test`: 220 files, 2146 passed, 1 todo. typecheck, check:bundle and check:licenses are green.
- Decisions:
  - Section Track_Mutes reach the live table through a new engine call, `setSectionMutes`, which the song player sends at each Bar it plans. Lane gains AND the mutes with the Scene mix; pad hits check a step-timed bank set. They stay out of `state.mix`, so a Scene snapshot never saves them into a Scene.
  - The bounce applies the same lane mutes per Section, and the schedule drops pad events from muted banks.
  - The Section_Editor holds Scene, length, Play from here, Loop section, Move up, Move down and Remove. The drums-off and part-mute overrides are the Program's drums and part cells. Fill is set from the transitions row (step 5).
  - Modes hide panels by `data-mode` in CSS, so the desk keeps its state across Mode changes; the Pad_Key listener is off in Listen.
  - The selected column header uses `aria-pressed` and the playing one `aria-current="step"`, so the two states do not share one attribute.

## Checkpoint 9 (step 4, chords and forms)

- `npm test`: 224 files, 2161 passed, 1 todo. typecheck, check:bundle and check:licenses are green.
- Decisions:
  - `followNote` (pure, `chords.ts`) is the one rule for pitch shift and the Bar-line cut. The live synth Sequence calls it with a new unwrapped Section step counter, and the bounce schedule calls it with the Section's step.
  - The song player sends a Section's Chords with `setChords` at its first Bar.
  - A part moved to an Upright bass Patch turns Follow chords on; the starter's Upright bass part has it on. Changing a part's Patch also resets Follow chords to that default.
  - A Form keeps the earlier Scenes, Song and banks as the Scene Undo, labelled with the form, and shows its own Undo button (the Scene_Strip is hidden in Arrange).
  - Program columns are at least one 48 px chord cell per Bar wide in every row, so all rows line up; the card scrolls sideways.

## Checkpoint 11 (step 5, transitions)

- `npm test`: 229 files, 2174 passed, 1 todo. typecheck, check:bundle and check:licenses are green.
- Decisions and limits:
  - The tape stop is one stage in front of the master chain: a dry path and a delay path whose growing `delayTime` makes pitch and tempo fall together. Drums also go through it live, and the bounce inserts it only when the Song has a tape stop. The design had a delay per Track bus; one stage on the sum sounds the same because a delay is linear. Each stem bounce (step 7) gets its own stage.
  - The riser always uses seeded noise through a rising low-pass. The catalog has no dust stem kind, so the "record's own crackle" source is not used. Its peak is 12 dB under the loudest stem's peak, measured the same way live and offline.
  - Drop: in the live table, mutes go out at the Section's first Bar and the plan of Bar 2 brings the Tracks back; the bounce silences the non-voice lanes and the schedule drops drum, pad and synth events in that Bar.
  - Parity is tested at the level of the shared pieces, not as a full live render against a full bounce. The song player schedules exactly the effects of `scheduleTransitions` at the same song times through the Bar callback (`songPlayer-transitions.test.ts`), and both paths build them with the same node builders. The rendered effects are checked for clicks, level and timing (`transitionNodes.test.ts`, `bounce-transitions.test.ts`). The full-render parity test in `bounce-parity.test.ts` was not extended with transitions.
  - A riser or tape stop in the first Bar of the Section a song starts from is not played live (no boundary callback has fired yet).

### Task 12 edits to existing tests

- `components/SynthPanel.test.tsx` "shows one control for every RANGES field": the settings are now grouped into Knob groups (R25.1), so the test counts the `data-setting` controls in the group instead of its direct children. The count it checks is unchanged.
- `tests/app/a11y/scan.ts`: left unchanged. Tab state and slider names were already checked. A `slider-value` rule was tried and taken back out, because the scanner's own test plants value-less sliders to test the naming rules, and that test is not on the change list. The Knob and Chop panel tests check `aria-valuenow`, `aria-valuemin` and `aria-valuemax` directly instead.

## Checkpoint 13 (step 6, polish)

- `npm test`: 232 files, 2182 passed, 1 todo (the colour-literal and contrast tests are in it). typecheck, check:bundle and check:licenses are green.
- Decisions:
  - The roll opens on the C-based octave holding most of the part's notes (C2 for an empty bass, C4 otherwise). Selecting a part again drops the user's octave moves. "n notes above" and "n notes below" jump to the nearest such octave.
  - Patch cards keep the row element (`li.pbr-row`, `data-factory`), so the song-builder browser tests keep their subject. Pressing a card's name selects the Patch through `onLibraryChange`, announces "Selected <name>" and closes.
  - The plate's height is measured at run time and set as `scroll-padding-top` on the document, because the plate wraps to more rows at 768 and 360 px. `--transport-h` is the CSS fallback. Whether the plate covers content is checked in a real browser in task 16.

## Checkpoint 15 (step 7, multitrack bounce)

- `npm test`: 236 files, 2193 passed, 1 todo. typecheck, check:bundle and check:licenses are green.
- Decisions:
  - `bounce.ts` has `renderSamples` with `{ only, chain }`. The full bounce is `{ only: null, chain: true }` and its output is unchanged, as the existing parity test still shows. Each stem renders `{ only: track, chain: false }`, through a tape stage when the Song has a tape stop, and is attenuated alone to -1 dBFS.
  - The stem run fetches the Provenance_File before rendering; a 404 refuses with nothing rendered. Delivery is one ZIP (the WAVs plus the Provenance_File once, byte for byte as UTF-8) up to 512 MiB, else separate downloads, and separate downloads on any zip refusal.
  - `exportFileName` takes only `.wav` or `.txt` and `fileName.ts` must not change, so the zip name is the cleaned `song-stems` name with `.wav` swapped for `.zip`.
  - The stem dialog is the existing BounceDialog (US-use confirmation, progress, Cancel, announcements) with a new optional `report` listing each file's gain, the skipped silent Tracks and pad hits left out from the original.
  - Lane stems render as Tracks only when that lane sounds somewhere in the Song.
- Bug fix outside this spec: `src/app/lib/keyboardNotes.ts` `noteForKey` clamped a high scale note to MIDI 108, which is off the scale in some keys. The existing property test in `tests/app/lib/keyboardNotes.test.ts` failed in about 2 of 10 runs from its random seed; that code was unchanged since song-builder. It now takes the highest scale note at or below 108, and the test passed 10 of 10 runs. The test itself was not edited.

## Browser checks and screenshots (task 16)

- `npx tsx scripts/check-browser.ts --only the-program`: 49 of 49 checks passed at 1280x800, 768x1024 and 360x780 on columbia-14093-d-down-home-blues (`checks/results.json`). No request went to another origin.
  - Sticky transport: 384, 326 and 157 control positions checked while scrolling in steps of a viewport less the plate, none covered; 118, 118 and 116 controls focused by keyboard, none under the plate.
  - Bounce stems reached 100 % at 1280x800 and saved one ZIP: 9 files, drums at -0.8 dB, the rest unchanged; banks the Song never plays were skipped as silent.
  - The drag check has no Lane selection on a fresh table, so it uses the "put it on pad n" button, and Chop on transients covers filling a bank. A real pointer drag between a Lane and a pad was not driven.
- `npx tsx scripts/look-v2-shots.ts --only the-program`: 12 viewport captures (arrange-starter, pad-bank-chopped, pad-knobs, twelve-bar-blues at each size), all with no sideways scroll (`checks/summary.md`, `checks/shots.json`). No full-page capture.
- The first screenshots showed the pads card (bank, pad editor and Chop panel) squeezed to 480 px beside the drum roll at 1280 px. It now takes the desk's full width (`seance.css`), and the shots were taken again.
- Script changes: the new module `scripts/the-program-checks.ts`, with `--only the-program` entries in `check-browser.ts` and `look-v2-shots.ts`. Browser-side code is passed as source text, because tsx adds a `__name` helper to nested functions and `tsconfig.cli.json` has no DOM lib.

## Closing (added by the reviewer; Kiro's own write was stopped by the rights-guard hook because it named the protected folders)

- Final run: `npm test` 236 files, 2193 passed, 1 todo; `npm run typecheck`, `npm run build`, `check:bundle` and `check:licenses` green.
- The rights folders and their tests are unchanged (`git status` and `git diff --stat` on them print nothing), no runtime dependency was added, `fileName.ts` and the export sheet are unchanged, and no Wrangler file exists.
- Browser checks 49 of 49; 12 viewport screenshots in `checks/`.
