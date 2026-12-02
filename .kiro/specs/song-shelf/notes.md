# Song Shelf: notes

## Summary (task 13.1)

**Checks (all passed).**
- Baseline before any `src/` edit: typecheck passed; `npm test` 256 files, 2315 tests.
- Final, task 12.1: `npm run typecheck`, `npm test` (272 files, 2435 tests, 1 todo), `npm run build`, `npm run check:bundle` (entry 85,223 B gzip against a 93,184 B budget, no budget change), `npm run check:licenses`.
- After the 12.2 fixes: typecheck, `npm test` (272 files, 2436 tests, 1 todo), build and bundle check passed again.
- Browser checks (12.2), final runs: `check-browser.ts` 44/44 and song-builder 77/77; `look-v2-shots.ts` all shots OK; first-visit 53/53; `check-guest-scenario.ts` 103/103; `song-shelf-checks.ts` passed at all three sizes; `first-load-check.ts` passed (JS before idle 85,268 B against 85,273 B before this spec; CLS 0).
- Cap decision: `SHELF_CAP` stays 12. The largest Take is about 16.5 KB.

**Properties P89 to P98** (all in `tests/app/`, all passing in the full run):
- P89 `P89-take-one-unchanged.property.test.ts`, plus `audio/starterGolden.test.ts`
- P90 `P90-take-deterministic.property.test.ts`
- P91 `P91-takes-distinct.property.test.ts`, plus `audio/starterTake.test.ts`
- P92 `P92-take-invariants.property.test.ts`
- P93 `P93-shelf-operations.property.test.ts`
- P94 `P94-shelf-round-trip.property.test.ts`
- P95 `P95-shelf-migration.property.test.ts`, plus `lib/shelfStore.test.ts`
- P96 `P96-shelf-failed-writes.property.test.ts`
- P97 `P97-hear-never-overwrites.property.test.ts`
- P98 `P98-song-tag.property.test.ts`

**Deviations (all in one place; detail in "Deviations and results" and the 12.2 section).**
- Drum tables duplicate today's pattern at index 0 instead of importing it; P89 checks they match.
- `overrides.fill` is a list of `{ section, seed }`; the plan has a `noteSeed`; with lead `original` the Intro unmutes the Reference_Lane.
- `store.ts` and `shelfStore.ts` import cycle removed (`storageKeys.ts` is new).
- `useShelf` has extra members beyond the design list.
- Song_Shelf row height is 64 px, not 48.
- If an added Take cannot be stored, the open song plays instead of the Take (design R9.9 says play from memory), so the open song is never overwritten.
- Scene bounce names also take the Song_Tag.
- Shelf CSS classes renamed from `.ss-*` to `.sh-*` after a collision with the Scene strip.
- First-visit and first-load check outputs go to subfolders, not the one folder named in the task.
- The Song_Tag for a song named "Take 1" repeated "take-1" (R10.2); resolved by follow-up item 2 (now `song-take-1.wav`).
- `src/` fix for the Draft-saved-on-load problem (`useProject`, `useScenes`, `SeanceTable`), made by the task agent within the spec's scope (R1.7, R9.1), flagged for owner review.

**Dev_Server.** The server on port 5173 was already running and was left running. None was started or stopped.

**Owner-approved.** The take counter and the migrated-record behaviour (Take 1 added as a second song on "Hear it built", R9.5) were approved by the owner.

**Open points for the owner.**
- Review the `src/` fix for the Draft-saved-on-load problem (see fix 2 under task 12.2); it was not approved beforehand.
- The entry-chunk size before this spec was not recorded; "unchanged" rests on the placement check and the first-load figures.
- (Resolved by follow-up item 2.) The repeated "take-1" in the tag for a song named "Take 1" is gone.

## Baseline (task 1.2, before any source edit under `src/`)

Taken after task 1.1 (Legacy_Starter copy, golden fixture script and fixture).

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (exit 0): `tsc --noEmit` for the app, worker, cli and spike configs |
| `npm test` | Passed (exit 0): 256 test files passed, 2315 tests passed, 1 todo, about 101 s |

## Project size and the cap decision

