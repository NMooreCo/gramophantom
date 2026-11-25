# Implementation Plan: Song Shelf

## Overview

Seven steps, in order: freeze today's behaviour, the pure shelf model, the Take planner, the store and migration, the hooks and the panel, bounce names, then the checks and notes. Pure modules go under `src/app/audio/`, storage under `src/app/lib/`, hooks and screens under `src/app/screens/SeanceTable/`. The language is TypeScript in strict mode (no `any`). Property tests are `tests/app/P<N>-<slug>.property.test.ts`, at least 100 cases each, numbered from P89, with shared generators in `tests/app/generators.ts`.

## Standing rules for every task

- Run commands in PowerShell 7 only, one command per line, in the foreground. No `Start-Process`, no `Start-Sleep`, and no log file written into the repository (do not redirect output to a file in the repo).
- Run tests once with `npx vitest --run <path>`, never in watch mode. Typecheck with `npm run typecheck`.
- No edits under `src/rights/` or `tests/rights/`. No `cf deploy`, nothing `--remote`, no git commit, no `cloudflare.config.ts` change.
- No new dependency. Colours come from `src/app/styles/tokens.css` only; a new token goes into that file first, with its contrast pair in the existing contrast test.
- Do not edit `fileName.ts`, `exportFileName`, `projectSchema.ts` (the Project_File schema), `chop.ts` or the Provenance_File text path.
- Take 1 output must not change. Never weaken an existing assertion. Edit an existing test only where this spec changes its subject, and write the edit into `.kiro/specs/song-shelf/notes.md` first.
- No slurs, artist photos, label logos or performer names anywhere, including test data and default names.
- No sub-agent of the kirocrew family is used for any task.
- If a task would break one of these rules, leave it open and record the task and the rule in `notes.md`.

## Tasks

- [x] 1. Freeze today's behaviour and measure
  - [x] 1.1 Capture the Legacy_Starter and the golden fixture before any source edit
    - Copy `src/app/audio/starter.ts` to `tests/app/audio/starterLegacy.ts` unchanged apart from its import paths and the export name `buildStarterLegacy`. It must not be imported by `src/`.
    - Add `scripts/capture-starter-golden.ts` (runs with `tsx`, typechecks under `tsconfig.cli.json`) that serializes `buildStarter` for 12 fixed inputs (blues, dance-band, stage-and-parlor, hot-jazz and no crate; with and without key, phrase and greyed stems; tempos 60, 92, 180) into `tests/app/fixtures/starter-take1-golden.json`. Fixed inputs only: no clock, no random. Run it once with `npx tsx scripts/capture-starter-golden.ts`.
    - _Requirements: 6.3, 6.6_
  - [x] 1.2 Baseline and size measurement, and create `notes.md`
    - Run `npm run typecheck` and then `npm test`, and record the results in `.kiro/specs/song-shelf/notes.md`.
    - Measure the serialized `ProjectFile` size of Take 1 and of the longest Take once task 3 exists; for now record Take 1's size for the Check_Record (serialize `buildStarter` output through `serializeProject` in a throwaway `npx tsx -e` expression, no file written). Record the figure and the cap decision (12, or lower if a Project is over 100 KB).
    - Put in `notes.md` the "Existing tests that change" table with the tests named in the design, to be filled as edits are made, and a section for deviations and results.
    - _Requirements: 5.10, 13.6_

