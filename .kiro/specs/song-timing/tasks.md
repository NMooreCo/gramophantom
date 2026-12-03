# Implementation Plan

## Overview

Four parts, in this order, one commit each. Do not push. Never touch `src/rights`, `tests/rights` or `tests/worker/config.test.ts`. Property numbers are the ones in `design.md`. Every part ends with `npm test` and `npm run typecheck` passing, then its commit.

## Tasks

## Part 1: the Song_Page tempo

- [x] 1. Write bug condition exploration test for the Song_Page tempo
  - **Property 1: Bug Condition** - Song_Page tempo
  - **CRITICAL**: This test MUST FAIL on unfixed code. Do not fix the test or the code when it fails.
  - In `tests/app/screens/SongPageTable.test.tsx` (or the existing Song_Page test file), render `SongPageTable` with a Project at tempo 118
  - Assert the table state tempo is 118 before the first Play
  - Assert a tempo-locked Lane (`tempoBpm` set, Scene `locked: true`) gets its `lock.rate` computed against 118
  - Check whether `SongPage` remounts `SongPageTable` when the song id changes (design open point 2). Record the answer
  - Run on UNFIXED code. Expected: FAIL (tempo is 90). Document the counterexample
  - _Requirements: 1.1, 1.2_

- [x] 2. Write preservation property tests for the Song_Page tempo (BEFORE the fix)
  - **Property 5: Preservation** - tempo
  - Observe on UNFIXED code: a Project at tempo 90 gives table tempo 90 and the same Lane locks
  - Write a property test: for any Project with `clampTempo(tempo) = 90`, table tempo and Lane locks equal the observed values
  - Confirm the séance table still sets tempo through `table.setTempo` (existing tests cover it; note which)
  - Run on UNFIXED code. Expected: PASS
  - _Requirements: 3.1, 3.2_

- [x] 3. Fix the Song_Page tempo

  - [x] 3.1 Implement the fix
    - In `src/app/screens/SongPage/SongPageTable.tsx` import `clampTempo` from `../../lib/projectState.js`
    - Call `useTable({ cleared: true, tracks: engineTracks, sessionTempo: clampTempo(project.tempo) })`
    - Only if task 1 showed the engine is reused when the id changes: add `key={record.id + songId}` at the call site
    - _Bug_Condition: isBugCondition_tempo(input) where clampTempo(project.tempo) != 90 and the engine tempo before first play != clampTempo(project.tempo)_
    - _Expected_Behavior: table tempo = clampTempo(project.tempo); a Section of n bars lasts n × 240 / tempo; Lane locks use that tempo_
    - _Preservation: tempo 90 and every séance tempo flow unchanged_
    - _Requirements: 2.1, 2.2, 3.1, 3.2_

  - [x] 3.2 Verify the bug condition exploration test now passes
    - **Property 1: Expected Behavior** - Song_Page tempo
    - Re-run the SAME test from task 1. Expected: PASS
    - _Requirements: 2.1, 2.2_

  - [x] 3.3 Verify preservation tests still pass
    - **Property 5: Preservation** - tempo
    - Re-run the SAME tests from task 2. Expected: PASS

- [x] 4. Update finished specs that encode the old behaviour (part 1)
  - Search tests for assertions of 90 BPM on the Song_Page (likely `song-sharing` 8.4 page test)
  - Update only those tests, and add one line to that spec's `notes.md` saying what changed and why
  - If none exist, change nothing
  - _Requirements: 3.1_