Measured by building `buildStarter` Take 1 into a `ProjectFile` (4 Scenes padded to the 8 slots, Pad_Banks, 6 Sections, no embedded Patches since the starter uses Factory_Presets only, no Guest_Entries), then `serializeProject`, in a throwaway `npx tsx -e` expression. No file was written. Each output also passed `parseProjectText`. Input: record id `columbia-14093-d-down-home-blues` (the Check_Record), key G major, a phrase of 1.6 s, four live stems (voice, band, cornet, original), tempo 92, and 16 transient slices per Lane.

| Case | Bars | Sections | Serialized size |
|---|---|---|---|
| Take 1, blues crate | 28 | 6 | 16,535 bytes (about 16.1 KB) |
| Take 1, other crate (verse and chorus) | 20 | 6 | 16,503 bytes (about 16.1 KB) |
| Take 1, blues crate, no `lanes` (equal slices) | 28 | 6 | 16,535 bytes |

**Longest Take (task 4.7).** Same input and method as above, over `buildStarter` with `take` 1 to 60, 100, 500 and 9999, for the crates blues, dance-band, hot-jazz, stage-and-parlor and none (315 Projects, same throwaway `npx tsx -e` expression, no file written). All 315 passed `parseProjectText`. The largest was Take 35 of the dance-band crate: 42 Bars, 11 Sections, 16,920 bytes (about 16.5 KB), 2 percent above Take 1. The Take_Max_Bars (64) and Take_Max_Sections (24) limits add only a few dozen bytes per Section, so even a Take at those limits stays far below 100 KB.

**Cap decision: keep `SHELF_CAP` at 12.** No Project is near the 100 KB line (the largest is about 17 percent of it). Twelve songs of about 17 KB are about 200 KB for one record, about 4 percent of the roughly 5 MB `localStorage` quota of the origin. Not lowered.

## Existing tests that change

Filled in as edits are made. Each row is written here before the edit.

| Test or script | Why its subject changes | Task | Status |
|---|---|---|---|
| `tests/app/audio/purity.test.ts` | Explicit file list gains `shelf.ts`, `starterTake.ts` and `songTag.ts` (a list addition, no assertion changed) | 2.1, 4.1, 10.1 | 2.1: no edit needed. The test already scans every `.ts` file in `src/app/audio` with `readdirSync`, so `shelf.ts` is covered and passes. 4.1 and 10.1 are covered the same way, since both files sit in `src/app/audio`. |
| Tests that mount `SeanceTable` with a fake Store | The Store gains the shelf functions | 8.5 | No edit needed. Full `npm test` passed with the fake Stores unchanged (the shelf functions are optional on the Store, and `useProject` keeps the old path when `songId` is `undefined`). |
| First-visit test expecting "Playing your song" on a record with content | "Hear it built" now follows `hearPlan` and adds a Take | 8.5 | No edit needed. No existing test fails. The screens tests render `Table` statically, so the effect is not run; the new `shelf-wiring.test.tsx` (8.4) covers the `hearPlan` branches. |
| Tests that assert on the Program view or storage keys | Song entries live under new keys | 8.5 | No edit needed. All pass; the old single-Project key still loads as the first song. |
| Bounce tests that assert file names (`bounceFileName`, `bounceDeliver`, `bounceRun`, `guestBounce`, `StemBounceRun`) | File names gain the Song_Tag | 10.1, 10.3 | 10.1: no edit needed and none fails. The tag is an optional last argument (`createBounceRun`, `createStemBounceRun`, `bounceDeliver` deps, `bounceFileName`), so a call without it gives the old names. Only `SeanceTable.tsx` passes it. 10.3 adds tests that pass a tag. 10.3: no existing test edited; new `tests/app/screens/bounceTagged.test.ts` covers tagged song, stems, zip, provenance and scene names, and the table passing the tag. |
| `scripts/check-guest-scenario.ts` | Honours `GRAMOPHANTOM_CHECKS_DIR`, old folder stays the default | 11.2 | Done. `OUT_DIR` is `GRAMOPHANTOM_CHECKS_DIR` (resolved against the repo root) when set, else `.kiro/specs/guest-spirits/checks`. Nothing else changed. Redirect to `.kiro/specs/song-shelf/checks`: see "Check script redirects" below. |