- [x] 2. The shelf model (pure)
  - [x] 2.1 Implement `src/app/audio/shelf.ts`
    - Types and constants from the design (`SHELF_CAP` 12, `SONG_NAME_MAX` 40, format and version), `emptyShelf`, `parseShelfText` (never throws, refuses wrong format, version, record id, duplicate ids, `active` not listed, counters out of range, names out of range), `serializeShelf` (fixed key order), `barsOf`, `cleanSongName`, `addSong`, `addTake`, `duplicateSong`, `renameSong`, `switchSong`, `deleteSong`, `restoreSong`, `touchSong`, `hearPlan`. No clock: callers pass the time. Add the file to the explicit list in `tests/app/audio/purity.test.ts`.
    - _Requirements: 1.3, 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.8, 3.14, 4.2, 5.8, 9.7_
  - [x] 2.2 Write property test for shelf operations
    - **Property 93: Shelf operations keep their invariants**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.8, 3.14, 5.8**
    - File `tests/app/P93-shelf-operations.property.test.ts`. Add `shelfIndex()` and a shelf-operation sequence to `tests/app/generators.ts`.
  - [x] 2.3 Write property test for the Shelf_Index round-trip
    - **Property 94: Shelf_Index round-trip and a validator that never throws**
    - **Validates: Requirements 4.2, 4.13**
    - File `tests/app/P94-shelf-round-trip.property.test.ts`, including arbitrary strings and JSON values as input.
  - [x] 2.4 Write property test for the "Hear it built" decision
    - **Property 97: "Hear it built" never overwrites**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**
    - File `tests/app/P97-hear-never-overwrites.property.test.ts`.

- [x] 3. Checkpoint - shelf model
  - Run `npm run typecheck`, then `npx vitest --run tests/app/audio tests/app/P93-shelf-operations.property.test.ts tests/app/P94-shelf-round-trip.property.test.ts tests/app/P97-hear-never-overwrites.property.test.ts`. Ensure all tests pass, ask the user if questions arise.

- [x] 4. Takes
  - [x] 4.1 Implement `src/app/audio/starterTake.ts`
    - `normalizeTake`, the drum tables (4 patterns each for Intro, Verse and Chorus, index 0 equal to today's `INTRO_HITS`, `VERSE_HITS`, `CHORUS_HITS`), the Variant_Table per family (at least 12 layouts besides Take 1's for blues, and for each of `aaba` and `verse-chorus`; whole Bars; at most 64 Bars and 24 Sections), `takePlan(input, take)` returning `null` for Take 1, and the distinct-by-construction walk (`start`, and the smallest `step` from 5 coprime with N). Add the file to the purity list.
    - _Requirements: 6.1, 6.2, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.10, 7.11, 7.12, 8.3_
  - [x] 4.2 Wire takes into `buildStarter`
    - Add `take?: number` to `StarterInput`. Keep every existing line and draw of the Take 1 path as it is. For a plan, use the take PRNG for the form and Sections, the lead spirit, the Patches (checked against `FACTORY_PRESETS`), `bassPart` and `melodyPart` notes, pad picks, drum variants and `overrides.fill` seeds on the Sections that end a Pair. Build chords with `starterChords`. Do not edit `starterChords.ts` or `starterBanks.ts`.
    - _Requirements: 6.5, 6.7, 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.13, 8.7_
  - [x] 4.3 Write property test for Take 1
    - **Property 89: Take 1 equals today's starter**
    - **Validates: Requirements 6.1, 6.3, 6.4, 6.5**
    - File `tests/app/P89-take-one-unchanged.property.test.ts`, comparing serialized output with `buildStarterLegacy`. Also add `tests/app/audio/starterGolden.test.ts` that compares Take 1 with `starter-take1-golden.json`. Add a `starterInput()` generator covering no key, no phrase, greyed and absent stems, every crate, tempo 60 to 180.
  - [x] 4.4 Write property test for determinism
    - **Property 90: Takes are deterministic and pure**
    - **Validates: Requirements 6.7, 8.1**
    - File `tests/app/P90-take-deterministic.property.test.ts`.
  - [x] 4.5 Write property test for distinct takes
    - **Property 91: Takes 1 to 8 are mostly distinct**
    - **Validates: Requirements 7.3, 7.4, 8.2, 8.3**
    - File `tests/app/P91-takes-distinct.property.test.ts`. Add `tests/app/audio/starterTake.test.ts`: the Variant_Table entries are distinct and within limits, every preset id exists, and 8 distinct Arrangements on the fixed golden inputs.
  - [x] 4.6 Write property test for take invariants
    - **Property 92: Every take keeps the song invariants**
    - **Validates: Requirements 7.1, 7.2, 7.9, 7.10, 7.11, 7.12, 7.13, 8.4, 8.5, 8.6, 8.7**
    - File `tests/app/P92-take-invariants.property.test.ts`, for Take_Numbers 1 to 40 and a few above, including the Project_File validation.
  - [x] 4.7 Update the measurement in `notes.md`
    - Re-measure the longest Take's `ProjectFile` size and confirm or lower `SHELF_CAP`.
    - _Requirements: 5.10_