- [x] 5. Run the checks for part 1
  - Run `npm test` (single run) and `npm run typecheck`. Both must pass
  - Confirm `git status` shows nothing under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`

- [x] 6. Commit part 1
  - Stage the changed files by name
  - `git commit -m "song-timing (part 1): the song page plays at the song's tempo"`
  - Do not push

## Part 2: Section and song timing

- [x] 7. Write bug condition exploration tests for the scheduler
  - **Property 2: Bug Condition** - Section and song timing
  - **CRITICAL**: These tests MUST FAIL on unfixed code. Do not fix them when they fail.
  - Use the rigs in `tests/app/engine/table.test.ts` and `boundary.test.ts` (fake clock, fake voice) with the real `createTableCore`
  - Case A: phrase of 1.5 Bars, loop on. Assert no boundary listener call at a time off the Bar grid
  - Case B: two Scenes with phrases of 2 and 4 Bars, Section 1 of 2 Bars. Assert Section 2 starts at 2 × B
  - Case C: phrase starting at source 3.1 s, play from 0. Assert the first restart is on a Bar line
  - Case D: one Section of 2 Bars. Assert the stop is at 2 × B and not earlier
  - Run on UNFIXED code. Expected: FAIL. Document counterexamples
  - Also check design open point 1: a second `voice.start` at the same time restarts cleanly with the fake voice
  - _Requirements: 1.3, 1.4, 1.5, 1.6_

- [x] 8. Write preservation property tests for the scheduler (BEFORE the fix)
  - **Property 6: Preservation** - scheduler and loop
  - **IMPORTANT**: Observation first. Record restart, callback and stop times on UNFIXED code
  - Property: with `barLocked` off (the only mode that exists now), random tempo, phrase and loop give the recorded restart times, callback times, stop and rewind
  - Property: a song whose loop periods are whole Bars and has no Scene change gives the same Section starts and callbacks
  - Example: a Bar line and a restart at one time call listeners once
  - Example: a loop with no phrase uses the whole-Bar length of the longest stem
  - Run on UNFIXED code. Expected: PASS
  - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 9. Fix the Section and song timing

  - [x] 9.1 Add bar-locked mode to `tableCore.ts`
    - Add `barLocked` state (default off) and `setBarLocked(on)` on `TableEngine`
    - In bar-locked mode `loopGeometry()` returns `periodBars = max(1, round(period / B))` and `period = periodBars × B`
    - In bar-locked mode with a phrase, `play()` starts voices at `g.start` when `stopPosition` is outside the loop. `beginPass` sets `barsInPass` and leaves `lastBoundary` alone
    - Add `tickLocked`: restarts only on Bar lines, using `barsInPass` and `pendingRestartAt`. Listeners are called once per Bar line
    - Leave the non-locked `tick` path unchanged
    - _Bug_Condition: isBugCondition_timing(input) with mode "song"_
    - _Expected_Behavior: every restart on a Bar line; listeners once per Bar line_
    - _Preservation: barLocked off behaves as before_
    - _Requirements: 2.3, 2.4, 2.5, 3.4, 3.5_

  - [x] 9.2 Re-anchor on a phrase change
    - Give `setPhrase(next, at?)` the optional audio-clock time. When playing, looping and bar-locked: restart at `at` if it is ahead by `SWAP_LEAD`, else set `pendingRestartAt = barLast + B`
    - Pass `at` from `sceneApplier.applyNow` and forward it in both wrappers in `useTable.ts`
    - Outside bar-locked mode `setPhrase` ignores `at`
    - _Requirements: 2.3, 2.5, 3.4_

  - [x] 9.3 Add the timed stop
    - Add `TableEngine.stopAt(at)`: call `voice.stop(at)` on every runtime, `transport.stop(at)`, stop restarting, and `halt(0)` once the clock reaches `at` (at once if `at` has passed)
    - `halt` clears `stopAt`
    - _Requirements: 2.6, 3.6_

  - [x] 9.4 Wire `songPlayer.ts`
    - Add optional `setBarLocked` and `stopAt` to `SongTable`
    - `playSong` calls `setBarLocked?.(true)` before `setLoop(true)` and `play()`
    - The `end` branch calls `stopAt?.(atTime)`, falling back to `stop(); seek(0)`. Keep `unhook()`, `clearOverrides()` and `applyChords(null)` first
    - `stopSong` and `dispose` call `setBarLocked?.(false)`
    - `songPlayerOptions.ts` changes only if the table type needs it. Do not change `advance`
    - _Bug_Condition: the last Section's last Bar line is reached_
    - _Expected_Behavior: stop at the end of the last Bar_
    - _Preservation: fake tables without the new members keep today's behaviour_
    - _Requirements: 2.6, 2.7, 3.6, 3.7_

- [x] 10. Write unit tests for the new engine methods
  - `loopGeometry` in bar-locked mode: periods of 1.0, 1.4, 1.5 and 2.0000001 Bars, and the 1 Bar minimum
  - `setPhrase(next, at)`: `at` ahead, `at` past, `at` equal to `barLast`, and not playing
  - `stopAt`: future time, past time, and no restart at or after it
  - `songPlayer` with a fake table that has `setBarLocked` and `stopAt`, and with one that has neither
  - _Requirements: 2.3, 2.6_

- [x] 11. Write the fake-clock property test for song timing
  - **Property 2: Expected Behavior** - Section and song timing
  - New file `tests/app/engine/P155-song-timing.property.test.ts` (P154 is the highest now; recheck with a directory listing before creating it)
  - Use a fake clock, a fake voice, the real `createTableCore`, the real `createSongPlayer` and the real `createSceneApplier`
  - Generators: tempo 60 to 180; 1 to 6 Sections of 1 to 8 Bars; 1 to 4 Scenes with phrase lengths of 1 to 8 Bars (stretch rate 1 and a lock rate); a Scene change at every Section start
  - Assert: each listener time is `t0 + n × B`; each Section start is `t0 +` the sum of earlier bars × B (within 1e-6 s); the stop time is `t0 + total × B`; every `voice.start` time is on the Bar grid
  - Run the same song through the Song_Page wiring and the séance wiring (same `createSongPlayer(songPlayerOptionsOf(…))` factory) and assert identical Section starts and end time
  - Expected: FAIL on the code before task 9, PASS after
  - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

- [x] 12. Verify the exploration tests and preservation tests after the fix
  - **Property 2: Expected Behavior** - re-run the SAME tests from tasks 7 and 11. Expected: PASS
  - **Property 6: Preservation** - re-run the SAME tests from task 8. Expected: PASS
  - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 13. Update finished specs that encode the old behaviour (part 2)
  - Check boundary and song player tests in `song-builder`, `better-songs` and `the-program` (`onNextBoundary` timing) for assumptions that a restart counts as a Bar
  - Update only those tests, and add one line to each affected spec's `notes.md`
  - _Requirements: 3.3, 3.5_

- [x] 14. Run the checks for part 2
  - Run `npm test` (single run) and `npm run typecheck`. Both must pass
  - Confirm nothing changed under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`
  - Manual check for the owner, not a gate: the two DHB songs at 118 BPM on the dev server (Take 1 Section 2 lasts 16.27 s; Take 2 Sections 4 and 5 last 8.14 s each; the song ends at its last Bar line). Do not start the dev server from the agent