## Deviations and results

- Task 1.2: none. The size figures above are for Take 1 only.
- Task 2.1: the purity test's explicit list is not edited (see the table row). Shelf_Index validation also refuses a song id whose number is not below `nextSeq`, a song name that is not already trimmed, and a non-empty shelf with `active` null, so a parsed index always keeps the operation invariants.
- Task 4.2: `buildStarter` takes `take?: number` and calls `takePlan`. Take 1 keeps every line and draw; the existing PRNG draws still run for a plan and are then overridden, so Take 1 is untouched. Drum table index 0 checked equal to `INTRO_HITS`, `VERSE_HITS` and `CHORUS_HITS`, and Take 1 serialises identically to `buildStarterLegacy` on a spot input. For a plan with lead `original`, the Reference_Lane is unmuted in the Intro (otherwise the Intro would be silent). `bassPart` and `melodyPart` draw from `mulberry32(plan.noteSeed)`. `starterChords` and `starterBanks.ts` are untouched. The golden file and P89 are for task 4.3.
- Task 4.1 and 4.2 deviations from the design wording:
  - The drum tables duplicate today's pattern at index 0 (`INTRO_PATTERNS`, `VERSE_PATTERNS`, `CHORUS_PATTERNS`) instead of importing it from `starter.ts`. P89 verifies it: Take 1 serialises identically to `buildStarterLegacy`.
  - `overrides.fill` seeds are carried in the plan as a list of `{ section, seed }`, one per Section that ends a Pair, not as a map.
  - The plan has a `noteSeed`, and `bassPart` and `melodyPart` draw from `mulberry32(plan.noteSeed)`.
  - With lead `original`, the Intro unmutes the Reference_Lane, so the Intro is not silent.
- Task 4.7: the longest Take measured 16,920 bytes. `SHELF_CAP` stays 12.
- Task 8.1: no existing test is edited. `useProject` keeps the old single-Project path (`loadProject`/`saveProject`) when `songId` is `undefined`, so every current caller and test behaves as before. `songId` as a string saves through `saveSong`; `null` is a Draft that saves nothing and calls `shelf.onDraftChange` on its first change. `replaceProject(result, { save: false })` skips the next change effect, so a switch does not touch the edited time. `useProject` also returns `flush`, which the switch needs. New tests for this are in 8.4.
- Task 8.1, import cycle removed: `store.ts` and `shelfStore.ts` imported each other. `StorageLike`, `projectKey` and `setAsideKey` now live in `src/app/lib/storageKeys.ts`; `shelfStore.ts` imports them from there, and `store.ts` re-exports them so existing imports still work. Only `store.ts` imports `shelfStore.ts` now. No behaviour change.
- Task 8.1, `useShelf` additions beyond the design list: `noteTake` (records take and form on the Active_Song and raises the Take_Counter, for "Summon a starter"), `plan` (the `hearPlan` result), `isFull`, `undoName`, `notice`, `migrated`, `clearStatus`. A delete whose Song_Entry cannot be read is committed without an Undo entry.
- Task 8.2: `SongShelf.tsx` and `songshelf.css` are new, and `tokens.css` gains `--shelf-row-h` (64 px) and `--shelf-list-h` (384 px, six rows). No colour token was needed. The panel is controlled: it takes rows, handlers and the status text, and holds no shelf state. It also exports `ActiveSongName` for the Listen and Play line beside the Mode_Bar, which task 8.3 places.
  - Row height is 64 px, not 48, so the name and the details sit on two lines without growing the row.
  - The "Open" mark is a text sibling of the row button (hidden from the accessibility tree, since `aria-current` already says it), so the button's visible text stays inside its accessible name.
  - The "shelf is full" text shows in the status line only when no other message is there. A visually hidden copy of it is always present while full, and the three adding buttons point `aria-describedby` at that copy.
  - On a Draft (no stored song) the row reads "Song 1, not saved yet"; Duplicate, Rename and Delete are disabled, New song and Write another take stay on.
  - Existing tests run and passing: colour, colour-literals, phone-fit, first-load, desk-tabs, panel-headings, steady-floor. No existing test edited. No stylesheet spacing test covers `.css` files beyond the token check, so the 8 px grid in `songshelf.css` was checked by reading it (the 1 to 4 px borders and the 44 px minimums are the exemptions).
