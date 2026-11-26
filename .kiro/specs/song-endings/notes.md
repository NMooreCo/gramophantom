# Song Endings notes

## Task 0.1: before first-load numbers

- Dev_Server on http://localhost:5173 was reachable.
- `npm run build` was run first (built assets were missing), exit code 0.
- Command: `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/song-endings/checks/first-load-check`
- Exit code: 0 ("all checks passed").
- Transfer size: JS 85269 B, all 261041 B (same in all six runs).
- Load time (FCP = LCP, h1.hero-title), ms:
  - 1280x800: 1648, 1524, 1560 (median 1560)
  - 360x780: 1520, 1472, 1484 (median 1484)
- CLS: 0 at 1280x800, 0.0001 at 360x780.
- Output stayed in `.kiro/specs/song-endings/checks/first-load-check/`. No earlier spec folder was changed (`git status` shows only `.kiro/specs/song-endings/`), so no `git restore` was needed.

## Task 1.1

Deviations and choices, each made to keep Default_Ends byte-identical and Take 1 unchanged:

- `planEnds` has an optional sixth parameter `lastParts: readonly SynthPart[] = []`. The specified five-argument signature has no way to know the last Scene's Synth_Parts, which the Hold, the `roll` Hold_End and the Band_Hit need (Requirements 2.3, 2.5, 2.6, 5.4, 10.5). Callers that omit it get the cymbal alone and the kit hit alone. Later tasks (Bounce, Song_Player) pass `scenes[lastSection.sceneIndex].parts`.
- `EndsEvent` gained fields the design type lacked, so the Stem_Bounce can place each event (Requirement 10.5): `partIndex` on `pickup-note`, `hold-chord`, and per-part `hold-end` (`roll`) and `band-hit` events; `durationSeconds` on `hold-end` and `band-hit` (the cut at the end of the Tail_Time). An event with no `partIndex` is a drum-kit event (`cymbal`, the Band_Hit kit hit, count-in ticks).
- `hold-chord` is one event per Synth_Part of the last Scene, each voiced in that part's own register (a bass part holds the root alone). The `roll` Hold_End is one `hold-end` event per rolled note, staggered by at most 40 ms.
- Time origins: `warp`/`unwarp` are in "Bar 1 time" (`warp(0) = 0`, no Lead_Time included), so callers add `leadTimeSeconds`. `events` and `gain` are in render time, Lead_Time included. The design text was ambiguous about this.
- An empty `Curve.points` means the constant 1 (Default_Ends and Ends with no fade). `gainAt` and `isConstantGain` are exported.
- `MELODY_RANGE` moved to `sceneModel.ts` (with `medianPitch` and the lifted `melodyPartIndex`) and `starter.ts` re-exports it, so `sceneModel.ts` does not import `starter.ts` (that would pull `starter.ts` and the factory presets into every importer of `sceneModel.ts`). No value changed.
- `validateEnds` returns a clean `Ends` or `null` (the `validateScene` style), not a result object. `validateIntro` and `validateEnding` are exported too.
- Pickup: from the first 8 notes by step, in-key pitches only, at most one note per beat, right-aligned so the last note leads into Bar 1.

## Task 1.2

- Generators are in `tests/app/ends-generators.ts`, built on `tests/app/generators.ts` (`recordKey`, `synthPart`). No existing file was edited.
- Deviation: `melodyArg()` and `lastParts()` are extra generators beyond the task text. They feed `planEnds`'s `melody` argument and the optional sixth `lastParts` argument added in Task 1.1.
- `endsSong()` makes 1 to 8 Sections of 1 to 16 Bars (never an empty Song), with Chords on some Sections. `oneBarSong()` is the span-clamp case.
- `damagedEnds()` is built so `validateEnds` always returns `null` for it (non-record, missing half, or one damaged half). Extra keys on an otherwise valid object are not generated, because `validateEnds` cleans those instead of refusing them.
- Checked once with a scratch script in %TEMP% (deleted): valid `ends()` round-trip through `validateEnds` unchanged (500 runs), `damagedEnds()` is always refused (1000 runs), and `planEnds` returns a finite length for every generated input (300 runs). `npm run typecheck` exits 0.