- [x] 5. Checkpoint - takes
  - Run `npm run typecheck`, then `npx vitest --run tests/app/audio tests/app/P89-take-one-unchanged.property.test.ts tests/app/P90-take-deterministic.property.test.ts tests/app/P91-takes-distinct.property.test.ts tests/app/P92-take-invariants.property.test.ts`. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Storage and migration
  - [x] 6.1 Implement `src/app/lib/shelfStore.ts` and extend `store.ts`
    - Add optional `length` and `key(i)` to `StorageLike`. Implement `loadShelf`, `loadSong`, `saveSong`, `commitShelf`, `createSong` and `removeSongEntry` with the key layout, write order, migration steps (write entry, write index, read back, then remove the old key), set-aside paths and key-scan recovery from the design. Make `createLocalStore` return both the old and the new functions. `loadProject`, `saveProject` and the Patch_Library functions keep working as they are.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 6.2 Write property test for migration
    - **Property 95: Migration loses nothing**
    - **Validates: Requirements 4.4, 4.5, 4.8, 4.12**
    - File `tests/app/P95-shelf-migration.property.test.ts`, plus `tests/app/lib/shelfStore.test.ts` for each migration step, the unreadable old value, set-aside of a song, a row with no entry, an unreadable index with and without key listing.
  - [x] 6.3 Write property test for failed writes
    - **Property 96: A failed write leaves the last good state**
    - **Validates: Requirements 4.6, 4.9, 4.10, 5.6, 5.7, 5.11**
    - File `tests/app/P96-shelf-failed-writes.property.test.ts`, with a fake storage that fails the k-th write for every k.

- [x] 7. Checkpoint - storage
  - Run `npm run typecheck`, then `npx vitest --run tests/app/lib tests/app/P95-shelf-migration.property.test.ts tests/app/P96-shelf-failed-writes.property.test.ts`. Confirm an existing single Project loads as the first song. Ensure all tests pass, ask the user if questions arise.

- [x] 8. Hooks, panel and wiring
  - [x] 8.1 Add `useShelf.ts` and change `useProject.ts`
    - `useShelf` with an injected clock, the Undo_Stack (at most 12, page state only), the actions of the design, `createFromDraft` and the status text. `useProject` gains a `songId` option, saves through `saveSong`, reports the saved Bar count and time, and `replaceProject` takes `{ save: false }` so a switch does not change the edited time. A Draft saves nothing until its first change.
    - _Requirements: 2.1, 2.2, 2.4, 3.5, 3.10, 3.12, 3.13, 5.6, 5.7_
  - [x] 8.2 Write the `SongShelf.tsx` panel and `songshelf.css`
    - List, roving focus, active row mark, count, actions with the song's name in their labels, inline rename, Shelf_Status line with Undo, full-shelf state, Active_Song name beside the Mode_Bar in Listen and Play. Tokens only; add `--shelf-row-h` and `--shelf-list-h` first if needed. Reserved heights and an internal scroll so nothing shifts. Reduced motion is a fade of at most 300 ms.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 3.11, 5.9, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11_
  - [x] 8.3 Wire `SeanceTable.tsx`
    - Show the panel in Arrange mode; switch through the import path (stop the Song_Player, flush, replace without saving, `importTick`); `hearPlan` replaces the `hasContent` branch of "Hear it built"; the Write another take button and "Summon a starter" pass the Take_Counter value as `take`, raise it, and record take and form; keep the no-spirits landing as it is. Everything new is imported from files that only the Seance_Chunk reaches.
    - _Requirements: 2.6, 3.2, 3.5, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.8, 9.9, 12.1, 12.4_
  - [x] 8.4 Write component tests for the shelf
    - `tests/app/components/SongShelf.test.tsx` with the scanner: roles, names, `aria-current`, keys (arrows, Home, End, Enter, Space), rename (Enter, Escape, refusals), delete and Undo focus, the full shelf, status messages, long names. A hook test for `useProject` that a switch leaves the edited time unchanged and an edit sets it. A wiring test for "Hear it built" on an empty shelf, a shelf with songs, a full shelf and a migrated record.
    - _Requirements: 3.4, 3.9, 3.13, 9.1, 9.2, 9.4, 9.5, 11.3, 11.4, 11.5, 11.6, 11.12_
  - [x] 8.5 Update existing tests whose subject changed
    - List each in `notes.md` before editing: tests that mount the table with a fake Store, and the first-visit test that expects "Playing your song" on a record with content. No assertion is weakened.
    - _Requirements: 9.2_