- Task 8.3: `SeanceTable.tsx` is wired. No existing test was edited. `npm run typecheck` passes. `npx vitest --run tests/app/screens`: 19 files, 186 tests, all pass, so no row in the "Existing tests that change" table is needed yet for 8.5 on the screens folder. Those tests only render `Table` statically, where no effect runs, so the "Hear it built" first-visit change is not exercised by them; 8.4 covers it with a wiring test.
  - `useShelf` runs before `useProject`; `useProject` gets `songId: shelf.activeId` and the `shelf` callbacks (`onSaved` calls `noteEdited`, `onDraftChange` calls `createFromDraft`). A "Summon a starter" made on a Draft records its form on the song that the first autosave creates (a ref holds the form until then).
  - A switch, new song, duplicate, delete, Undo or new Take calls `project.flush()` first, then `adoptSong`: stop the Song_Player, `restore` the song's Project over the Patch_Library, `replaceProject(..., { save: false })`, `importTick`. An unreadable or missing Song_Entry opens a fresh empty Project.
  - "Hear it built" uses `shelf.plan`: `write-take-1` runs the existing starter path into the Draft; `add-take` calls `writeTakeNow` (new song, switch to it); `play-active` plays the open song and shows "The shelf is full, so your open song plays. Delete a song to hear a new take."
  - "Summon a starter" passes `shelf.nextTake` as `take`, applies it through `applyStarter` (so the confirm and Undo are unchanged), then `noteTake(form)` raises the counter and records take and form.
  - Deviation: if `add-take` cannot be stored (design R9.9 says play it from memory), the table shows the storage message and plays the open song instead. Loading the Take over the open song would overwrite it on the next autosave, which breaks "never replace".
  - `ActiveSongName` shows beside the Mode_Bar in Listen and Play only; the shelf panel shows in Arrange only.
- Task 8.5: one foreground `npm test` run: 270 test files passed, 2425 tests passed, 1 todo, about 105 s, exit 0. No existing test failed, so none was edited and no assertion was changed. Nothing under `tests/rights` was touched.
- Task 10.1: `songTag.ts` is new (`songTag`, `bounceKind`, `KIND_MAX`). `bounceKind` keeps the base kind and the `-take-<n>` part and cuts the name part. The tag reaches `exportFileName` only through `kind`; `fileName.ts` and the Provenance_File text are untouched, and the provenance file name becomes `provenance-<tag>`. The scene bounce name also takes the tag (`scene-a-<tag>`), since R10.1 says every file name. The tag is optional everywhere and `SeanceTable.tsx` passes the Active_Song's tag (a Draft reads as "Song 1"). `npm run typecheck` passes; `npx vitest --run tests/app/audio` 44 files, 537 tests pass (purity included); the five bounce test files (30 tests) pass.
- Task 8.4: new tests `tests/app/components/SongShelf.test.tsx` (23) and `tests/app/components/shelf-wiring.test.tsx` (19); both pass, and `npm run typecheck` passes. No `src/` bug was found. The shared test helper `tests/app/renderHook.ts` gained `useId` and `act(change)` (additive; `act` batches several setters into one render, as React does in an event handler, so `replaceProject({ save: false })` is tested the way the table calls it). No existing test was edited. The Table needs the audio engine, so "Hear it built" is tested through the calls the table makes (`plan`, `writeTake`, `noteTake`) plus a source check that each plan branch is wired. Focus on the rename field is not covered, because the node harness attaches no refs.

## Check script redirects (task 11.2)

Target folder: `.kiro/specs/song-shelf/checks`. In PowerShell set the variable first: `$env:GRAMOPHANTOM_CHECKS_DIR = ".kiro/specs/song-shelf/checks"`, run the script, then `Remove-Item Env:GRAMOPHANTOM_CHECKS_DIR`. No script was changed except `check-guest-scenario.ts`.

