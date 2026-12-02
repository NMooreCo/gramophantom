# Implementation Plan: Better Songs

## Overview

Three Parts, shipped in order: Part A (starter that sounds like the record), Part B (shared page shows the song), Part C (simpler Arrange). Each Part ends with a Checkpoint task that runs `npm test` and `npm run typecheck` and then commits. Within a Part the most valuable work comes first: pure modules, then the `starter.ts` rewrite, then wiring, then superseded tests.

Pure modules go under `src/app/audio/`, engine code under `src/app/engine/`, storage under `src/app/lib/`, screens under `src/app/screens/`. TypeScript strict, no `any`. Property tests are `tests/app/P<N>-<slug>.property.test.ts`, at least 100 runs each, with shared generators in `tests/app/generators.ts`. Property numbers P129 to P151 are Part A and come from design.md. P152 is Part C (Requirement 15.11). P153 is a Part B property for Requirement 11.12, which design.md did not number; it is the next free number and is recorded in `notes.md`. P154 is the Part A2 loop-period property (Requirement 3.9).

## Standing rules for every task

- Run commands in PowerShell 7 only, one command per line, in the foreground. No watch mode: run tests with `npx vitest --run <path>`, and typecheck with `npm run typecheck`.
- Never touch `src/rights/`, `tests/rights/` or `tests/worker/config.test.ts`. No new runtime dependency. No change to `cloudflare.config.ts`. No deploy.
- Colours come from `src/app/styles/tokens.css` only. A new token goes into that file first.
- Never weaken, skip or delete a test except where Requirement 10 names it. Write the matching `notes.md` line when you change a superseded test.
- No slur, artist photo or label logo anywhere, including test data.
- Commit only in the Checkpoint tasks, with a plain message. Stage files by name.
- If a task needs a change in a forbidden path, or a decision that only the owner can make, stop that task, record it in `.kiro/specs/better-songs/notes.md`, and report.
- Every task should take under about an hour. If one grows past that, split it and record the split in `notes.md`.

## Tasks

### Part A: a starter that sounds like the record