- [x] 9. Checkpoint - shelf in the app
  - Run `npm run typecheck`, then `npx vitest --run tests/app`. Ensure all tests pass, ask the user if questions arise.

- [x] 10. Bounce names
  - [x] 10.1 Implement `src/app/audio/songTag.ts` and use it in the bounce paths
    - `songTag` and `bounceKind` as in the design. `bounceRun.ts` and `bounceDeliver.ts` build every `kind` through `bounceKind` (song, song-stems, song-<track>, provenance). Leave the Provenance_File text and the bounce audio unchanged. Add the file to the purity list.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_
  - [x] 10.2 Write property test for the Song_Tag
    - **Property 98: Song_Tags are safe, short and distinct by take**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.6**
    - File `tests/app/P98-song-tag.property.test.ts`, plus a test that the Provenance_File content for the same record is byte-identical with and without a Song_Tag.
  - [x] 10.3 Update bounce tests whose file names changed
    - List each in `notes.md` first; no audio assertion changes.
    - _Requirements: 10.1, 10.5_

- [x] 11. Browser scenario and script changes
  - [x] 11.1 Write `scripts/song-shelf-checks.ts`
    - Same style as `scripts/the-program-checks.ts`: Edge through `playwright-core` against the Dev_Server at `http://localhost:5173`, no other origin, starts no server. Output folder is `GRAMOPHANTOM_CHECKS_DIR` when set, else `.kiro/specs/song-shelf/checks/`. Scenario on the Check_Record: write three Takes through "Write another take", rename one, delete one and press Undo, reload and find all three rows, bounce one and check the downloaded names hold the Song_Tag. Also check: the shelf is one Tab stop, keyboard switching works, no horizontal page scroll, controls are at least 44 by 44 px at 360 wide, and the layout-shift observer reports 0 for the shelf. A viewport screenshot of the shelf at 1280 by 800, 768 by 1024 and 360 by 780 into the output folder, and `shelf-results.json`.
    - _Requirements: 11.9, 11.10, 13.3, 13.4_
  - [x] 11.2 Let the guest-scenario script honour `GRAMOPHANTOM_CHECKS_DIR`
    - `scripts/check-guest-scenario.ts` has a fixed output folder. Make it use the variable when set, with the old folder as the default, and nothing else changes.
    - _Requirements: 13.2_