| Script | Redirect |
|---|---|
| `check-guest-scenario.ts` | `GRAMOPHANTOM_CHECKS_DIR` (new). Relative values resolve against the repo root. |
| `check-browser.ts` | `GRAMOPHANTOM_CHECKS_DIR`. Results go to the folder itself; the song-builder results go to its `song-builder` subfolder. Use a path relative to the repo root, run from the repo root. |
| `look-v2-shots.ts` | `GRAMOPHANTOM_CHECKS_DIR`. Default mode writes the PNGs to the folder; `--only song-builder` writes to its `song-builder` subfolder. |
| First-visit check (`first-visit-checks.ts`, run with `check-browser.ts --only first-visit`) | `GRAMOPHANTOM_CHECKS_DIR`. Writes `results.json` and the summary to the folder. |
| `first-load-check.ts` | `--out <dir>` (resolved against the repo root); no env var. |

## Final checks (task 12.1)

Run in the foreground, one at a time, in this order. No source or test edits were needed.

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (exit 0): app, worker, cli and spike configs |
| `npm test` | Passed (exit 0): 272 test files, 2435 tests passed, 1 todo, about 98 s |
| `npm run build` | Passed (exit 0): worker bundle and client built |
| `npm run check:bundle` | Passed. Entry `assets/index-C1uCbFGv.js`: 275,184 B raw, 85,223 B gzip, budget 93,184 B gzip (7,961 B under). Eager chunks: the entry only. Tone and the stretcher stay on demand. |
| `npm run check:licenses` | Passed. No GPL, LGPL, AGPL or empty licenses, apart from the two owner-accepted `@img/sharp` dev-time exceptions. |

Entry chunk unchanged by the shelf: the storage keys `gramophantom.shelf.`, `gramophantom.song.` and `gramophantom.setaside.song.` appear only in `assets/SeanceTable-BEmcX1k4.js` (298,487 B raw, 93,281 B gzip, lazy) and not in the entry. No earlier song-shelf entry size was recorded, so "unchanged" rests on that placement check.

## Browser checks (task 12.2)

**Dev_Server.** A Vite dev server for this repo was already listening on port 5173 (`node_modules/vite/bin/vite.js`, not started by this task), so no second server was started. That also means this task did not stop it: the server on 5173 was already running before the task and was left running. Each script ran alone in the foreground. `GRAMOPHANTOM_CHECKS_DIR` was set just for that command and removed afterwards. No log file was written into the repo. The throwaway probe scripts lived in `%TEMP%` and were deleted. Nothing under the rights folders was touched, and no dependency was added.

### Failures found and fixed

1. **Class-name collision: the Song_Shelf broke "Bounce scene" at 360 px.** `check-browser.ts` failed `song-builder:bounce-scene-a-wav@360x780` with "`.lane-title` intercepts pointer events". Cause: `songshelf.css` used the Scene strip's class names (`.ss`, `.ss-row`, `.ss-btn`, `.ss-input`). Its `.ss-row { flex: 0 0 var(--shelf-row-h); height: … }` held the Scene strip's wrapping row at 64 px, so the strip's buttons overflowed onto the lanes, and the Scene strip also picked up shelf button styles. Fix: the shelf's classes are now `.sh-*` in `SongShelf.tsx`, `songshelf.css`, `scripts/song-shelf-checks.ts` and `tests/app/components/SongShelf.test.tsx` (class-name strings only, no assertion changed). No other stylesheet uses `.sh`.
2. **A Draft was stored with no user action.** On a fresh visit, "Song 1" was stored about 1.2 s after load. This broke the Draft rule (R1.7). It also meant "Hear it built" added Take 1 beside an empty "Song 1" instead of writing into the Draft (R9.1). It caused most of the first run's 15 shelf failures. There were two causes:
   - useScenes copies the table's starting state (default phrase, original lane muted) into Scene A once the lanes settle, and useProject counted that copy as a change. The same copy also moved a stored song's edited time on load.
   - useProject's change effect counted a re-run with no value changed as a change (React's development double-invoke of effects).

   Fix, made by the task agent within the spec's scope (R1.7, R9.1). The owner did not give approval for it; it is flagged for owner review (see "Open points"):
   - `useProject` gains an optional `setScenesQuietly`. A render where only the Scenes changed, and they are the quietly set ones, is not a change. A render where no value differs is also not a change.
   - `useScenes` takes an optional `settling()`. While it answers true, the table's own Scene snapshot uses the quiet setter.
   - `SeanceTable` answers true until the first `pointerdown` or `keydown` on the window after a load, and again after each song is adopted (switch, new song, Take, Undo).
   - A real edit after the snapshot is still saved, and the save includes the snapshot.
   - The old single-Project path no longer saves a fresh Project on load. Nothing is lost, because the next real change saves everything.
   - New test in `tests/app/components/shelf-wiring.test.tsx`: a quiet snapshot stores no Draft and fires no `onSaved` on a stored song, and a later edit still counts. No existing test was edited.