- [x] 15. Commit part 2
  - Stage the changed files by name
  - `git commit -m "song-timing (part 2): sections and the song end on the bar lines"`
  - Do not push

## Part 3: Section names on the Song_Page

- [x] 16. Write bug condition exploration tests for Section names
  - **Property 3: Bug Condition** - Section names
  - **CRITICAL**: These tests MUST FAIL on unfixed code
  - Canonicalise a Project with Scenes named Intro, Verse and "x y z". Assert the first two keep their names and the third becomes its letter
  - `sectionStripCells` for a Scene named Verse returns the name "Verse" and the letter
  - Run on UNFIXED code. Expected: FAIL (all names are letters)
  - _Requirements: 1.8_

- [x] 17. Write preservation property tests for sharing (BEFORE the fix)
  - **Property 7: Preservation** - sharing
  - Observe on UNFIXED code: for Projects whose Scene names are not in the form list, the canonical Project equals the output today, field by field
  - Property: Patch, Bank and Pad names and Guest titles are replaced with their Neutral_Default; a refused identifier is refused with the field kind only; a Project already stored with letters opens with letters
  - Check `P122` and `P123` (idempotence, Song_Id stability) still run as they are
  - Run on UNFIXED code. Expected: PASS
  - _Requirements: 3.8, 3.9_

