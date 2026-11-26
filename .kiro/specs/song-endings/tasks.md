# Implementation Plan: Song Endings

## Overview

The plan runs in this order: a before first-load baseline, the pure `songEnds.ts` and its tests, schema version 5 and its migration, Starter takes, the `warp` parameter on `scheduleSong` and transitions, Bounce and Stem_Bounce, `setBarWarp` in `tableCore.ts` and the Song_Player, the Program view controls and tokens, the Bounce dialog text, static scans, property tests P120 to P129, the foreground checks, the browser checks, and `notes.md` with the final tick. Pure code goes under `src/app/audio/`, engine code under `src/app/engine/`, screen code under `src/app/screens/SeanceTable/`. TypeScript strict mode, no `any`. Property tests are `tests/app/P<N>-<slug>.property.test.ts`, each with at least 100 cases, with shared generators in one file under `tests/app/`.

The user wants every task run in order without stopping. No test sub-task is optional, so no sub-task carries the `*` postfix.

## Standing rules for every task

- Run commands in PowerShell 7 only, one command per line, in the foreground, one build at a time. No `Start-Process`, no `Start-Sleep`, no log file written into the repository. Scratch files go in `%TEMP%`, never in `tests/`.
- The Dev_Server on `http://localhost:5173` is started by the owner. No task starts it. If a browser script cannot reach it within 5 seconds, stop the browser checks, leave the task open, record it in `notes.md`, and ask the owner. Exception: task 0.1 does not stop. If the Dev_Server is unreachable there, record that in `notes.md` and continue with task 1.1.
- Run tests once with `npx vitest --run <path>`, never in watch mode. Typecheck with `npm run typecheck`.
- Nothing under `src/rights/` or `tests/rights/` is edited or added. If a test would need a file in `tests/rights/`, stop and ask the owner. `songEnds.ts` imports nothing outside `src/app/audio/`, and no Ends_Module file imports from `src/rights/`.
- No new dependency and no new devDependency in `package.json`. No `cf deploy`, nothing `--remote`, no `cloudflare.config.ts` change.
- No git commit and nothing staged. The owner commits after review.
- The Frozen_Reference, `frozen-manifest.json`, `bounce-goldens.json` and every file under `tests/app/engine/frozen/` are never edited. `tests/app/fixtures/starter-take1-golden.json` and P89 are never edited.
- Colours, sizes, spaces and durations come from `src/app/styles/tokens.css` only. If a width or height token is missing, add it there first as a multiple of 8 px, and change no existing token.
- Never weaken an existing assertion. Edit an existing test only where this spec changes its subject (for example the schema version number), and record the edit in `notes.md` first.
- No slurs, artist photos, label logos or performer names anywhere, including test data, names, comments and messages.
- No sub-agent of the kirocrew family is used for any task.
- If a task would break one of these rules, leave it open and record the task and the rule in `notes.md`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["1.1"] },
    { "id": 2, "tasks": ["1.2"] },
    { "id": 3, "tasks": ["1.3"] },
    { "id": 4, "tasks": ["2.1"] },
    { "id": 5, "tasks": ["2.2"] },
    { "id": 6, "tasks": ["3.1"] },
    { "id": 7, "tasks": ["3.2"] },
    { "id": 8, "tasks": ["4.1"] },
    { "id": 9, "tasks": ["4.2"] },
    { "id": 10, "tasks": ["5.1"] },
    { "id": 11, "tasks": ["5.2"] },
    { "id": 12, "tasks": ["6.1"] },
    { "id": 13, "tasks": ["6.2"] },
    { "id": 14, "tasks": ["6.3"] },
    { "id": 15, "tasks": ["7.1"] },
    { "id": 16, "tasks": ["7.2"] },
    { "id": 17, "tasks": ["7.3"] },
    { "id": 18, "tasks": ["8.1"] },
    { "id": 19, "tasks": ["8.2"] },
    { "id": 20, "tasks": ["9.1"] },
    { "id": 21, "tasks": ["10.1"] },
    { "id": 22, "tasks": ["10.2"] },
    { "id": 23, "tasks": ["10.3"] },
    { "id": 24, "tasks": ["10.4"] },
    { "id": 25, "tasks": ["10.5"] },
    { "id": 26, "tasks": ["10.6"] },
    { "id": 27, "tasks": ["10.7"] },
    { "id": 28, "tasks": ["10.8"] },
    { "id": 29, "tasks": ["10.9"] },
    { "id": 30, "tasks": ["10.10"] },
    { "id": 31, "tasks": ["11.1"] },
    { "id": 32, "tasks": ["11.2"] },
    { "id": 33, "tasks": ["11.3"] },
    { "id": 34, "tasks": ["11.4"] },
    { "id": 35, "tasks": ["11.5"] },
    { "id": 36, "tasks": ["12.1"] },
    { "id": 37, "tasks": ["12.2"] },
    { "id": 38, "tasks": ["12.3"] },
    { "id": 39, "tasks": ["12.4"] },
    { "id": 40, "tasks": ["12.5"] },
    { "id": 41, "tasks": ["12.6"] },
    { "id": 42, "tasks": ["12.7"] },
    { "id": 43, "tasks": ["12.8"] },
    { "id": 44, "tasks": ["12.9"] },
    { "id": 45, "tasks": ["12.10"] },
    { "id": 46, "tasks": ["13.1"] }
  ]
}
```

## Tasks

- [x] 0. Baseline
  - [x] 0.1 Capture the before first-load numbers
    - Before any code change, run `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/song-endings/checks/first-load-check`. Run `npm run build` first only if the built assets are missing.
    - Keep the output in `.kiro/specs/song-endings/checks/first-load-check/`.
    - If the Dev_Server on `http://localhost:5173` is unreachable, record that in `notes.md` (create it if absent) and continue without stopping.
    - _Requirements: 17.3, 19.11_