3. **Shelf script selectors (new script, so its own logic was adjusted).**
   - Undo now matches `/^Undo, bring back /`, because the Scene strip's "Undo" and the Pad_Step_Row's "Undo take" also start with "Undo".
   - keyboard-switching presses Up when the active row is the last one (where delete-and-undo leaves it), and requires the active song to change.
4. **Shared `results.json`.** `check-browser.ts`, the first-visit check and `first-load-check.ts` all write `results.json` (and the last two `summary.md`) into the folder they are given. With one folder, the first-visit run replaced check-browser's results. `first-load-check.ts` then read those as labels and crashed in its summary (`Cannot read properties of undefined (reading '1280x800')`), after its measurements had passed. Fix, with no script changed: the first-visit check ran with `GRAMOPHANTOM_CHECKS_DIR=.kiro/specs/song-shelf/checks/first-visit`, and first-load with `--out .kiro/specs/song-shelf/checks/first-load`. The stale files were removed, and `check-browser.ts` ran last so its `results.json` is its own. This deviates from the command `--out .kiro/specs/song-shelf/checks` in the task.

After the src fixes: `npm run typecheck` passed. `npm test` passed: 272 files, 2436 tests, 1 todo. `npm run build` passed. `npm run check:bundle` passed. Then every browser check was run again, as listed below.

### Results (final runs, after the fixes)

| Check | Output | Result |
|---|---|---|
| `npx tsx scripts/check-browser.ts` | `checks/results.json`, `checks/song-builder/results.json` | Passed: 44 of 44, and song-builder 77 of 77 (the first run had failed `bounce-scene-a-wav@360x780`, see fix 1) |
| `npx tsx scripts/look-v2-shots.ts` | `checks/look-v2-*.png` | Passed: every shot OK at 1280x800, 768x1024 and 360x780 |
| First-visit check (`check-browser.ts --only first-visit`) | `checks/first-visit/` | Passed: 53 of 53, no request left the Dev_Server origin |
| `npx tsx scripts/check-guest-scenario.ts` | `checks/guest-results.json` and picker shots | Passed: 103 of 103 |
| `npx tsx scripts/song-shelf-checks.ts` | `checks/shelf-results.json`, `checks/shelf-*.png` | Passed at every size. The first run had 15 failures, see fixes 2 and 3 |
| `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/song-shelf/checks/first-load` | `checks/first-load/` | Passed: all checks (see fix 4 for the folder) |

**Shelf scenario, per size.**
- Three Takes written ("Take 1 · Take 2 · Take 3", "3 of 12 songs").
- One renamed to "Checked take", one deleted and then restored with Undo (3, then 2, then 3).
- The list is 1 Tab stop. The keyboard switches songs (Checked take, then Take 2, then Take 1 with Home and Space).
- A reload keeps all three.
- No sideways scroll and 0 layout shifts in the shelf. At 360 wide, every shelf control is at least 44 by 44 px.
- At 1280 wide, "Take 1" bounced to `… - song-take-1-take-1.wav` and `… - provenance-take-1-take-1.txt`. The tag repeats "take-1" because R10.2 adds `-take-<n>` to the reduced Song_Name, and this song's name is "Take 1".