- [x] 12. Final checks, one at a time, in this order
  - [x] 12.1 Static and build checks
    - Run each alone in the foreground, and fix failures before the next: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`. `check:bundle` must pass with no budget change.
    - _Requirements: 12.2, 12.3, 13.1_
  - [x] 12.2 Browser checks
    - The scripts need the Dev_Server on port 5173 and start none. Check it with `Invoke-WebRequest http://localhost:5173/` first. If it is not running, start `npm run dev` with the background process tool (not `Start-Process`), and stop it when this task ends; record that in `notes.md`.
    - Point every script that supports it at the Checks_Folder in the same command, for example `$env:GRAMOPHANTOM_CHECKS_DIR = "$PWD\.kiro\specs\song-shelf\checks"; npx tsx scripts/check-browser.ts`, so earlier specs' records stay as they are. Run one at a time: `npx tsx scripts/check-browser.ts`, `npx tsx scripts/look-v2-shots.ts`, `npx tsx scripts/first-visit-checks.ts`, `npx tsx scripts/check-guest-scenario.ts`, `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/song-shelf/checks`, and `npx tsx scripts/song-shelf-checks.ts`.
    - A failing check is a bug to fix, not a result to record. If a check fails because the app is correct and the expectation is out of date, change it only for the subject this spec changed and list it in `notes.md`.
    - _Requirements: 13.2, 13.3, 13.4, 13.5_

- [x] 13. Notes, tick and stop
  - [x] 13.1 Write `notes.md`, tick the tasks, report and stop
    - `notes.md` in the spec folder holds: the baseline, the measured Project sizes and the cap decision, every existing test or script changed, the result of every check in task 12 with its counts, the screenshots written, whether the Dev_Server was started and stopped, and every deviation from the requirements or the design. Tick every finished task in this file. Report the result and stop; no follow-up refactor.
    - _Requirements: 13.5, 13.6_

- [x] 14. Follow-ups after review (commit 6187f91)

  - [x] 14.1 Find and fix the flaky property
    - One full `npm test` run failed a fast-check property with `{ seed: 268837200, path: "61", endOnFailure: true }`. Replay that seed with `fc.configureGlobal` in a temporary setup file and a temporary vitest config that extends the repo's, both kept in `%TEMP%` (vitest has no `--setupFiles` CLI flag). Find the property, fix the root cause in the code or in an arbitrary that generates invalid input, without weakening what the property asserts. Record the counterexample and the fix in `notes.md` under "Follow-ups". Delete the temp files afterwards.

  - [x] 14.2 Song_Tag does not repeat the take
    - When the reduced Song_Name already ends with `take-<n>` for the song's own take number, do not append `-take-<n>` again, so a song named "Take 1" gives `song-take-1`. P98 must still hold (different takes give different tags). Add an example test.
    - _Requirements: 10.2_

  - [x] 14.3 Fit the edited time at 360 px
    - The details line cuts the date ("25 No…") at 360 px wide. Make it fit (own line or a shorter form on narrow screens). Keep `--shelf-row-h`, or change it with a reason in `notes.md`. No layout shift, controls stay at least 44 px.

  - [x] 14.4 Size the list to its songs
    - The list reserves six rows, which leaves a blank area for three songs. Size it to the songs it holds, up to six rows, then scroll inside. Growth after the user adds a song is allowed; loading the shelf must stay free of layout shift.

  - [x] 14.5 Re-run the checks and add the Follow-ups section
    - One at a time in the foreground: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, then `npx tsx scripts/song-shelf-checks.ts --out .kiro/specs/song-shelf/checks` with screenshots at 1280, 768 and 360. Add a short "Follow-ups" section to `notes.md` with the results. Report and stop.
## Notes

- Take 1 is the existing code path with no change, so P89 should pass without touching `starter.ts` logic; if it fails, the fix is in the new code.
- A migrated record's "Hear it built" adds Take 1 as a second song by design (requirement 9.5).
- Property numbers P89 to P98 are in this spec; P99 and up are free for later work.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "4.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "4.2", "6.1"] },
    { "id": 3, "tasks": ["4.3", "4.4", "4.5", "4.6", "6.2", "6.3", "10.1"] },
    { "id": 4, "tasks": ["4.7", "8.1", "8.2", "10.2"] },
    { "id": 5, "tasks": ["8.3", "10.3"] },
    { "id": 6, "tasks": ["8.4", "8.5", "11.1", "11.2"] },
    { "id": 7, "tasks": ["12.1"] },
    { "id": 8, "tasks": ["12.2"] },
    { "id": 9, "tasks": ["13.1"] }
  ]
}
```