- [x] 1. The pure Ends module
  - [x] 1.1 Implement `src/app/audio/songEnds.ts` and lift `melodyPartIndex`
    - Define the `Intro`, `Ending`, `Ends`, `DEFAULT_ENDS`, `Curve`, `EndsEvent` and `EndsPlan` types and the range constants and defaults of Requirement 1 (Count-in 1 Bar of sticks, Pickup 2 beats, Fade in 2 Bars, Hold 2 beats with cymbal, Ritardando 2 Bars to 80 percent, Fade 4 Bars).
    - Implement `planEnds(song, tempo, ends, melody, key)` as a pure total function: no clock, no `Math.random`, no I/O. It returns Lead_Time, Tail_Time, `warp`, `unwarp`, the Gain_Curve, the Ends_Events and the total length. Default_Ends fall out of every `none` branch with `warp` as the identity, Gain_Curve of 1, no events and zero Lead_Time and Tail_Time.
    - Ritardando: a linear tempo ramp over the last Bars, with closed-form `warp` and `unwarp`, not clamped to 60 to 180, and spans clamped to the Song's total Bars. Hold: held last Chord on every Synth_Part of the last Scene, cymbal or roll end, cymbal alone when the Scene has no Synth_Part. Cold: one Band_Hit and one beat of Tail_Time. Fade and Fade in: smooth Gain_Curves with exact 0 and 1 end points and no step over 0.05 at 10 ms. Count-in: ticks with accented beat one at the Song tempo. Pickup: notes from the Melody_Part's first notes, kept in the Key_Set, moved by octaves into `MELODY_RANGE`, treated as `none` when no pitch is in key or no Melody_Part exists. A stored `roll` Hold_End becomes `cymbal` when the last Scene has no Synth_Part.
    - Export `endsSummary(ends, tempo)` for the one-line text and the added seconds, `validateEnds` that refuses out-of-range values instead of clamping, and the offered-choice predicates the controls use.
    - Move `melodyPartIndex` to `src/app/audio/sceneModel.ts` as an exported function, and make `variation.ts` import it instead of keeping a private copy. Change no behaviour there.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.7, 4.1, 4.2, 4.3, 4.6, 5.1, 5.3, 5.4, 6.1, 6.2, 6.3, 6.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 8.1, 8.2, 8.3, 8.4, 8.5, 9.2, 11.1, 15.1, 15.2, 15.3, 15.5_

  - [x] 1.2 Write the shared generators
    - Create one generator file under `tests/app/` (for example `tests/app/ends-generators.ts`) with generators for Songs, Melody_Parts, keys (including none), tempos 60 to 180, Intros, Endings and Ends inside the ranges of Requirement 1, plus a separate generator of damaged Ends values for P127.
    - _Requirements: 18.2_

  - [x] 1.3 Write unit tests for `songEnds.ts`
    - Create `tests/app/songEnds.test.ts`. Cover each Intro and Ending kind with a worked example (Lead_Time and Tail_Time seconds at a known tempo, the Tempo_Curve end points, the Gain_Curve end points, the held Chord pitches, the Band_Hit, the Pickup pitches), the span clamp on a one-Bar Song, the `pickup` and `roll` fallbacks, `endsSummary` text such as "Count-in, 2 bars, woodblock" and "adds 4.0 s", and `validateEnds` refusing out-of-range and non-integer values.
    - Run `npx vitest --run tests/app/songEnds.test.ts`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 2.1, 2.6, 3.2, 4.2, 5.4, 6.1, 7.4, 8.2, 13.4_