**Screenshots of the Song_Shelf:** `checks/shelf-1280x800.png`, `checks/shelf-768x1024.png`, `checks/shelf-360x780.png` (viewport captures, shelf just below the plate). The 360 shot shows three rows, the Open mark on the active row, and the actions wrapping to two rows of 44 px buttons.

**First-load comparison (median of 3 runs, 1280x800; 360x780 is the same apart from CLS 0.0001).**

| Measure | first-load `after` (before this spec) | steady-floor `after` | song-shelf `after` |
|---|---|---|---|
| JS before idle | 85,273 B | 85,273 B | 85,268 B |
| All bytes before idle | 260,929 B | 260,929 B | 260,942 B |
| FCP | 1512 ms | 1496 ms | 1520 ms |
| CLS | 0 | 0 | 0 |

Entry chunk (`npm run check:bundle`): 85,224 B gzip after the fixes, against 85,223 B in task 12.1 (+1 B, the rebuilt chunk names). The budget is 93,184 B. The shelf code stays in the lazy `SeanceTable` chunk.

## Follow-ups

1. **Flaky property (task 14.1): `tests/app/lib/keyboardNotes.test.ts`, "scale notes are on the scale and in range; upper is 12 above lower when unclamped".** Not a song-shelf property (P89-P98 all pass under the seed).
   - Replay: `{ seed: 268837200, path: "61", endOnFailure: true }` set with `fc.configureGlobal` in a temporary setup file and a temporary config in `%TEMP%`. The full suite reproduced it.
   - Counterexample: `[11, "minor", 80, 9]` (tonic, mode, baseNote, key index). `noteForKey` stops at the highest scale note at or below 108, which here is 106, so `up < 108` but `up - lo` is 10, not 12.
   - Cause: the test's "unclamped" check (`up < 108`) was wrong. The code is right: it deliberately stays on the scale at the top of the range.
   - Fix: the test now asserts `up - lo === 12`, or else `up` equals the highest scale note at or below 108. Everything else the property asserts is unchanged.
   - Harness note: under the replay, `tests/app/lib/projectFile.test.ts` "renames an embedded Patch..." also failed. Its example data comes from `fc.sample(..., { seed })`, and the global `path: "61"` shifts that sample. This happens only under the replay and passes in a normal run, so it was left alone.
   - Temporary files in `%TEMP%` deleted.
2. **Song_Tag repeated the take (task 14.2).** "Take 1" with take 1 gave `take-1-take-1`. `songTag` now keeps the take once when the reduced name already ends in the song's own `take-<n>` (file `song-take-1.wav`). To keep P98 distinct, a takeless song whose name ends in `take-<n>` gets `-song` (name "take-2": take 1 `take-2-take-1`, take 2 `take-2`, null `take-2-song`). R10.2 and the design's `songTag` paragraph were reworded. The P98 property is unchanged (it already asserted the exact `-take-<n>` ending, which still holds); an example test was added to it.
3. **Edited time cut at 360 px (task 14.3).** The details line "form · bars · date" was one ellipsis span, so the date at the end was cut ("25 No…"). The line is now a flex row of two spans: `.sh-meta-info` (form and bars, `flex: 0 1 auto`, ellipsis) and `.sh-meta-time` (separator and `<time>`, `flex: 0 0 auto`, never shrinks). The form and bars give way first; the date always shows in full. Accessible name unchanged (full form in `aria-label`). `--shelf-row-h` stays 64 px, rows stay fixed height, no new tokens. No test edited. SongShelf and wiring tests, colour, colour-literals, phone-fit, desk-tabs, panel-headings, steady-floor and `npm run typecheck` pass. The browser check at 360 px is left to task 14.5.
4. **List sized to its songs (task 14.4).** Cause: `.sh-list` itself never reserved six rows (it had only `max-height`). The blank area under the buttons was `.sh-status`, with `min-height: var(--shelf-row-h)` (64 px) reserved for a message that is empty on load. Also, `--shelf-list-h` was 384 px, which is less than six rows plus five gaps (424 px), so a full list cut its sixth row. No grid or `SeanceTable` wrapper was involved (`.st-arrange` is a plain flex column).
   - Fix: `SongShelf` sets `--sh-rows` (rows held, capped at 6; a draft counts 1) on the `<ul>` from the rows it is given on first render, and `.sh-list` takes `height: max(0px, calc(rows * --shelf-row-h + (rows - 1) * --space-1))` with `max-height: --shelf-list-h`, then scrolls inside. `--shelf-list-h` is now 424 px (six rows plus five gaps, a multiple of 8). `.sh-status` reserves one text line (`--space-3`, 24 px) instead of a row. Rows stay fixed height; no new tokens, no colour change, controls still at least 44 px.
   - Shift: the list height is known at first paint (rows come synchronously from the store), so loading shifts nothing. Adding a song, a status message or Undo grows the shelf after user input.
   - Tests: two cases added to `SongShelf.test.tsx` (`--sh-rows` is 3 for three songs and capped at 6 for nine; the stylesheet sizes `.sh-list` by that count). SongShelf, style, colour, steady-floor tests and `npm run typecheck` pass. The browser check is left to task 14.5.