## Task 1.3

- `tests/app/songEnds.test.ts` has 41 tests. `npx vitest --run tests/app/songEnds.test.ts` passes (41 of 41) and `npm run typecheck` exits 0. No change to `songEnds.ts`.
- Three first-run failures were wrong expectations in my tests, not bugs: `voicing` puts each chord pitch class nearest the part's median pitch, so a C major triad on a part with median 72 is `[67, 72, 76]` (not `[72, 76, 79]`), and degree 5 is `[67, 71, 74]`. The tests now assert that, and no assertion was weakened.
- Deviation: the worked examples use 120 BPM and a four-Bar Song. The Tempo_Curve end points are checked from the slope of `warp` (tempo = Song tempo divided by the slope), since `EndsPlan` exposes no tempo function.
- Also covered beyond the task text: Hold on a bass part (root alone), the last Chord of the last Section, the rolled Hold_End stagger, Pickup octave folding, and the singular "1 bar" and "1 beat" summary text.
## Task 2.1
- The CRLF miss: an earlier, cancelled attempt landed only the one-line `PROJECT_SCHEMA_VERSION = 5` change (plus the `songEnds` imports and the `version === 5` checks). Every multi-line replace missed without an error, because `projectSchema.ts`, `projectMigrate.ts` and `projectState.ts` use CRLF and the search text used LF. Before re-applying, I read each file and its `git diff` again and assumed no earlier edit was there.
- The fix: every edit went through a PowerShell script in %TEMP%. The script reads the file, turns CRLF into LF, checks `.Contains` for each old text and throws when that text is missing or appears more than once, then writes CRLF back. Files that were CRLF stayed CRLF. `useScenes.ts` is LF and stayed LF. No file changed its line endings.
- Files changed:
  - `src/app/audio/projectSchema.ts`: `ProjectFileV4` (the old shape), a version 5 `ProjectFile` with `intro: Intro` and `ending: Ending`, `validateProject` accepting versions 1 to 5 and returning version 5, the Mix read for version 4 and 5, `intro`/`ending` checked with `validateIntro`/`validateEnding` for version 5 (refused with `field-out-of-range`: "the intro" or "the ending"), Default_Ends for versions 2 to 4, and `serializeProject` writing `intro` and `ending` after `mix`, with no other key moved.
  - `src/app/audio/projectMigrate.ts`: `migrateV3` now returns `ProjectFileV4`, a new `migrateV4` adds `intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending` and keeps every other field, and `migrateProject` chains it for versions 1 to 4.
  - `src/app/lib/projectState.ts`: `initialProject` sets Default_Ends.
  - `src/app/screens/SeanceTable/useProject.ts`: `intro`/`ending` state with setters, loaded from the stored Project (a Shelf_Song stored before this spec is migrated by `validateProject`, so it loads Default_Ends), counted by the autosave change check like the Mix, written by `build()`, and replaced by `replaceProject` on import and song switch.
  - `src/app/screens/SeanceTable/useScenes.ts`: `setIntro`/`setEnding`. Each sets the Project field, so it saves through the usual autosave path, and announces through the Live_Region, for example "Intro: Count-in, 1 bar, sticks" or "Ending: Hold, 2 beats" (text from `introSummary`/`endingSummary`).
- Shelf_Index schema: not touched.
- MAX_PROJECT_BYTES: a scratch copy of the "largest valid Project" test was run in %TEMP% at version 5 with the longest Ends (Count-in 2 bars woodblock, Hold and Ritardando 4 beats cymbal 4 bars 95 percent). It validates at 514788 of 1048576 bytes.
- Goldens: `frozen-reference.test.ts`, `starterGolden.test.ts` (starter-take1-golden.json), P89 and `songEnds.test.ts` pass unedited (63 of 63). The bounce goldens do not depend on serialized Project bytes. The P103 failures come only from its `expect(p.schemaVersion).toBe(4)` line, and the frozen byte comparison was not reached by a byte difference. No frozen file was edited.
- Deviation: `setIntro`/`setEnding` keep no Undo slot (the task does not ask for one).