- [x] 18. Fix the Section names

  - [x] 18.1 Add the fixed list
    - In `src/app/audio/sceneModel.ts` add `FORM_SCENE_NAMES = ["Intro", "Verse", "Chorus", "Break"] as const` and `isFormSceneName(name)`
    - In `starter.ts` make `STARTER_SCENE_NAMES` the re-exported `FORM_SCENE_NAMES`. `sharedProject.ts` must not import `starter.ts`
    - _Requirements: 2.9, 2.11_

  - [x] 18.2 Canonicalise
    - In `sharedProject.ts` set the Scene name to `isFormSceneName(s.name) ? s.name : (SCENE_LETTERS[i] ?? s.name)`. Exact, case-sensitive match
    - No Worker edit: `postSong` uses the same function
    - _Bug_Condition: isBugCondition_names(input)_
    - _Expected_Behavior: form names kept, every other name replaced by its letter, idempotent_
    - _Preservation: all other canonicalisation fields unchanged_
    - _Requirements: 2.10, 2.11, 3.8, 3.9_

  - [x] 18.3 Show the names on the strip
    - Add `sceneLetter` to `SectionCell` in `sectionStripText.ts`. Set `sceneName = isFormSceneName(scene.name) ? scene.name : sceneLetter`
    - In `SectionStrip.tsx` render the name, and when `sceneName !== sceneLetter` a secondary `<span className="sstrip-letter">` reading `Scene {letter}`
    - In `songpage.css` style `.sstrip-letter` with `--parchment-3`, `--text-small` and spacing tokens only. No colour literals
    - Leave `sectionAnnouncement` unchanged
    - _Requirements: 2.9, 2.10_

  - [x] 18.4 Verify the exploration tests now pass
    - **Property 3: Expected Behavior** - Section names
    - Re-run the SAME tests from task 16. Expected: PASS
    - _Requirements: 2.9, 2.10, 2.11_

  - [x] 18.5 Verify preservation tests still pass
    - **Property 7: Preservation** - sharing
    - Re-run the SAME tests from task 17. Expected: PASS

- [x] 19. Add the unit and integration tests for Section names
  - `canonicalizeSharedProject`: each form name kept; other names and case variants replaced; a refused identifier still refused first
  - `sectionStripCells`: form name with letter, letter only, missing Scene
  - Property: the output name is always in `FORM_SCENE_NAMES` or `SCENE_LETTERS`
  - `SongPageTable.test.tsx`: the strip shows names and letters
  - Worker post test (harness of `starterSongsPost.test.ts`): a starter song stores form names, the same Project posted twice gives one id, a free-text Scene name is stored as its letter
  - Check `withoutFreeText` in `tests/app/audio/starterSongs.ts` and apply the same rule if it strips Scene names
  - Do not edit `tests/worker/config.test.ts`
  - _Requirements: 2.9, 2.10, 2.11, 3.8_

- [x] 20. Update finished specs that encode the old behaviour (part 3)
  - `P120` line 69 expects every name to be the letter. Update it so a form-list name is kept, and its "texts do not matter" property draws free text from outside the list
  - Add one line to `song-sharing/notes.md` (R4: "Scene name is the Scene letter" now has the form-name exception)
  - _Requirements: 3.8, 3.9_