- [x] 1. Baseline and notes file
  - [x] 1.1 Run `npm run typecheck` and `npm test`, and create `.kiro/specs/better-songs/notes.md`
    - Record the baseline result, the deviation list (D2: per-beat energies instead of per-Bar RMS; P153 numbering; Requirement 9.3's "lead Lane" has no meaning without a lead concept), and empty sections for "Existing tests that change" and "Check results".
    - _Requirements: 19.9_

- [ ] 2. Loudness maths (pure)
  - [x] 2.1 Implement `src/app/audio/loudness.ts`
    - `beatEnergies`, `barRms`, `loudnessProfile`, `percentile90`, `isVoicedBar`, `VOICE_PRESENT_FRACTION = 0.35`. No DOM, no clock, no random value.
    - Confirm `tests/app/audio/purity.test.ts` picks the file up.
    - _Requirements: 2.1, 2.2, 10.10_
  - [x] 2.2 Write property test for the loudness measurement
    - **Property 132: The Loudness_Profile is a pure, deterministic measurement**
    - **Validates: Requirements 2.1, 2.2**
    - File `tests/app/P132-loudness-pure.property.test.ts`.
  - [x] 2.3 Write unit tests in `tests/app/audio/loudness.test.ts`
    - A known sine and a known silence give known beat energies. A Bar RMS equals the root of the mean of four beat energies. `isVoicedBar` at the exact 0.35 boundary. An empty profile gives a 90th percentile of 0.
    - _Requirements: 2.1, 2.2_

- [x] 3. Passages on the beat map (pure)
  - [x] 3.1 Add generators to `tests/app/generators.ts`
    - A realistic Beat_Map (strictly increasing, built from a random tempo and jitter, 33 to 2000 beats) and a Loudness_Profile with an injected quiet run and loud run. Extend `starterInputFull` to carry `beats`, `energies`, `durationSeconds` and `recordStyle`.
    - _Requirements: 19.7_
  - [x] 3.2 Implement `src/app/audio/passages.ts`
    - `isUsableBeatLane` (at least 33 beats), `chooseBeatLane`, `passagesOfLength`, `allPassages` (12-Bar only for blues when one exists), `passageTempo` (median interval, folded into 60 to 180), `stretchRatio`. Passages lie inside the Beat_Map and the decoded duration.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.7, 3.1, 3.3_
  - [x] 3.3 Write property test for Passage placement
    - **Property 129: Passages are cut on the Beat_Map, in an allowed length**
    - **Property 130: Passages stay inside the record**
    - **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.7, 1.8**
    - Files `tests/app/P129-passages-on-beat-map.property.test.ts` and `tests/app/P130-passages-inside-record.property.test.ts`. Test them at the `allPassages` level here; task 9.4 repeats them through `buildStarter`.
  - [x] 3.4 Write property test for the Passage tempo
    - **Property 138: A Passage's own tempo follows the median-interval formula**
    - **Validates: Requirements 3.1, 3.3**
    - File `tests/app/P138-passage-tempo.property.test.ts`.
  - [x] 3.5 Write unit tests in `tests/app/audio/passages.test.ts`
    - A 32-beat lane is unusable and a 33-beat lane is usable. Band is chosen over voice when both are usable. A blues lane with no 12-Bar Passage gets only 16 and 32. A tempo of 240 folds to 120, and 50 folds to 100.
    - _Requirements: 1.3, 1.4, 1.5, 3.3_

- [x] 4. Role assignment (pure)
  - [x] 4.1 Implement `src/app/audio/starterRoles.ts`
    - `RoleCandidate`, `Role`, `assignRoles` with the rules of Requirement 2 (Intro quiet-voice, Verse first Voiced_Bar, Chorus loudest voiced after Verse, Break instrument Passage, no-voice rule, nearest-Passage fallback, at least two distinct Passages). The PRNG is used only to break ties.
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11_
  - [x] 4.2 Write property tests for Intro, Verse and Chorus
    - **Property 133: The Intro gets a quiet-voice passage when one exists**
    - **Property 134: The Verse gets the passage holding the first voiced bar**
    - **Property 135: The Chorus prefers the loudest voiced passage after the verse**
    - **Validates: Requirements 2.3, 2.4, 2.5, 2.6**
    - One file per property, `tests/app/P133-intro-quiet-voice.property.test.ts`, `P134-verse-first-voiced-bar`, `P135-chorus-loudest-voiced`.
  - [x] 4.3 Write property tests for Break, no-voice records and completeness
    - **Property 136: The Break gets an instrument-holding passage when one exists**
    - **Property 137: No Role is ever left without a Passage, and at least two Passages differ**
    - **Validates: Requirements 2.7, 2.8, 2.9, 2.10**
    - Files `tests/app/P136-break-instrument-passage.property.test.ts` and `P137-roles-complete-and-distinct`. Include a check that two equal-seed runs agree and that the seed alone decides ties (Requirement 2.11).
  - [x] 4.4 Write unit tests in `tests/app/audio/starterRoles.test.ts`
    - One hand-built loudness profile with a known Intro, Verse, Chorus and Break. A voiceless record. A record whose beat map holds exactly one Passage (all four Roles get it and no error is thrown).
    - _Requirements: 2.3, 2.4, 2.5, 2.8, 2.9_

- [ ] 5. Session tempo (pure)
  - [x] 5.1 Implement `src/app/audio/starterTempo.ts`
    - `planTempo`: the Session_Tempo is the median of the four own tempos rounded to a whole BPM in 60 to 180. A Passage with a ratio outside 0.97 to 1.03 is replaced by an in-range alternative for the same Role. If none exists, keep the closest and set `mustStretch[role]`.
    - _Requirements: 3.2, 3.4, 3.5, 3.6, 3.8_
  - [x] 5.2 Write property tests for the tempo plan
    - **Property 139: The Session_Tempo is the rounded median of the four passage tempos**
    - **Property 140: Every chosen Passage's stretch ratio is in range, or it is marked to stretch**
    - **Validates: Requirements 3.2, 3.4, 3.5, 3.6, 3.8**
    - Files `tests/app/P139-session-tempo-median.property.test.ts` and `P140-stretch-ratio-in-range`.
  - [x] 5.3 Write unit tests in `tests/app/audio/starterTempo.test.ts`
    - Four known tempos give a known median. An out-of-range Passage is replaced. A Role with no in-range alternative is marked `mustStretch` and the others are not.
    - _Requirements: 3.2, 3.5, 3.6_

- [x] 6. Song form (pure)
  - [x] 6.1 Implement `src/app/audio/starterForm.ts`
    - `planForm`: default form Intro, Verse, Chorus, Break, Verse, Chorus with Bars 4, 8, 8, 4, 8, 8 for Passage_Lengths 4, 8, 8, 4. An 8-Bar Intro or Break gives 8. A blues record with 12-Bar Verse and Chorus gets 12 each. A passage repeats at most twice. The result stays within `MAX_SECTIONS` and `MAX_TOTAL_BARS` from `songTimeline.ts`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [x] 6.2 Write property tests for the form
    - **Property 145: Section Bar counts are whole multiples of their Passage, repeated at most twice**
    - **Property 146: A Starter never exceeds the Song's own limits**
    - **Validates: Requirements 7.1, 7.2, 7.7, 7.8**
    - Files `tests/app/P145-section-bars-whole-passages.property.test.ts` and `P146-song-within-limits`.
  - [x] 6.3 Write unit tests in `tests/app/audio/starterForm.test.ts`
    - Literal expected outputs for the default form, the 8-Bar Intro or Break, the blues form, and the blues-with-misaligned-Passages fallback to the default form.
    - _Requirements: 7.3, 7.4, 7.5, 7.6_

- [x] 7. Rewrite `starter.ts`: types, drums, Mix
  - [x] 7.1 Rewrite the types and constants in `src/app/audio/starter.ts`
    - `StarterLaneInput`, the new `StarterInput` (adds `lanes[].beats`, `energies`, `durationSeconds`, `stems[].tempoBpm`, `recordStyle`, `take`), and `Starter` (adds `tempo`, `mix`, `fallback`; drops `noKey`; `patches` is always `[]`). Add `STARTER_DRUMS_LEVEL = -9`. Keep `STARTER_SCENE_NAMES`.
    - The Take_Seed is `hashSeed("starter", recordId, take, beatLaneBeatCount)` and is the only source of randomness.
    - _Requirements: 4.2, 5.3, 9.5_
  - [x] 7.2 Add the Light_Kit table and the Mix
    - Fixed Light_Kit variants (at least 4): kick on steps 0 and 8 (Chorus may add step 10), snare or brush on 4 and 12, hats on even steps, no open hat and no clap. Variant 0 for Take 1, then chosen by the Take_Seed. Intro and Break get an empty pattern. The Mix is `withStrip(DEFAULT_MIX, "drums", { level: STARTER_DRUMS_LEVEL })`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 7.3 Write property tests for the Light_Kit and the drums level
    - **Property 142: Drum patterns follow the Light_Kit shape**
    - **Property 143: The drums strip never exceeds Starter_Drums_Level**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 8.5**
    - Files `tests/app/P142-light-kit-shape.property.test.ts` and `P143-drums-level-cap`. These need task 8 to be complete for the full-starter path, so write them against `buildStarter` once task 8.2 passes, and until then run them against the Light_Kit table.

- [x] 8. Rewrite `starter.ts`: the usable-beat-map path
  - [x] 8.1 Compose the Scenes and the Song
    - `buildStarter`: choose the Beat_Lane, build `RoleCandidate`s, call `assignRoles`, `planTempo` and `planForm`. Each Scene's `phrase` is its Role's Passage. The user's phrase selection is ignored for Passages but still passed to `buildStarterBanks`. Every Scene has `parts: []`, `padSteps` empty (the Break uses no pad steps, design Decision D5), and no Section has `chords`. A Lane is unlocked (`locked: false`, rate 1) except for a Role with `mustStretch`, whose Lanes get `locked: true`. `starterChords`, `bassPart` and `melodyPart` are not called.
    - _Requirements: 1.1, 1.6, 3.6, 3.7, 4.1, 4.3, 4.4, 6.1, 6.2, 6.3, 6.4, 6.5_
  - [x] 8.2 Write property tests for Passages and ignored selection
    - **Property 129 and 130, through `buildStarter`**: add a `describe` block in the same two files from task 3.3.
    - **Property 131: The user's phrase selection does not affect Passage choice**
    - **Validates: Requirements 1.1, 1.2, 1.6, 1.7, 1.8**
    - File `tests/app/P131-phrase-selection-ignored.property.test.ts`.
  - [x] 8.3 Write property tests for synth, chords and pad steps
    - **Property 141: No synth part, patch or chords ever appear**
    - **Property 144: Pad steps live only in the Break, on Bar boundaries, in order**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.6, 6.1, 6.2, 6.3, 6.6**
    - Files `tests/app/P141-no-synth-no-chords.property.test.ts` and `P144-pad-steps-break-only`. Add a source-text check that `starter.ts` does not import `starterChords`.
  - [x] 8.4 Write property tests for the form and drums at starter level
    - Run Properties 142, 143, 145 and 146 through `buildStarter` (add `describe` blocks to the files from tasks 6.2 and 7.3).
    - **Validates: Requirements 5.1, 5.3, 7.1, 7.2, 7.7, 7.8**

- [ ] 9. Rewrite `starter.ts`: fallback and takes
  - [x] 9.1 Implement `buildFallbackStarter`
    - Used when no Lane has a usable Beat_Map, or when no Passage fits. The Session_Tempo is the median of the stems' `tempoBpm` (folded into 60 to 180), otherwise `input.tempo`. Each Scene gets a Passage of 4 to 32 whole beats at that tempo, starting at 0 or on a beat. Empty drums, empty `padSteps`, `mix` is `DEFAULT_MIX`, no synth, no Chords, `fallback: true`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_
  - [x] 9.2 Write property tests for the fallback
    - **Property 147: No usable Beat_Map anywhere builds a Fallback_Starter**
    - **Property 148: The Fallback tempo follows the stems' tempo, or the input tempo**
    - **Property 149: Fallback Passages are whole beats aligned to the record's start**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.7, 8.8, 8.9**
    - Files `tests/app/P147-fallback-when-no-beat-map.property.test.ts`, `P148-fallback-tempo`, `P149-fallback-passages-whole-beats`.
  - [x] 9.3 Make takes distinct and deterministic
    - For Take above 1, choose a different Passage per Role when more than one is usable, and a different Light_Kit variant from Take 1. If Requirement 9.3's "different lead Lane" has no meaning without a lead concept, record the deviation in `notes.md` and vary only Passages and the kit.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5_
  - [x] 9.4 Write property tests for takes
    - **Property 150: Building is deterministic and pure**
    - **Property 151: Takes 1 to 8 are mostly distinct**
    - **Validates: Requirements 9.2, 9.3, 9.4, 9.6**
    - Files `tests/app/P150-build-deterministic.property.test.ts` and `P151-takes-mostly-distinct`. P150 also checks that the input object is not mutated and that `Math.random` is never called (spy).
  - [x] 9.5 Rewrite `tests/app/audio/starter.test.ts`
    - A `CHECK` fixture with a real-shaped Beat_Map: four Scenes, six Sections, tempo, `fallback: false`, `mix.drums`, empty `parts`, no `chords`. Fallback examples: no usable Beat_Map, no stem with `tempoBpm`, a 20-beat record routed to the fallback. Delete the "starter's chords" describe block.
    - _Requirements: 4.1, 4.3, 8.1, 8.3, 8.8_
  - [x] 9.6 Check the Project contract
    - Add a test that a built Starter, unpacked as `starterFile` does, passes `projectSchema` and survives `restore` and the shelf store read-back equal, and that `tests/app/audio/starterSongs.ts` output still passes `tests/worker/starterSongsPost.test.ts`.
    - _Requirements: 10.8, 10.9_

- [x] 10. Engine and wiring
  - [x] 10.1 Implement `src/app/engine/laneLoudness.ts`
    - `measureLoudness(buffer, beats)` calls `beatEnergies` once per `AudioBuffer`, cached in a `WeakMap`. It touches no `AudioContext`.
    - _Requirements: 2.1_
  - [x] 10.2 Write `tests/app/engine/laneLoudness.test.ts`
    - Two calls on the same buffer and beats return equal results and call `beatEnergies` once (spy).
    - _Requirements: 2.1, 2.2_
  - [x] 10.3 Change `starterLanes` and the Starter inputs in `SeanceTable.tsx`
    - Pass `beats`, `energies` (from `measureLoudness`), `durationSeconds`, each stem's `tempoBpm` and the crate as `recordStyle`. Keep `onSummonStarter`, `writeTakeNow` and the Hear effect in the shape that `tests/app/components/shelf-wiring.test.tsx` matches.
    - _Requirements: 2.1, 9.1_
  - [x] 10.4 Carry tempo, Mix and unlocked Lanes through `applyStarter` and `starterFile`
    - In `useScenes.ts`, `applyStarter` calls `table.setTempo(starter.tempo)` and sets `starter.mix`, and the Undo snapshot restores the previous tempo and Mix. `starterFile` copies `tempo` and `mix` into the `ProjectFile`. Update `tests/app/audio/starterSongs.ts` the same way.
    - _Requirements: 3.2, 5.3, 9.1, 10.8_
  - [x] 10.5 Write wiring tests in `tests/app/components/starter-wiring.test.tsx`
    - One summon sets the tempo and Mix exactly once, Undo restores both, and the announcement reads "Starter summoned: 4 scenes, N bars, M BPM". A Role with `mustStretch` gets locked Lanes and every other Scene's Lanes are unlocked.
    - _Requirements: 3.6, 5.3, 9.1_

- [x] 11. Superseded tests (Requirement 10)
  - [x] 11.1 Update P45, P65 and P68, and add their `notes.md` lines
    - Change each test as design.md's table says, and write the one-line entries into `.kiro/specs/song-builder/notes.md`, `.kiro/specs/first-visit/notes.md` and `.kiro/specs/song-form-polish/notes.md` with the exact wording from the table. P55 is unchanged and only confirmed passing.
    - _Requirements: 10.1, 10.3, 10.4, 10.5, 10.7_
  - [x] 11.2 Update P89, P90, P91 and P92 and `starterGolden.test.ts`
    - P89 is replaced by P150. P90, P91 and P92 are re-pointed as the design table says. Delete `tests/app/audio/starterLegacy.ts` (only after nothing imports it). Write the song-shelf `notes.md` lines.
    - _Requirements: 10.1, 10.2, 10.6, 10.7_
  - [x] 11.3 Replace the Take 1 golden
    - Re-run `scripts/capture-starter-golden.ts` against the new code (`npx tsx scripts/capture-starter-golden.ts`) to replace `tests/app/fixtures/starter-take1-golden.json`, and update its test. Record this in the song-shelf `notes.md`.
    - _Requirements: 10.2_
  - [x] 11.4 Update `starterTake.test.ts` and `Polish.test.tsx`
    - Drop the melody and bass preset assertions in `starterTake.test.ts` and keep the drum-variant ones. In `Polish.test.tsx` use a hand-built `SynthPart` fixture. Record both in this spec's `notes.md` only.
    - _Requirements: 10.1, 10.7_
  - [x] 11.5 Run the whole suite and fix only superseded assertions
    - Run `npm test`. Any failure outside the table in design.md is a regression: fix the code, not the test. Confirm `tests/app/audio/purity.test.ts` still passes with the five new modules.
    - _Requirements: 10.7, 10.10, 19.1_

- [x] 12. Picks script and notes
  - [x] 12.1 Write `scripts/dev/better-songs-picks.ts`
    - Run with `tsx` under `tsconfig.cli.json`. Read `pipeline/work/<id>/state.json` and the stem WAVs for `columbia-14093-d-down-home-blues`, `columbia-425-d-cecilia` and `columbia-380-d-sweet-georgia-brown`, and call the real `chooseBeatLane`, `allPassages`, `assignRoles`, `planTempo`, `planForm` and `buildStarter` for Take 1 and Take 2. If any file is missing, print a notice, use clearly labelled fixture beat maps, and exit 0.
    - For each Role print: start and end time, Bars, own tempo, Session_Tempo, Stretch_Ratio, and the loop-drift column: loop period (`end - start`) against the Section's bar length (`Bars × 4 × 60 / Session_Tempo`), in ms and as a percentage.
    - Also print the voice 90th-percentile Bar RMS and the quietest and loudest Bar RMS (to check `VOICE_PRESENT_FRACTION`), the gain ratio of `STARTER_DRUMS_LEVEL`, and the time `measureLoudness` takes per record.
    - _Requirements: 3.4, 19.9_
  - [x] 12.2 Run it and write the picks list into `notes.md`
    - Run `npx tsx scripts/dev/better-songs-picks.ts`. Append a `## Picks checked against the real beat maps` section: 24 lines (3 records, Take 1 and Take 2, 4 Roles) with the columns above, the command, the date, and whether real beat maps or fixtures were used. If `VOICE_PRESENT_FRACTION` or `STARTER_DRUMS_LEVEL` needs a different value, change the one constant, re-run the tests and note it. If measurement takes over 100 ms per record, add the eager measure path from design Risk 2 as a new small task and note it.
    - _Requirements: 3.4, 19.9_

- [x] 13. Checkpoint A and Part A2
  - [x] 13.1 Run `npm test` and `npm run typecheck`
    - Both must pass. Confirm `git status` shows no change under `src/rights/`, `tests/rights/` or `tests/worker/config.test.ts`, and no new runtime dependency in `package.json`. Confirm `notes.md` holds the picks list.
    - _Requirements: 10.7, 19.1, 19.4, 19.6_
  - [x] 13.2 Commit Part A
    - Stage the changed files by name and commit with `better-songs (part A): starters cut from the record's own beats`.
    - _Requirements: 19.3_

  - **Part A2: loops on the grid, no overlapping passages.** Tasks 13.3 to 13.11 below belong to this part. Part A2 changes the rules that tasks 3, 4, 5 and 8 built, and the picks list of task 12. Where a Part A task above says "median interval", "0.97 to 1.03" or "four own tempos", the A2 rule below replaces it. Existing task IDs are not renumbered. Property numbers: P137, P138, P139 and P140 are changed; P154 is new (the next free number after P153).

  - [x] 13.3 Span tempo, Session_Tempo first, 1% filter, in `passages.ts` and `starterTempo.ts`
    - In `src/app/audio/passages.ts`, `passageTempo` becomes `60 × beats / (end − start)`, folded into 60 to 180 by doubling or halving. Add `tempoFold` (how many times it folded). In `src/app/audio/starterTempo.ts`, add `chooseSessionTempo` (median Span_Tempo of the Role-qualifying candidates, rounded to a whole BPM, chosen before any Passage is accepted). A candidate is `withinTempo` only when its ratio to the Session_Tempo is 1/1.01 to 1.01 and `tempoFold` is 0. `planTempo` marks a Role `mustStretch` when none of its candidates is `withinTempo`; `buildStarter` then locks that Role's Lanes and leaves every other Lane unlocked at rate 1. Add `withinTempo` to `RoleCandidate` and set it in `buildStarter`.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [x] 13.4 Update P138, P139, P140 and their unit tests
    - **Property 138: A Passage's own tempo is its span tempo**
    - **Property 139: The Session_Tempo is the rounded median of the candidate span tempos, chosen first**
    - **Property 140: Every chosen Passage is within 1% of the Session_Tempo, or its Role is marked to stretch**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8**
    - Change `tests/app/P138-passage-tempo.property.test.ts`, `P139-session-tempo-median.property.test.ts` and `P140-stretch-ratio-in-range.property.test.ts` to the new formula and the 1/1.01 to 1.01 range. Update `tests/app/audio/passages.test.ts` (the span formula, a fold of 240 to 120 and 50 to 100) and `tests/app/audio/starterTempo.test.ts` (Session_Tempo chosen first, an out-of-window Passage replaced, a Role with no Passage within 1% marked `mustStretch` while the others are not). Add a line to `notes.md` under "Existing tests that change".
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8_
  - [x] 13.5 No overlapping Passages in `starterRoles.ts` and in take spreading
    - In `src/app/audio/starterRoles.ts`, implement "Room" exactly as in Requirement 2.10: four pairwise non-overlapping `withinTempo` candidates exist. With Room, choose four pairwise non-overlapping Passages (so the Break differs from the Intro); a Passage that ends exactly where another begins is not an overlap. Without Room, choose distinct Passages with the least total overlap. Keep the Role conditions of Requirement 2 and the PRNG as the tie-break only. Make the take spreading in `buildStarter` (Takes 2 to 8) go through the same rule, so a later Take never reintroduces an overlap.
    - _Requirements: 2.10, 2.11, 9.6_
  - [x] 13.6 Extend P137 with non-overlap and add unit tests
    - **Property 137: No Role is ever left without a Passage, and at least two Passages differ (extended with non-overlap when Room exists)**
    - **Validates: Requirements 2.9, 2.10**
    - Extend `tests/app/P137-roles-complete-and-distinct.property.test.ts`: with Room the four Passages pairwise do not overlap for every Take 1 to 8; without Room they are still distinct and the total overlap is the minimum. Add a Beat_Map generator case with Room and one without (for example a map just long enough for two 32-beat Passages) to `tests/app/generators.ts`. Add unit cases in `tests/app/audio/starterRoles.test.ts`: Break and Intro on different stretches, and a map with no Room.
    - _Requirements: 2.9, 2.10_
  - [x] 13.7 Write the loop-period property
    - **Property 154: A loop's period fits its Bars at the Session_Tempo**
    - **Validates: Requirements 3.4, 3.9**
    - File `tests/app/P154-loop-period-fits-bars.property.test.ts`. For any usable Beat_Map and any `buildStarter` result, every Role that is not `mustStretch` has `end − start` within 1% of `Bars × 240 / Session_Tempo`. At least 100 runs.
    - _Requirements: 3.4, 3.9_
  - [x] 13.8 Re-run the picks script and replace the picks table in `notes.md`
    - Run `npx tsx scripts/dev/better-songs-picks.ts`. Replace the table under `## Picks checked against the real beat maps` with the new one (24 lines, same columns), with the command and the date. Target: every Role at 1% drift or less. List every Role that is not, and every `mustStretch` Role, under the table. Print the pairwise overlap of the four Passages for each Take, and state which records have Room.
    - _Requirements: 2.10, 3.4, 3.6, 3.9, 19.9_
  - [x] 13.9 Regenerate the Take 1 golden
    - Run `npx tsx scripts/capture-starter-golden.ts` to replace `tests/app/fixtures/starter-take1-golden.json`, run `tests/app/audio/starterGolden.test.ts`, and record the change in `notes.md` and in the song-shelf `notes.md`.
    - _Requirements: 10.2_
  - [x] 13.10 Run `npm test` and `npm run typecheck`
    - Both must pass. Confirm `git status` shows no change under `src/rights/`, `tests/rights/` or `tests/worker/config.test.ts`, and no new runtime dependency in `package.json`. Add the results to "Check results" in `notes.md`.
    - _Requirements: 19.1, 19.4, 19.6_
  - [x] 13.11 Commit Part A2
    - Stage the changed files by name and commit with `better-songs (part A2): loops on the grid, no overlapping passages`.
    - _Requirements: 19.3_

### Part B: the shared page shows the song

- [x] 14. Section strip text (pure)
  - [x] 14.1 Implement `src/app/screens/SongPage/sectionStripText.ts`
    - `sectionStripCells(project)`: one cell per Section with number, Scene name, Bars ("8 bars"), the Stem_Kind labels of the spirits that sound (apply Scene mutes and solo, then the Section's `trackMutes`), `hasDrums`, and `missingScene`. Reuse the existing label lookup. No new label logic.
    - _Requirements: 11.2, 11.3, 11.4, 11.7, 11.12_
  - [x] 14.2 Write unit tests in `tests/app/screens/SongPage/sectionStripText.test.ts`
    - Muted lanes, a soloed lane, `trackMutes`, drums, a missing Scene, an empty song.
    - _Requirements: 11.3, 11.4, 11.7, 11.10, 11.12_
  - [x] 14.3 Write property test for one cell per Section
    - **Property 153: Every Section yields exactly one cell**
    - **Validates: Requirements 11.1, 11.12**
    - File `tests/app/P153-section-strip-one-cell-each.property.test.ts`. Add a Project generator to `tests/app/generators.ts` if none fits.

- [x] 15. Section strip component
  - [x] 15.1 Implement `SectionStrip.tsx`
    - Dance-card look from design-language.md, tokens only, accessible name, read-only, `aria-current="true"` on the playing cell, "This song has no sections yet." for an empty song, withheld style plus "empty scene" for a missing Scene. Wraps or scrolls inside its own box at 360 px. Add CSS to the song page stylesheet using tokens only.
    - _Requirements: 11.1, 11.2, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11_
  - [x] 15.2 Write `tests/app/screens/SongPage/SectionStrip.test.tsx`
    - One test per criterion 11.1 to 11.11: cell order, cell text, highlight while playing and removal on stop, empty song, missing Scene, no mutating prop, and no colour literal in the new CSS (the existing token test must still pass).
    - _Requirements: 11.1, 11.5, 11.6, 11.7, 11.8, 11.10, 11.11_
  - [x] 15.3 Add the polite live region
    - Announce a change of the playing Section once per Section, in a polite live region.
    - _Requirements: 13.6_

- [x] 16. Passage marks
  - [x] 16.1 Implement `PassageMarks.tsx`
    - For each Lane waveform, draw a labelled band at the fraction of the waveform the Scene's `phrase` covers (reuse `playhead.ts` fraction maths), named by the Scene name as text, highlighted for the playing Section, none for a Scene with no `phrase`. A drawn layer on top of the unchanged waveform. No photo, no label logo.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_
  - [x] 16.2 Write `tests/app/screens/SongPage/PassageMarks.test.tsx`
    - A Scene with `phrase` draws one labelled mark at the right fraction. No `phrase` draws none and shows no error. The playing Section's mark is highlighted. The mark's label is text.
    - _Requirements: 12.1, 12.2, 12.3, 12.4_

- [x] 17. Song page wiring
  - [x] 17.1 Wire both into `SongPageTable.tsx`
    - Pass `surfaceFor` to `Lanes` and render `SectionStrip` with the live `sectionIndex` and `playing`. Keep Play, Stop, "Make your own from this" and "Why it's free" as they are. No store is made and no audio starts before the user acts.
    - _Requirements: 11.1, 12.1, 13.1, 13.2, 13.3_
  - [x] 17.2 Extend `SongPage.test.tsx` and `SongPageTable.test.tsx`
    - The strip and marks appear, the existing control names and no-store-before-activation assertions still pass, and the controls are at least 44 x 44 px with a visible focus class.
    - _Requirements: 13.1, 13.2, 13.3, 13.5_
  - [x] 17.3 Extend `scripts/check-browser.ts` for the Song_Page at 360 x 780, 768 x 1024 and 1280 x 800
    - Assert no sideways page scroll with the strip and marks. Run the check as the existing script is run and record the result in `notes.md`.
    - _Requirements: 11.9, 13.4, 17.7_

- [ ] 18. Checkpoint B
  - [x] 18.1 Run `npm test` and `npm run typecheck`
    - Both must pass. Confirm no change under the forbidden paths and no new dependency.
    - _Requirements: 19.1, 19.4, 19.5, 19.6_
  - [-] 18.2 Commit Part B
    - Stage by name and commit with `better-songs (part B): the shared page shows the song`.
    - _Requirements: 19.3_

### Part C: a simpler Arrange

- [ ] 19. Shape flag storage
  - [~] 19.1 Extend `src/app/lib/storageKeys.ts`
    - `shapeFlagKey()` (fixed key `gramophantom.shape.open`, shared across records), `readShapeFlag(storage)` (open only for the exact stored open value, closed for anything else, null storage or a throw), `writeShapeFlag(storage, open)` (never throws). Add the file to `purity.test.ts` if it has an explicit list that should hold it.
    - _Requirements: 15.3, 15.4, 15.6, 15.7_
  - [~] 19.2 Write property test for the strict read
    - **Property 152: The Shape_Flag read is strict**
    - **Validates: Requirements 15.11**
    - File `tests/app/P152-shape-flag-strict-read.property.test.ts`.
  - [~] 19.3 Extend `tests/app/lib/storageKeys.test.ts`
    - Round-trip through a fake storage, closed when storage is null, closed when `getItem` throws, and `setItem` throwing does not throw.
    - _Requirements: 15.4, 15.6_

- [ ] 20. Shape panel
  - [~] 20.1 Implement `ShapePanel.tsx`
    - A disclosure labelled "Shape it yourself" with `aria-expanded` and `aria-controls`, closed contents out of the tab order and accessibility tree (`inert` plus `hidden`), contents' state kept across close and open, Enter and Space toggle, 44 px header, tokens only, fade of at most 300 ms under reduced motion.
    - _Requirements: 15.1, 15.8, 15.9, 15.10, 17.3, 17.4, 17.6_
  - [~] 20.2 Write `tests/app/components/ShapePanel.test.tsx`
    - `aria-expanded` and `aria-controls`, closed contents not focusable, Enter and Space toggle, state of an inner input kept across a close and open, no motion beyond a fade under reduced motion.
    - _Requirements: 15.1, 15.8, 15.9, 17.4, 17.6_

- [ ] 21. Simple Arrange split
  - [~] 21.1 Split the `st-arrange` block in `SeanceTable.tsx`
    - Always shown: `SongShelf`, one primary button, and `ShareControl`. The primary button reads "Summon a starter" (existing starter flow) only while the active song has no Section, and "Play song" (lifted from `Program`'s `headerSlot`, so it appears once) once the song has Sections. No "Summon a starter" and no replace-with-confirm button once a song exists. New takes come from the shelf's own "Write another take". Everything else (`FormBar`, `Program`, `SectionEditor`, `MixPanel`) goes into `ShapePanel`.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 15.2_
  - [~] 21.2 Wire the Shape_Flag
    - Read the flag at load (closed when absent or storage fails), write it only on the user's own toggle, keep the open state when the Mode changes within a page view.
    - _Requirements: 15.3, 15.4, 15.5, 15.6, 18.3_
  - [~] 21.3 Write `tests/app/screens/SeanceTable/arrange-simple.test.tsx`
    - Empty song: "Summon a starter" is shown, no "Play song". Song with Sections: "Play song" appears exactly once, no "Summon a starter", and the shelf's "Write another take" still works with its existing Undo. The body holds only the shelf, the primary button and Share while the panel is closed. The Hear_Intent path still builds and plays the Starter. Existing `shelf-wiring.test.tsx` regexes still pass.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.6, 14.7_
  - [~] 21.4 Update only the existing tests whose subject moved
    - Run `npm test`. Where an Arrange test looks for a control now inside the panel, open the panel in that test. Do not weaken an assertion. Record each edit in `notes.md`. Listen and Play tests must pass unchanged.
    - _Requirements: 18.1, 18.2_

- [ ] 22. Guide step opening the panel
  - [~] 22.1 Change `onGuideStep` in `SeanceTable.tsx`
    - A step whose control is inside a closed panel opens the panel (state only, no `writeShapeFlag`), then focuses the control. A step outside the panel behaves as today. The "summon" step focuses the primary "Summon a starter" button while the song is empty, otherwise the shelf's "Write another take" button. The four steps keep their ids, names and notes.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_
  - [~] 22.2 Extend the guide tests
    - A step inside the panel opens it and leaves the stored flag unchanged, focus lands on the control, an outside step is unchanged, the four step ids and notes are unchanged, and "summon" focuses the correct button for an empty and a non-empty song.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_

- [ ] 23. Layout and browser checks
  - [~] 23.1 Add Shape panel and Simple_Arrange styles using tokens only
    - Confirm the token tests (no colour literal, 8 px grid, contrast) pass, the Mini_Player's reserved space is kept, and the Program grid still scrolls inside its own card.
    - _Requirements: 15.10, 17.2, 17.5_
  - [~] 23.2 Extend `scripts/check-browser.ts` for Simple_Arrange and the open panel
    - At 360 x 780, 768 x 1024 and 1280 x 800: no page-level sideways scroll, controls at least 44 x 44 px, panel header reachable by keyboard with a visible focus. Run it and record the result in `notes.md`.
    - _Requirements: 17.1, 17.3, 17.7_

- [ ] 24. Checkpoint C
  - [~] 24.1 Run `npm test` and `npm run typecheck`
    - Both must pass. Confirm every Requirement 1 to 19 is named in at least one test or recorded check in `notes.md`, no change under the forbidden paths, no new dependency, no colour literal outside `tokens.css`.
    - _Requirements: 19.1, 19.4, 19.5, 19.6, 19.7_
  - [~] 24.2 Commit Part C
    - Stage by name and commit with `better-songs (part C): a simpler Arrange`.
    - _Requirements: 19.3_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.2", "6.1"] },
    { "id": 3, "tasks": ["3.3", "3.4", "3.5", "4.1", "6.2", "6.3"] },
    { "id": 4, "tasks": ["4.2", "4.3", "4.4", "5.1"] },
    { "id": 5, "tasks": ["5.2", "5.3", "7.1"] },
    { "id": 6, "tasks": ["7.2", "10.1"] },
    { "id": 7, "tasks": ["8.1", "10.2"] },
    { "id": 8, "tasks": ["7.3", "8.2", "8.3", "8.4", "9.1"] },
    { "id": 9, "tasks": ["9.2", "9.3", "9.5"] },
    { "id": 10, "tasks": ["9.4", "9.6", "10.3", "10.4"] },
    { "id": 11, "tasks": ["10.5", "11.1", "11.2", "11.4"] },
    { "id": 12, "tasks": ["11.3", "11.5"] },
    { "id": 13, "tasks": ["12.1"] },
    { "id": 14, "tasks": ["12.2"] },
    { "id": 15, "tasks": ["13.1"] },
    { "id": 16, "tasks": ["13.2"] },
    { "id": 17, "tasks": ["14.1"] },
    { "id": 18, "tasks": ["14.2", "14.3", "15.1", "16.1"] },
    { "id": 19, "tasks": ["15.2", "15.3", "16.2", "17.1"] },
    { "id": 20, "tasks": ["17.2", "17.3"] },
    { "id": 21, "tasks": ["18.1"] },
    { "id": 22, "tasks": ["18.2", "19.1"] },
    { "id": 23, "tasks": ["19.2", "19.3", "20.1"] },
    { "id": 24, "tasks": ["20.2", "21.1"] },
    { "id": 25, "tasks": ["21.2"] },
    { "id": 26, "tasks": ["21.3", "21.4", "22.1"] },
    { "id": 27, "tasks": ["22.2", "23.1"] },
    { "id": 28, "tasks": ["23.2"] },
    { "id": 29, "tasks": ["24.1"] },
    { "id": 30, "tasks": ["24.2"] }
  ]
}
```

## Notes

- Part A is the deadline Part. Parts B and C touch different files and can be dropped or postponed without affecting it.
- Tasks 7.3 and 8.4 reuse files created at 6.2 and 7.3. Tasks with `describe` blocks added to an earlier file should append, not rewrite.
- `starterChords.ts` and the takes plan stay as dead code (design Decision D8). Removing them is a separate cleanup outside this spec.