- [x] 2. Schema version 5 and migration
  - [x] 2.1 Raise the Project schema to version 5
    - In `projectSchema.ts`, set `PROJECT_SCHEMA_VERSION` to 5, rename the current type to `ProjectFileV4`, and add `intro` and `ending` to the new `ProjectFile`. Accept versions 1 to 5 in `validateProject`, return a version 5 Project, migrate versions 1 to 4 with `none` and `none` and every other field unchanged, and refuse a bad Ends field with `field-out-of-range`, leaving the Active_Song unchanged.
    - Add the two fields to `serializeProject` without reordering any existing key, and to `initialProject` in `projectState.ts`. Wire `useScenes.ts` and the Project load and switch paths so the Ends travel with the Active_Song, save through the same path as any other Song edit, are announced through the Live_Region (for example "Ending: Hold, 2 beats"), and load with Default_Ends for a Shelf_Song stored before this spec. Leave the Shelf_Index schema untouched.
    - Check the Project stays within `MAX_PROJECT_BYTES` with the largest Ends.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10_

  - [x] 2.2 Write unit tests for the schema and the Ends state
    - Update the existing tests whose subject is the version number, recording each edit in `notes.md` first. Add tests for the migration of each version 1 to 4 fixture, each damaged field refused with `field-out-of-range`, the round trip, a pre-spec Shelf_Song loading with Default_Ends, the Live_Region message, and the size bound.
    - Run `npx vitest --run` on the changed schema and state test files.
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