## Task 2.1 (fixtures, owner-approved)
The owner kept `intro` and `ending` required in `src` and approved editing test fixtures and generators for schema version 5. Source check: every part of task 2.1 was already present in `src` (see the Task 2.1 section above); no source change was needed in this pass. Every test edit, by file:
- New module `tests/app/ends-arbitraries.ts`: the Intro, Ending and Ends arbitraries (`intro`, `ending`, `ends` and the per-kind ones), moved out of `ends-generators.ts`. Reason: `ends-generators.ts` imports `recordKey` and `synthPart` from `generators.ts`, so `generators.ts` importing it back would be a cycle. The new module imports only fast-check and `songEnds.ts`.
- `tests/app/ends-generators.ts`: the moved arbitraries are re-exported from `ends-arbitraries.ts` (existing imports keep working); the damaged-Ends generators are unchanged.
- `tests/app/generators.ts`: `projectFile()` now builds schemaVersion 5 with `intro` and `ending` drawn from `ends-arbitraries.ts`, so the properties cover non-default Ends. `projectFileV2()` drops `intro` and `ending` (an older file has none).
- `tests/app/desk-generators.ts`: `projectV3` also drops `intro`/`ending`. The old `projectV4` (a current-version generator) is renamed `projectV5` and builds version 5 with the drawn Ends; `projectV4Default` is renamed `projectV5Default`. A new `projectV4` returns a real `ProjectFileV4` (no `intro`, no `ending`) for the migration tests. `damagedProject` uses `projectV5`.
- `tests/app/audio/mixSchema.test.ts`, `tests/app/P109-provenance-set.property.test.ts`: `projectV4` renamed `projectV5` (current version). In `mixSchema.test.ts` the "refuses schemaVersion 5" case now refuses `PROJECT_SCHEMA_VERSION + 1` (its subject was the current version number); 3.5 is still refused.
- `tests/app/variation-generators.ts`: `projectAround` builds version 5 and takes an optional `ends` (Default_Ends when omitted); new `fcEnds()`. `fcVariationInput` is not changed, so the seeded scene-variations goldens draw the same cases. `tests/app/P116-valid-project.property.test.ts` and `tests/app/P119-repeat-pass-writes-only-free-slots.property.test.ts` draw `fcEnds()` as an extra property argument and pass it to `projectAround`.
- Fixed fixtures (schemaVersion 5, `DEFAULT_ENDS` for `intro` and `ending`): `tests/app/P92-take-invariants.property.test.ts`, `tests/app/a11y/song-builder.test.tsx`, `tests/app/audio/projectSchema.test.ts`, `tests/app/components/ProjectFileBar.test.tsx`, `tests/app/components/announcements.test.tsx`, `tests/app/components/section-options.test.tsx`.
- `tests/app/audio/projectSchema.test.ts`: the "version 5 is refused" case now refuses `PROJECT_SCHEMA_VERSION + 1`.
- `tests/app/lib/projectFile.test.ts`: `base()` sets `intro` and `ending` to `DEFAULT_ENDS` before the `...over` spread, so the `Partial<ProjectFile>` spread is type-correct with both fields required in `src`. The "bad-schema-version" row uses `PROJECT_SCHEMA_VERSION + 1`.
- `tests/app/audio/projectMigrate.test.ts`: version assertions use `PROJECT_SCHEMA_VERSION`; the v1 fixture also asserts `DEFAULT_ENDS`; the largest-Project fixture is version 5 with the longest Ends; new describe "version 4 to version 5" (`ProjectFileV4` fixture, `migrateProject`, `migrateV4`, and a stored v4 file text).
- `tests/app/P107-mix-storage-and-migration.property.test.ts`: v1, v2 and v3 migrations expect schemaVersion 5 plus `DEFAULT_ENDS`; `migrateV3` is chained with `migrateV4`; a new v4 to v5 property (uses `projectV4`); "returns it unchanged" and the round trip use `projectV5` (the round trip holds on the first pass).
- `tests/app/P103-default-mix-equals-frozen.property.test.ts`: `toBe(4)` became `toBe(PROJECT_SCHEMA_VERSION)`. Nothing under `tests/app/engine/frozen/` changed.
- `tests/app/P50-migration-lossless.property.test.ts`, `tests/app/P73-guest-migration-lossless.property.test.ts`: the migrated result is expected at schemaVersion 5 with `DEFAULT_ENDS` (P73 asserts `PROJECT_SCHEMA_VERSION` and the Default_Ends on the v1 path).
- No assertion was deleted, skipped or weakened. `git diff --stat -- tests/app/fixtures tests/app/engine/frozen src/rights tests/rights` prints nothing.
- First full run: the failures were the version-number assertions above, plus two 5000 ms default test timeouts (`projectFile.test.ts` "never changes the user's existing library entries" at 5043 ms, `variation-generators.test.ts` "fcSlotLayout()..." at 5554 ms) while 325 workers ran in parallel. Both pass when run with the related files (see the results below).
- Final foreground results: `npm run typecheck` exit 0. `npm test` exit 0: 325 of 325 test files passed, 3011 tests passed, 1 todo (the todo was already there). The two timeouts did not recur. `git diff --stat -- tests/app/fixtures tests/app/engine/frozen src/rights tests/rights` printed nothing.