- [x] 21. Run the checks for part 3
  - Run `npm test` (single run) and `npm run typecheck`. Both must pass
  - Confirm nothing changed under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`

- [x] 22. Commit part 3
  - Stage the changed files by name
  - `git commit -m "song-timing (part 3): the song page shows Intro, Verse, Chorus and Break"`
  - Do not push

## Part 4: the Song Shelf form label

- [x] 23. Write bug condition exploration tests for the shelf label
  - **Property 4: Bug Condition** - Shelf form label
  - **CRITICAL**: These tests MUST FAIL on unfixed code
  - `formOfTake` on a blues crate gives `"starter"`, and on a non-blues crate gives `"starter"`
  - `formLabel("starter")` gives "Starter"; the row text reads "Starter · 32 bars"
  - Run on UNFIXED code. Expected: FAIL (`"blues"` and "12-bar blues")
  - _Requirements: 1.9_

- [x] 24. Write preservation property tests for the shelf (BEFORE the fix)
  - **Property 8: Preservation** - shelf
  - Observe on UNFIXED code the parse, serialise and label of rows with form `null`, `"blues"`, `"aaba"` and `"verse-chorus"`
  - Property: for any Shelf_Index with those forms, parse and serialise round-trip unchanged and each row is labelled as observed ("12-bar blues", "AABA", "Verse and chorus", "No form set")
  - A pre-fix saved text with each old form is still accepted
  - Run on UNFIXED code. Expected: PASS
  - _Requirements: 3.10, 3.11_

- [x] 25. Fix the shelf label

  - [x] 25.1 Implement the fix
    - `src/app/audio/shelf.ts`: `ShelfForm` becomes `"blues" | "aaba" | "verse-chorus" | "starter" | null`, and the `FORMS` list gets `"starter"`. `SHELF_SCHEMA_VERSION` stays 1
    - `SongShelf.tsx`: `FORM_TEXT` gets `starter: "Starter"`
    - `SeanceTable.tsx`: `formOfTake` returns `"starter"` for every crate and stops reading `input.recordStyle`
    - `tests/app/generators.ts`: add `"starter"` to the `shelfForm` `constantFrom` list. Add it to the list in `P97` as well
    - _Bug_Condition: isBugCondition_label(input)_
    - _Expected_Behavior: "Starter · N bars" with N the real bar count_
    - _Preservation: old forms and null accepted and labelled as before_
    - _Requirements: 2.12, 3.10, 3.11_

  - [x] 25.2 Verify the exploration tests now pass
    - **Property 4: Expected Behavior** - Shelf form label
    - Re-run the SAME tests from task 23. Expected: PASS
    - _Requirements: 2.12_

  - [x] 25.3 Verify preservation tests still pass
    - **Property 8: Preservation** - shelf
    - Re-run the SAME tests from task 24. Expected: PASS

- [x] 26. Add the unit and component tests for the shelf
  - `parseShelfText` accepts a `"starter"` row; each old form still parses
  - `SongShelf.test.tsx`: a starter row reads "Starter · 32 bars" and its aria label reads "Take 2, Starter, 32 bars, edited …"; rows with old forms read as before
  - _Requirements: 2.12, 3.10, 3.11_

- [x] 27. Update finished specs that encode the old behaviour (part 4)
  - Check `better-songs` and `first-visit` tests for a starter expected to read "12-bar blues" or "Verse and chorus"
  - Update only those tests, and add one line to each affected spec's `notes.md`
  - _Requirements: 3.10_

- [x] 28. Run the checks for part 4
  - Run `npm test` (single run) and `npm run typecheck`. Both must pass
  - Confirm nothing changed under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`

- [x] 29. Commit part 4
  - Stage the changed files by name
  - `git commit -m "song-timing (part 4): a starter is labelled Starter on the song shelf"`
  - Do not push