- [ ] 3. Starter takes choose an Intro and an Ending
  - [ ] 3.1 Extend `starter.ts` and `starterTake.ts`
    - Give `Starter` optional `intro` and `ending` fields present only for Take_Number 2 and up, so Take 1 serializes byte for byte as the Legacy_Starter does. Add the pure tables keyed by Starter_Form and Take_Number: blues picks from hold, hold-ritardando and cold, with hold or hold-ritardando on at least half of Takes 2 to 9; aaba picks from ritardando, hold-ritardando and hold, with ritardando or hold-ritardando on at least half; verse-chorus picks from fade, cold and ritardando. Intros come from none, count-in and pickup, plus fade-in for verse-chorus only, and `pickup` becomes `count-in` when there is no Melody_Part. Use the existing deterministic walk, draw nothing earlier in the PRNG order, and across Takes 2 to 9 of each form produce at least 2 different Endings and 2 different Intros.
    - For a `hold` or `hold-ritardando` Ending, set the last Bar of the last Section to the chord of degree 1, and change no other Bar, Scene, Patch, Pad_Bank or Section.
    - Write the Take's Ends into the Shelf_Song's Project_File when a Take is written to the Song_Shelf, and keep every Take's Bounce under the limit at tempos 60 to 180.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 14.12, 14.13_

  - [ ] 3.2 Write unit tests for the take tables
    - Create `tests/app/starterEnds.test.ts` with the table for each form across Takes 2 to 9, the Take 1 and invalid-Take no-field case, the tonic last Chord, the `pickup` to `count-in` replacement, and the bounce-limit bound at 60 and 180.
    - Run it together with `npx vitest --run tests/app/starter-take1-golden.test.ts` (or this repository's equivalent golden test) to confirm the golden still passes unedited.
    - _Requirements: 14.1, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.13_

- [ ] 4. Warp in `scheduleSong` and transitions
  - [ ] 4.1 Add the optional `warp` parameter
    - In `bounceSchedule.ts` (`scheduleSong`) and `transitions.ts` (`scheduleTransitions`), add an optional `warp` and pass every event time through it only when it is defined. A caller that passes none must produce the identical object graph as today. Place Section-override Transitions in the last Bars on the Tempo_Curve's beats.
    - _Requirements: 3.4, 3.8, 9.1, 11.5_

  - [ ] 4.2 Write unit tests for the warp
    - Add tests that `scheduleSong` and `scheduleTransitions` without `warp` equal the previous output event for event, and that with a Ritardando `warp` the Bar times, a riser in the last Bars and a tape stop land on the curve's beats.
    - Run `npx vitest --run` on the changed schedule and transition test files.
    - _Requirements: 3.4, 3.8, 11.5_

- [ ] 5. Bounce and Stem_Bounce
  - [ ] 5.1 Read the plan in `bounce.ts` and `stemBounce.ts`
    - Add optional `ends` to `BounceInput` (absent means Default_Ends). Call `planEnds` once, pass its `warp` into the schedule, shift events by the Lead_Time, append the Ends_Events as ordinary drum and synth events, and render `Math.ceil(total seconds * BOUNCE_SAMPLE_RATE)` samples. Count the Lead_Time and Tail_Time in `bounceLimit`, and let the Bounce dialog refuse a render over 600 seconds.
    - Build the master Gain_Curve node only when the curve is not constantly 1 and only on the master chain, so the Default_Ends graph gains no node. Never apply it to a stem file. Give every stem file the full length. Land each Ends_Event in the stem file of the Track that makes it (drums, the Melody_Part's `part:<index>`, every `part:<i>` of the last Scene for the held Chord, the roll end and the Band_Hit's Chord). A Scene Bounce ignores the Ends. Leave the Provenance_File byte for byte unchanged and leave `wavOf`, `peakGuard` and the INFO fields alone.
    - Put the shared `playEndsEvents` helper (parameterised over `noteOn`, `noteOff` and `hitDrum`) in `src/app/engine/` so the Bounce and the Song_Player share it.
    - _Requirements: 2.2, 4.4, 4.5, 5.2, 6.4, 7.7, 9.1, 9.3, 9.4, 9.12, 10.1, 10.2, 10.3, 10.5, 10.6, 10.8, 11.2, 11.3, 11.4, 15.4_

  - [ ] 5.2 Write unit tests for the offline render
    - Create `tests/app/engine/bounce-ends.test.ts` on the stand-in contexts the existing Engine tests use, with no real `AudioContext`. Include the Live_Render parity test of Requirement 9.7 with one case each for Count-in, Pickup, Hold, Ritardando, Hold and Ritardando, Fade, Fade in and Cold, the "Ends_Events left out differs by more than -60 dBFS" check, stem file lengths equal to the Bounce, the Gain_Curve missing from stems, the same skipped Tracks as Default_Ends, the Provenance_File equal to the default, a Scene Bounce unchanged, and the limit refusal with the length including Intro and Ending.
    - Run `npx vitest --run tests/app/engine/bounce-ends.test.ts` and `npx vitest --run tests/app/engine/frozen-reference.test.ts` (or this repository's equivalent Frozen_Reference test), which must pass unedited.
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.7, 9.12, 10.2, 10.3, 10.5, 10.6, 10.8, 11.2, 11.3, 11.4, 18.3, 18.5_

- [ ] 6. Table core and Song_Player
  - [ ] 6.1 Add `setBarWarp` to `tableCore.ts`
    - Add an optional `setBarWarp(unwarp: ((s: number) => number) | null): void` to `TableEngine`. It retimes only the next Bar boundary through `unwarp` and never writes `tempo` or `transport.bpm`. With `null`, the existing `240 / tempo` boundary math runs verbatim.
    - _Requirements: 3.5, 3.6, 3.7, 11.5_

  - [ ] 6.2 Play the plan in `songPlayer.ts`
    - Give `createSongPlayer` the `getEnds`, `getMelody` and `tempo` dependencies. `playSong(0)` plans with the Ends, plays the Lead_Time events first with no Section Track sounding, and starts the Sections after the Lead_Time. `playSong` from a later Section and "Loop section" plan with `DEFAULT_ENDS`. At the end of the last Bar, play the Tail_Time events and stop after the Tail_Time. Call `setBarWarp` with the plan's `unwarp` only for Ritardando plans. Stopping during the Lead_Time or the Tail_Time silences every Ends_Event at once. Add the additive `phase: "lead" | "sections" | "tail" | null` field to the player state, defaulting to `null`, and create no new node when the Ends are Default_Ends.
    - _Requirements: 2.2, 3.5, 3.6, 3.8, 5.2, 6.4, 6.5, 7.7, 9.1, 9.8, 9.9, 9.10, 9.11, 11.5, 13.5_

  - [ ] 6.3 Write unit tests for the player and the table core
    - Extend `tests/app/engine/` tests for `tableCore.ts` and `songPlayer.ts` with: no `setBarWarp` effect when `null`, the display tempo untouched during a Ritardando, the Lead_Time then Sections then Tail_Time phase order, no Intro from a later Section or a loop, the Ending after the last Bar, stop during Intro and Tail silencing every event, and today's schedule and Bar callbacks with Default_Ends.
    - Run `npx vitest --run` on the changed engine test files.
    - _Requirements: 3.5, 3.6, 9.8, 9.9, 9.10, 9.11, 11.5_

- [ ] 7. Program view controls and tokens
  - [ ] 7.1 Add any missing tokens
    - In `src/app/styles/tokens.css`, add only the width and height tokens the Intro and Ending cells need (for example a fixed cell width) as multiples of 8 px, with the contrast pair for any new colour pairing in the existing contrast test. Change no existing token and add no colour literal anywhere else.
    - _Requirements: 16.1, 16.2, 16.8_

  - [ ] 7.2 Build `EndsControls.tsx` and wire `Program.tsx`
    - Create `src/app/screens/SeanceTable/EndsControls.tsx`, imported only from `Program.tsx` so it stays in the Seance_Chunk. Add an "Intro" cell before the first Section column and an "Ending" cell after the last, inside the grid's own horizontal scroll with the label column kept in view and a reserved width, ellipsis overflow and the full text in the accessible name.
    - Offer None, Count-in, Pickup and Fade in, and None, Hold, Ritardando, Hold and Ritardando, Fade and Cold. Show the parameter controls of the chosen kind with the Requirement 1 ranges and labels such as "Hold length, beats", "End tempo, percent", "Fade length, bars", "Count-in bars", "Count-in sound" and "Pickup length, beats". Show the summary text and the added seconds from `endsSummary`. Disable every control with a reason in text while the Song has no Section, and show unavailable choices (no `pickup` without a Melody_Part, no `roll` without a Synth_Part in the last Scene) disabled with the reason, not hidden.
    - Name each control and its value to a screen reader, report pressed or selected state in text and ARIA, keep focus on the control after a change, make every control at least 44 by 44 px and keyboard operable with the brass focus outline, play no sound and start no audio context, light the Intro cell and the Ending cell from the player `phase` with colour and text only under `prefers-reduced-motion`, and move no other element when the Ends change.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 16.1, 16.3, 16.4, 16.5, 16.6, 16.7, 16.9, 17.1, 17.5, 17.6_

  - [ ] 7.3 Write component tests for the controls
    - Create `tests/app/screens/EndsControls.test.tsx` covering the offered kinds, the parameter controls per kind, the summary text, the disabled states and their reasons, the accessible names, focus kept after a change, the 44 px touch size, the playing-cell lighting from `phase`, no audio context created, and no colour literal in the new component or stylesheet. Extend the contrast test for any new token pair.
    - Run `npx vitest --run` on the new and changed test files.
    - _Requirements: 13.2, 13.3, 13.4, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 16.1, 16.3_

- [ ] 8. Bounce dialog text
  - [ ] 8.1 State the Ends in the Bounce dialog
    - In the Bounce dialog, show the length including the Intro and the Ending, name the Intro and the Ending included, refuse a render over 600 seconds with the length and the limit, and when a Fade or Fade in is set say that the fade is in the full mix and not in the stems. Use the plain words of Requirement 16.9 and no new rights wording.
    - _Requirements: 9.5, 9.6, 10.4, 16.9_

  - [ ] 8.2 Write tests for the dialog text
    - Add tests for the length text, the named Intro and Ending, the over-limit refusal text and the fade note, in the existing Bounce dialog test file or a new one beside it. Run `npx vitest --run` on that file.
    - _Requirements: 9.5, 9.6, 10.4_

- [ ] 9. Static scans
  - [ ] 9.1 Write the static scan tests
    - Create `tests/app/ends-static.test.ts` that checks: no Ends_Module file imports from `src/rights/`; `songEnds.ts` imports nothing outside `src/app/audio/`; no stylesheet or component outside `tokens.css` holds a colour literal; the entry chunk's static import graph reaches no Ends_Module code; `package.json` dependencies and devDependencies are unchanged from the `git` HEAD copy; no slur, artist photo reference or label logo reference appears in the Ends_Module files. Scratch files go in `%TEMP%`.
    - Run `npx vitest --run tests/app/ends-static.test.ts`, then `git status --porcelain -- tests/rights src/rights`, which must print nothing.
    - _Requirements: 15.5, 15.6, 17.1, 17.4, 18.4, 18.6_

- [ ] 10. Property tests P120 to P129
  - [ ] 10.1 Write property test P120
    - **Property 120: Default plan equals today's schedule** — `tests/app/P120-default-plan-schedule.property.test.ts`. For all Songs, scenes, tempos and banks, the Default_Ends plan has no Lead_Time, no Tail_Time, a Gain_Curve of 1 and a constant Tempo_Curve, and the live schedule equals `scheduleSong`'s output event for event.
    - **Validates: Requirements 11.1, 11.5, 18.1**

  - [ ] 10.2 Write property test P121
    - **Property 121: Ritardando tempo curve** — `tests/app/P121-ritardando-tempo-curve.property.test.ts`. For all Songs, tempos 60 to 180, Ritardando_Bars 1 to 4 and End_Percent 50 to 95, the Tempo_Curve is non-increasing, starts at the Song tempo, ends at the chosen end tempo and meets the smoothness bound of Requirement 3.3.
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.7, 18.1**

  - [ ] 10.3 Write property test P122
    - **Property 122: Fade gains** — `tests/app/P122-fade-gains.property.test.ts`. For all Songs, Fade_Bars 2 to 8 and Fade_In_Bars 1 to 4, the fade-out curve is non-increasing from 1 to exactly 0, the fade-in curve is non-decreasing from exactly 0 to 1, and no step exceeds the bound of Requirement 4.6.
    - **Validates: Requirements 4.1, 4.2, 4.6, 8.1, 8.2, 8.5, 18.1**

  - [ ] 10.4 Write property test P123
    - **Property 123: Total length** — `tests/app/P123-total-length.property.test.ts`. For all Songs, tempos and Ends, the total length equals the Lead_Time plus the Song's seconds along the Tempo_Curve plus the Tail_Time, and the rendered Bounce length in samples matches Requirement 9.3.
    - **Validates: Requirements 9.2, 9.3, 14.13, 18.1**

  - [ ] 10.5 Write property test P124
    - **Property 124: Pickup** — `tests/app/P124-pickup.property.test.ts`. For all Melody_Parts, keys (including none) and Pickup_Beats 1 to 3, every Pickup_Note is in the Key_Set, inside `MELODY_RANGE`, inside the Lead_Time and made from a pitch of the Melody_Part's first notes.
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.5, 18.1**

  - [ ] 10.6 Write property test P125
    - **Property 125: Takes are deterministic** — `tests/app/P125-takes-deterministic.property.test.ts`. For all Starter inputs and Take_Numbers, two calls to `buildStarter` with deep-cloned equal inputs give equal serializations, including the Intro and the Ending, and the choices follow Requirement 14's table.
    - **Validates: Requirements 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.10, 18.1**

  - [ ] 10.7 Write property test P126
    - **Property 126: Take 1 is unchanged** — `tests/app/P126-take1-unchanged.property.test.ts`. For all Starter inputs, `buildStarter` with Take_Number 1 or none serializes byte for byte like the Legacy_Starter, and `starter-take1-golden.json` still matches. P89 stays green and unedited.
    - **Validates: Requirements 14.1, 18.1**

  - [ ] 10.8 Write property test P127
    - **Property 127: Storage and migration** — `tests/app/P127-storage-migration.property.test.ts`. For all valid Projects of versions 1 to 5, validating returns a version 5 Project; versions 1 to 4 get `none` and `none` with every other field equal; serializing and validating a version 5 Project returns an equal Project; damaged Ends fields are refused with `field-out-of-range`.
    - **Validates: Requirements 12.3, 12.4, 12.5, 12.6, 18.1**

  - [ ] 10.9 Write property test P128
    - **Property 128: Stems line up** — `tests/app/P128-stems-line-up.property.test.ts`. For all Songs and Ends, every stem file has the length in samples of the Bounce, the Gain_Curve is not applied to any stem file, and the sum of the stems equals the Bounce within P105's tolerance when the Gain_Curve is 1.
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.7, 18.1**

  - [ ] 10.10 Write property test P129
    - **Property 129: Default_Ends equals the Frozen_Reference** — `tests/app/P129-default-ends-frozen.property.test.ts`. For all generated Projects and Songs on the fixtures, the Bounce, each Stem_Bounce file and each Scene Bounce with the Default_Ends equal the Frozen_Reference's byte for byte, and so do those after the Ends are set and set back. A failure reports the file, the first differing byte offset and the Project.
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.6, 11.7, 11.8, 18.1**

- [ ] 11. Foreground checks
  - [ ] 11.1 Run `npm run typecheck`
    - Run it alone. It must exit 0. On a non-zero exit, record the command and output in `notes.md`, fix the cause, and re-run it and every later check in this task group.
    - _Requirements: 19.1, 19.2_

  - [ ] 11.2 Run `npm test`
    - Run it alone. It must exit 0, including P89 and the Frozen_Reference tests unedited. On a non-zero exit, record it in `notes.md`, fix the cause, and re-run it and every later check in this task group.
    - _Requirements: 19.1, 19.2_

  - [ ] 11.3 Run `npm run build`
    - Run it alone, one build at a time. It must exit 0. On a non-zero exit, record it in `notes.md`, fix the cause, and re-run it and every later check in this task group.
    - _Requirements: 19.1, 19.2_

  - [ ] 11.4 Run `npm run check:bundle`
    - Run it alone. It must exit 0 against Entry_Budget values unchanged from before this feature. On a non-zero exit, record it in `notes.md`, fix the cause, and re-run it and the next check.
    - _Requirements: 17.1, 17.2, 19.1, 19.2_

  - [ ] 11.5 Run `npm run check:licenses`
    - Run it alone. It must exit 0 with no new package in its report. On a non-zero exit, record it in `notes.md`, fix the cause, and re-run it.
    - _Requirements: 17.4, 19.1, 19.2_

- [ ] 12. Browser checks
  - [ ] 12.1 Implement `scripts/song-endings-checks.ts`
    - Follow the shape of `scripts/scene-variations-checks.ts` and `scripts/song-shelf-checks.ts`: open only `http://localhost:5173`, abort requests to any other origin, wait up to 5 seconds for the Dev_Server and stop with an owner prompt if it does not answer, write all output to `song-endings/` under the Checks_Folder via `GRAMOPHANTOM_CHECKS_DIR` or `--out`, keep scratch files in `%TEMP%`. It must typecheck under `tsconfig.cli.json` and stay out of the app bundle.
    - Implement the nine steps of Requirement 19.5 in order: open the Check_Record, summon and build the starter song at a known tempo; bounce with Default_Ends and record the length and a WAV hash; set Hold and Ritardando (2 beats, 2 Bars, 80 percent) and a 1-Bar sticks Count-in; play from the top and check the Intro cell, the Section cells in order, the Ending cell, and the automatic stop after the Tail_Time; bounce again and check the length difference equals the Lead_Time plus the Ritardando's extra time plus the Tail_Time within 2 samples and the WAV is not silent; run the Stem_Bounce and check every stem has the Bounce's length; reload and check the Ends persist; set both to None, bounce, and check the WAV is byte-identical to the step 2 hash; at 1280x800, 768x1024 and 360x780 take an element screenshot of the Program grid with Ends set, check layout shift 0 when setting the Ending, and check keyboard reachability.
    - Save the screenshots into `song-endings/`. Do not run it yet; task 12.10 runs it.
    - _Requirements: 19.5, 19.6, 19.7, 19.8, 19.9, 16.4, 16.5_

  - [ ] 12.2 Run `npx tsx scripts/check-browser.ts`
    - With the owner-started Dev_Server, write to `.kiro/specs/song-endings/checks/check-browser/`. It must exit 0. On failure, record the script and output in `notes.md`, fix the cause, and re-run it until it passes. If the Dev_Server is unreachable after 5 seconds, stop the browser checks, record it in `notes.md` and ask the owner.
    - _Requirements: 19.3, 19.4, 19.7_

  - [ ] 12.3 Run `npx tsx scripts/look-v2-shots.ts`
    - Write to `look-v2-shots/` of the Checks_Folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.4 Run `npx tsx scripts/first-visit-checks.ts`
    - Write to `first-visit/` of the Checks_Folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.5 Run `npx tsx scripts/check-guest-scenario.ts`
    - Write to `guest-scenario/` of the Checks_Folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.6 Run `npx tsx scripts/song-shelf-checks.ts`
    - Write to `song-shelf/` of the Checks_Folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.7 Run `npx tsx scripts/check-desk-scenario.ts`
    - Write to `desk-scenario/` of the Checks_Folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.8 Run `npx tsx scripts/scene-variations-checks.ts`
    - Write to `scene-variations/` of the Checks_Folder, never to the earlier spec's folder. It must exit 0. On failure, record, fix and re-run until it passes.
    - _Requirements: 19.3, 19.4_

  - [ ] 12.9 Run `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/song-endings/checks/first-load-check`
    - It must exit 0. Keep the before and after output side by side in `first-load-check/`. On failure, record, fix and re-run until it passes.
    - _Requirements: 17.3, 19.3, 19.4_

  - [ ] 12.10 Run `npx tsx scripts/song-endings-checks.ts`
    - Write to `song-endings/` of the Checks_Folder, with screenshots at 1280x800, 768x1024 and 360x780. It must exit 0. On failure, record the script and output in `notes.md`, fix the cause, and re-run until it passes.
    - _Requirements: 19.3, 19.4, 19.5, 19.6_

- [ ] 13. Notes and final tick
  - [ ] 13.1 Write `notes.md` and tick the tasks
    - Write `.kiro/specs/song-endings/notes.md` with the pass or fail result and exit code of every check in tasks 11 and 12, every deviation from this spec (or the word "none"), every assumption in the requirements Introduction as kept or changed, every existing test edited and why, the first-load transfer size in bytes and load time in milliseconds before (task 0.1) and after (task 12.9) with a statement that the entry chunk is no larger after than before, and the tasks ticked in this file.
    - If task 0.1 could not run, write "unavailable" for the before numbers, with the reason.
    - Finally tick every completed task in this file. Make no git commit.
    - _Requirements: 17.3, 19.10, 19.11_

## Notes

- No task touches `src/rights/`, `tests/rights/`, the Frozen_Reference, its fixtures, `frozen-manifest.json`, `bounce-goldens.json`, `src/worker/` or the Shelf_Index schema.
- No task adds a dependency or a devDependency, and no task makes a git commit.
- The pure module and its tests (tasks 1.1 to 1.3) finish before any engine or screen file is touched, so the Ends plan is proven before anything plays it.
- With Default_Ends every new code path is skipped, so tasks 4, 5 and 6 must leave the Frozen_Reference and P89 green and unedited.