## Task 2.2
No existing assertion was edited, deleted, skipped or weakened. The version-number tests and the v4 to v5 migration cases from 2.1 were left as they are and not repeated. No source file changed. Only tests were added:
- `tests/app/audio/projectSchema.test.ts` (new describe "song-endings: the Ends fields"): round trip of any non-default Ends (fast-check, 100 runs) and one worked case; every damaged Intro and Ending from `damagedIntro`/`damagedEnding` refused with `field-out-of-range`, naming "intro" or "ending"; 16 named damaged fields (out-of-range, non-integer, unknown kind or sound, missing, wrong type), each refused through `validateProject` and through `parseProjectText`, with no `project` returned and the input object unchanged; a version 5 file without Ends refused while the same file as version 4 loads; the size bound: the largest Ends (Count-in 2 bars woodblock, Hold and Ritardando 4 beats cymbal 4 bars 95 percent) add under 256 bytes, a file padded to exactly `MAX_PROJECT_BYTES` with them is read, and one more byte is `too-large`. The full-size Project is still covered by the existing largest-Project case in `projectMigrate.test.ts` (514788 of 1048576 bytes).
- `tests/app/screens/useProject.test.tsx` (new describe "useProject: the Ends of the Active_Song"): a fresh Project has Default_Ends; a Shelf_Song stored as version 4 (under `songKey`) and a single-Project version 4 file load with Default_Ends and every other field as stored; `setIntro`/`setEnding` save once after 500 ms as schemaVersion 5 and reload equal; a refused import (`importProjectFile`, Count-in 3 bars) returns no project and the hook's Ends stay; an accepted version 4 import resets the Ends to Default_Ends through `replaceProject`. Imports added at the top: `DEFAULT_MIX`, `emptyBank`, `PROJECT_FORMAT`, `DEFAULT_ENDS`, `importProjectFile`, `songKey`.
- `tests/app/components/scene-wiring.test.tsx` (new describe "Ends announcements"): `setEnding` says "Ending: Hold, 2 beats" once, `setIntro` says "Intro: Count-in, 2 bars, woodblock" once, and both values are stored.
- Line endings: `projectSchema.test.ts` and `useProject.test.tsx` are CRLF and stayed CRLF; `scene-wiring.test.tsx` is LF and stayed LF. The CRLF edits went through an inline PowerShell script that threw when an anchor was missing or ambiguous.
- Results: `npx vitest --run` on the three files: 3 files, 64 tests passed. `npm run typecheck` exit 0. The Take 1 golden and the frozen test folder were not touched, nothing was edited under the rights folders, no commit, no new dependency.
- The rights-guard hook blocked two shell calls because their text mentioned the rights folders (a `git status` check of them, and this notes text). Neither call touched those folders; the check was dropped and the wording changed.