- [x] 30. Checkpoint - Ensure all tests pass
  - Run `npm test` and `npm run typecheck` once more on the final commit
  - Confirm four commits, none pushed, and no change under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`
  - Ask the user if questions arise

## Part 5: the tempo stored by Share

- [x] 31. Write bug condition exploration test for the Share tempo
  - **Property 9: Bug Condition** - Share tempo
  - **CRITICAL**: This test MUST FAIL on unfixed code. Do not fix the test or the code when it fails.
  - Bug condition: a share is made while the table tempo (118) differs from the stored Project tempo (90), for example after a starter at 118
  - Test the Project the séance hands to the Share_Control through the pure helper `projectWithLiveTempo(project, tempo)`: for a Project stored at tempo 90 and table tempo 118, the result has `tempo = clampTempo(118)`
  - Add a ShareControl post check: the body posted to the Worker carries tempo 118, not 90
  - Run on UNFIXED code. Expected: FAIL (the helper does not exist, and the posted tempo is 90). Document the counterexample
  - _Requirements: 1.10, 2.13_

- [x] 32. Write preservation property tests for the file export and sharing (BEFORE the fix)
  - **Property 10: Preservation** - export tempo and canonicalisation
  - **IMPORTANT**: Observation first. Run on UNFIXED code
  - Observe: the file export (`projectForFile`) carries `clampTempo(state.tempo)`
  - Observe: `shareProjectText` replaces free-text fields (Patch, Bank and Pad names, Guest titles) with their Neutral_Default and refuses an out-of-shape identifier with the field kind only
  - Write property tests: for any Project and tempo, the file export tempo is `clampTempo(tempo)`; for any Project, `shareProjectText` output is canonical and refusals are unchanged
  - Run on UNFIXED code. Expected: PASS
  - _Requirements: 3.13, 3.14_

- [x] 33. Fix the tempo stored by Share

  - [x] 33.1 Implement the fix
    - In `src/app/lib/projectState.ts` add the pure helper `projectWithLiveTempo(project, tempo)` returning `{ ...project, tempo: clampTempo(tempo) }`
    - In `src/app/screens/SeanceTable/SeanceTable.tsx` use it for both `projectForFile` and the Share_Control's `projectText` getter, so one helper builds the Project for the file export and for Share
    - Do not change `shareProjectText` or the Worker. Songs already stored keep their tempo
    - _Bug_Condition: isBugCondition_shareTempo(input) where clampTempo(table.tempo) != project.tempo at the moment Share is pressed_
    - _Expected_Behavior: the shared Project's tempo = clampTempo(the table's live tempo); file export and Share build the Project with the same helper_
    - _Preservation: file export tempo, canonicalisation and refusals unchanged; songs shared before this fix keep their stored tempo_
    - _Requirements: 2.13, 3.13, 3.14_

  - [x] 33.2 Verify the bug condition exploration test now passes
    - **Property 9: Expected Behavior** - Share tempo
    - Re-run the SAME test from task 31. Expected: PASS
    - _Requirements: 2.13_

  - [x] 33.3 Verify preservation tests still pass
    - **Property 10: Preservation** - export tempo and canonicalisation
    - Re-run the SAME tests from task 32. Expected: PASS

- [x] 34. Update the finished spec that encodes the old Share wiring
  - In `tests/app/components/ShareControl.test.tsx`, the "ShareControl in the séance table" test pins the old wiring with a regex. Update the regex to match `projectWithLiveTempo`
  - Add one line to `.kiro/specs/song-sharing/notes.md` saying what changed and why (Share now sends the table's live tempo)
  - _Requirements: 2.13, 3.13_

- [x] 35. Run the checks for part 5
  - Run `npm test` (single run) and `npm run typecheck`. Both must pass
  - Confirm `git status` shows nothing under `src/rights`, `tests/rights` or `tests/worker/config.test.ts`

- [x] 36. Commit part 5
  - Stage the changed files by name
  - `git commit -m "song-timing (part 5): a shared song keeps its tempo"`
  - Do not push

## Notes

- Out of scope: mapping Shelf rows saved before the fix (`"blues"`, `"verse-chorus"`) to `"starter"`.
- Check the P number with a directory listing before creating the Part 2 property test. P155 is next free at the time of writing.
- Part 3 changes the canonical text of songs with form-named Scenes, so their Song_Id differs from the same song shared before. Stored songs are never rewritten.
- Run test commands as single runs (`npm test`), never in watch mode.
- Songs shared before part 5 keep tempo 90. The owner re-shares the six Listening Room songs, then updates `featuredSongs.ts` with the new ids (outside this spec).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3.1"] },
    { "id": 2, "tasks": ["3.2", "3.3", "4"] },
    { "id": 3, "tasks": ["5"] },
    { "id": 4, "tasks": ["6"] },
    { "id": 5, "tasks": ["7", "8"] },
    { "id": 6, "tasks": ["9.1"] },
    { "id": 7, "tasks": ["9.2", "9.3"] },
    { "id": 8, "tasks": ["9.4"] },
    { "id": 9, "tasks": ["10", "11"] },
    { "id": 10, "tasks": ["12", "13"] },
    { "id": 11, "tasks": ["14"] },
    { "id": 12, "tasks": ["15"] },
    { "id": 13, "tasks": ["16", "17"] },
    { "id": 14, "tasks": ["18.1"] },
    { "id": 15, "tasks": ["18.2", "18.3"] },
    { "id": 16, "tasks": ["18.4", "18.5", "19", "20"] },
    { "id": 17, "tasks": ["21"] },
    { "id": 18, "tasks": ["22"] },
    { "id": 19, "tasks": ["23", "24"] },
    { "id": 20, "tasks": ["25.1"] },
    { "id": 21, "tasks": ["25.2", "25.3", "26", "27"] },
    { "id": 22, "tasks": ["28"] },
    { "id": 23, "tasks": ["29"] },
    { "id": 24, "tasks": ["30"] },
    { "id": 25, "tasks": ["31", "32"] },
    { "id": 26, "tasks": ["33.1"] },
    { "id": 27, "tasks": ["33.2", "33.3", "34"] },
    { "id": 28, "tasks": ["35"] },
    { "id": 29, "tasks": ["36"] }
  ]
}
```