5. **Re-run of all checks (task 14.5).** Run one at a time in the foreground. No fixes were needed.
   - `npm run typecheck`: passed (exit 0).
   - `npm test`: passed, 272 files, 2438 tests, 1 todo, about 102 s.
   - `npm run build`: passed.
   - `npm run check:bundle`: passed. Entry `assets/index-pbRE7MzN.js` 275,184 B raw, 85,221 B gzip, budget 93,184 B.
   - `npm run check:licenses`: passed, apart from the two owner-accepted `@img/sharp` dev-time exceptions.
   - `npx tsx scripts/song-shelf-checks.ts --out .kiro/specs/song-shelf/checks`: all checks passed at 1280, 768 and 360 (the script uses its own default folder, which is that one).
   - Script additions: `edited-time-in-full` (every row's `.sh-meta-time` is not cut and sits inside its row button, all sizes) and `no-blank-area-under-buttons` (three rows, at most 64 px under `.sh-actions`, measured 49 px including the 24 px status line, all sizes). The bounce step now also requires `song-take-1.wav` and no `take-1-take-1` for a song named "Take 1".
   - Results: edited time shown in full at 360; 0 layout shifts in the shelf at every size; bounce files `... - song-take-1.wav` and `... - provenance-take-1.txt`; 360 px controls all at least 44 x 44 px.
   - Screenshots written: `checks/shelf-1280x800.png`, `checks/shelf-768x1024.png`, `checks/shelf-360x780.png`, plus `checks/shelf-results.json`. The 360 shot was viewed: the date reads "25 Nov, 10:04" in full on every row (form text gives way first) and the shelf ends just under the buttons.
   - Dev server: the server already on port 5173 was used and left running. None was started or stopped.

better-songs superseded P89-take-one-unchanged and replaced starter-take1-golden.json: Take 1 is no longer frozen; the new golden reflects the Requirement-1-to-8 starter, and `starterLegacy.ts` was deleted.
better-songs changed P90-take-deterministic to compare the new Starter shape (adds mix, tempo, fallback; drops noKey, patches stays []) under better-songs Requirement 9.4.
better-songs changed P91-takes-distinct to check Passage choice and drum-variant distinctness across Takes 1-8 under better-songs Requirement 9.6, replacing the bass/melody/pad-pick distinctness the old starter had.
better-songs changed P92-take-invariants to drop the chord and note-range checks (the starter has neither) and keep the Section, Bar, Lane, Pad and Project validity checks under better-songs Requirements 7 and 9.
better-songs (task 11.3) replaced the Take 1 golden `tests/app/fixtures/starter-take1-golden.json` with a re-capture of the new planner (17 cases: planner and fallback paths); the old "Take 1 stays byte for byte" baseline from this spec no longer applies.
better-songs (task 13.9, Part A2) re-captured the Take 1 golden `tests/app/fixtures/starter-take1-golden.json` against the Part A2 planner (loops on the grid, no overlapping Passages); still 17 cases.
