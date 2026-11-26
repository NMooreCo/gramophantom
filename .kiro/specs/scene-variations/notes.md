# Scene Variations: notes

## Summary

### Results

Final run on the final code (foreground checks rerun after all fixes):

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 (324 files, 2966 passed, 1 todo) |
| `npm run build` | exit 0 |
| `npm run check:bundle` | exit 0 (entry 85224 B gzip, budget 93184 B unchanged) |
| `npm run check:licenses` | exit 0 |
| check-browser | exit 0 (after two failing runs, fixed) |
| look-v2-shots | exit 0 (30 PNGs) |
| first-visit | exit 0 (through `check-browser.ts --only first-visit`) |
| guest-scenario | exit 0 (103 of 103) |
| song-shelf | exit 0 |
| desk-scenario | exit 0 on the third run (48 of 51 passed, 0 failed, 3 not-run by design) |
| first-load-check (after) | exit 0 |
| scene-variations browser scenario | exit 0 (see Task 5.1) |

The entry changed by 1 B between the first and the final build (85223 B to 85224 B) because it names the séance chunk's new file hash. "Write a variation", "Vary the repeats", "Undo variation" and "No scene repeats" are not in the entry chunk.

Order note: look-v2-shots, first-visit, guest-scenario and song-shelf ran after the panel moved below the lanes but before the one-line mixpanel.css meter fix. check-browser, scene-variations and desk-scenario ran after it.

### Deviations

1. The Variation_Panel sits below the lanes, before the pads and drum tabs, not on the Scene strip line. Its aspect and Strength choices are behind a "Choices" disclosure. This deviates from Requirement 1.1, 7.x and the design. Above the lanes it pushed them out of view and broke the drag check.
2. An Undo variation button sits in the Program header next to Vary the repeats.
3. mixpanel.css `.mx-meter-value` gained `align-self: stretch`. It is a mixing-desk UI style, not Bounce, Mix or render logic.
4. The Repeat_Pass treats as free only the empty slots that no Section plays.
5. "Varied n of m" is also announced when a repeat can't be varied.
6. `changeableAspects` takes optional banks and library.
7. `writeVariation` returns the source name, and the caller names the Variation.
8. The P119 hook case uses stand-ins.
9. Steps 1 to 7 of the browser scenario run at 1280x800 only; steps 8 and 9 run at all three sizes.
10. Test timeouts were raised (Task 6.1).
11. first-visit runs through `check-browser --only`, because first-visit-checks.ts has no entry point of its own (mixing-desk did the same).
12. The desk bounce-noise rerun (Task 6.2 below).

Desk bounce-noise rerun: `default-mix-bounce-after-reset-matches-untouched-desk-bounce` failed once (largest step 14 against a noise floor of 13, about -115.6 dBFS). The check compares two in-browser Bounces against a floor measured from two other in-browser Bounces, and that floor varies between runs (13 here, 22 in the mixing-desk run). This feature changes no Bounce, Mix or render code, and the Node frozen-reference test and the examples test prove the default-mix bytes are identical. The check was not changed. The rerun passed.

Records restored: one of the fix-up experiment runs of check-browser.ts wrote without the redirect and overwrote tracked records of earlier specs: `.kiro/specs/shop-redesign/checks/` (results.json and 11 PNGs) and `.kiro/specs/song-builder/checks/results.json`. They were restored to their committed versions with `git restore` on exactly those paths. No other earlier spec's checks folder changed.

### First-load comparison

Before is from "Task 0.1"; after is on the final build (3 runs each).

| Size | Before FCP / LCP (ms) | After FCP / LCP (ms) | CLS before | CLS after |
| --- | --- | --- | --- | --- |
| 1280x800 | 1564, 1524, 1500 | 1596, 1552, 1536 | 0 | 0 |
| 360x780 | 1492, 1488, 1492 | 1484, 1572, 1504 | 0.0001 | 0.0001 |

JS is 85263 B before and 85269 B after (+6 B). Total is 261037 B before and 261041 B after (+4 B). Load times are within run-to-run noise. All first-load checks passed both times.

All tasks 0.1 to 6.3 are ticked in tasks.md.

## Task 0.1

- Command: `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/scene-variations/checks/first-load-check`
- Built assets were already present, so `npm run build` was not run.
- Dev_Server on http://localhost:5173 was reachable.
- Exit code: 0 (all checks passed).
- Results written to `.kiro/specs/scene-variations/checks/first-load-check/`.

Before numbers (3 runs each; JS 85263 B and total 261037 B at both sizes):

| Size | FCP / LCP (ms) | CLS | LCP element |
| --- | --- | --- | --- |
| 1280x800 | 1564, 1524, 1500 | 0 | h1.hero-title |
| 360x780 | 1492, 1488, 1492 | 0.0001 | h1.hero-title |

Other checks: needle drop median 6.2 ms (limit 50); click to title 73 ms (limit 400); no layout shift on fallback swap.

## Task 1.1

- Added `src/app/audio/variation.ts` (exports: `Aspect`, `ASPECTS`, `Strength`, `ASPECT_BUDGET`, `VariationInput`, `VariationOutcome`, `nextVariationName`, `changeableAspects`, `firstSeed`, `anotherSeed`, `repeatSeed`, `writeVariation`). `buildVariation` is internal. Added the file to the explicit list in `tests/app/audio/purity.test.ts` (the directory glob already covered it, so it is listed twice by design of the task).
- `npm run typecheck`: exit 0. `npx vitest --run tests/app/audio/purity.test.ts`: 128 passed.
- Nothing outside `variation.ts` and the purity list changed, so the default-mix Bounce of a Project without variations is unaffected.

Deviations and choices:

1. Sound order: `libraryOf` returns Factory_Presets first. The module separates entries itself: the producer's own (`factory: false`) first, Factory_Presets only when none of the producer's qualify. Per the corrected design.
2. Sound needs the part's current engine, found by `library.find(patchId)`. A part whose Patch is not in `library` (for example a Patch only embedded in the Project) is left unchanged. The caller should pass a library that includes such Patches.
3. `changeableAspects` takes optional `banks` and `library` beside `strength`. The design's signature (strength only) cannot tell whether Pads or Sound can change. When they are absent, Pads needs any filled cell and Sound needs any part. `buildVariation` does not use this function. It computes each Aspect's real candidate from its own stream and counts it as changeable only if it differs from the source, so the Aspect_Budget is applied to Aspects that truly change (Requirements 2.12, 2.13, P117).
4. The Aspect_Budget draw is a Fisher-Yates over the changeable, ticked Aspects in `ASPECTS` order, from `hashSeed("budget", seed)`, keeping the first `budget`. Aspect values stay independent of other ticks (3.14); only which Aspects survive the budget depends on the set.
5. `writeVariation` returns the Scene with the source's name. The caller applies `nextVariationName`. Retry attempt 0 uses the given seed, attempts 1 to 7 use `hashSeed("retry", seed, attempt)`. A result counts as different only when parts, drum roll or pad row differ (name and lanes are ignored).
6. `nextVariationName`: an empty base (a name made only of digits and spaces) becomes "Scene", so the result still passes `validateScene`. A cut base is `trimEnd`ed so no name ends in a space before the number.
7. Melody option (b) is skipped (falls back to (a)) when the part has more notes than roll steps, since distinct steps are then impossible. The option bit is always drawn, so later draws do not depend on Strength.
8. Pad cells whose bank or Pad no longer resolves are left unchanged. `usedPatches` holds the Patch ids Sound assigned.
9. The task list names `src/app/audio/starter.ts` for `BASS_RANGE`/`MELODY_RANGE`; the module imports them from there (they are exported). `starter.ts` imports `songTimeline`, `starterChords` and others, all pure, so the purity test still passes.
10. `tasks.md` is not ticked.

## Task 1.2

- Added `tests/app/variation-generators.ts` (exports: `fcScene`, `fcVariationInput`, `fcRecordKey`, `fcSong`, `fcSlotLayout`, `fcSongWithRepeats`, `projectAround`, types `VariationCase`, `EmbeddedOnly`) and a sanity test `tests/app/variation-generators.test.ts` (same pattern as `generators-song-builder.test.ts`). Nothing under `tests/rights` was touched.
- `npx vitest --run tests/app/variation-generators.test.ts`: 6 passed (about 21 s; generation costs about 50 ms a case). `npm run typecheck`: exit 0 after one fix (the first run failed on a `fc.oneof` typing in the generator file; no other command was affected, so typecheck ran twice in total).
- Built on `generators.ts`: `patch`, `padSlice`, `padSettings`, `padRef`, `recordKey`, `song`, `guestEntry`, `GUEST_POOL`. `scene()` and `synthPart()` are not reused, because they cannot place notes in a chosen pitch range or point cells at filled Pads.

Deviations and choices:

1. `fcVariationInput()` returns a `VariationCase` `{ source, input, guests, embedded }`, not a bare `VariationInput`, because the library, banks and Source_Scene must agree (Sound needs the part's Patch in `library`; pad cells need banks). `guests` and `embedded` are what a Project around the case needs.
2. Library: Factory_Presets plus 0 to 4 producer's Patches (`user-1`...), in random order (reversed half the time). Part Patch ids come from the library about 9 times in 10. The rest use `embedded-0`, a Patch held only by the Project (not in `library`), so the "Patch not in library" path is exercised. `fcScene()` alone draws its own library the same way.
3. Parts: median pitch in the melody range, the bass range, neither (24 to 27, 56 to 59, or 85 to 108), or no notes. Banks: 1 or 2, each either the usual shape or exactly one filled Pad. Pad cells: null, any ref, or (when any exist) a ref to a filled Pad. About a third of filled Pads borrow from a Guest_Entry; only the guests actually used are listed.
4. `fcSlotLayout()` Scenes use Factory_Presets and refs into bank `b1` only, so they fit any generated `padBanks()` first bank. Each slot is null, a named empty Scene, or an occupied Scene. `fcSongWithRepeats()` draws Sections from the occupied slots (slot 0 when none) and always has at least one Repeated_Section. `fcSong()` is half `song()` and half a repeating Song over slots 0 to 7.
5. `projectAround(...)` is an extra helper that builds a version 4 Project (embeds the producer's library Patches and the Project-only ones, default Mix). The sanity test checks that `validateProject` accepts it for generated cases and slot layouts, and that `validateScene`, `validatePadBank` and `validatePatch` accept every generated Scene, bank and Patch (Scenes and banks are also filtered through their validators inside the generators).
6. The sanity test checks coverage over seeded samples (seed 20260101): empty-`parts` Scenes, a part in neither range, a cell into a one-filled-Pad bank, every `EngineKind`, Guest_Entry-backed Pads and a Project-only Patch.
7. `tasks.md` is not ticked.

## Task 1.3

- Added `tests/app/P112-deterministic`, `P113-source-untouched`, `P114-in-key-and-in-range`, `P115-only-known-lanes-pad-banks-and-guest-entries`, `P116-valid-project`, `P117-aspect-budget` and `P118-subtle-keeps-the-rhythm` (all `.property.test.ts`), plus `tests/app/variation-helpers.ts` (shared `RUNS = 100`, Melody/Bass part finders, outcome serializer). Nothing under `tests/rights` was touched, and `variation.ts` was not changed.
- Each file ran once with `npx vitest --run <path>`, 100 runs each: P112 to P118 all passed (4 to 6 s each).
- `npm run typecheck`: the first two runs failed on readonly typing in P113 (my test code); fixed with casts in the test. Final run exit 0.
- Bugs found in `variation.ts`: none.

Deviations and choices:

1. `buildVariation` is internal, so P112 to P118 call `writeVariation` (which calls it with the given seed first). P112 compares the serialized outcome (Scene, sorted `changed`, sorted `usedPatches`) for structured clones of equal arguments, and for the uncloned arguments.
2. P113 checks the Source_Scene and the input are deep-equal to copies after the call, that the written Scene is a different object, and that scribbling over the written Scene leaves the source unchanged. The slot-index half of the design text belongs to `useVariations` (task 2.x), so it is not tested here.
3. P114 identifies the Melody_Part and Bass_Part with the same median-pitch rule the module uses (copied into `variation-helpers.ts`), and checks only parts whose notes changed. It asserts at least one changed part was seen across the run.
4. P115: a changed pad cell must resolve to a filled Pad; an untouched cell may already point at an empty Pad (the generator produces such cells), so only its bank is checked. Every resolved Pad's `slice.record` must be a Guest_Entry from the case's `guests`.
5. P116 builds a Project with `projectAround` (source in slot 0, Variation in a random free slot 1 to 7, a two-Section Song, and a `mutedParts` override when the source has parts). The Variation is named with `nextVariationName(source, [source.name])` before `validateScene` and `validateProject`. Cases where the source is empty or the module refuses are skipped with `fc.pre`.
6. P117 also asserts that every changed Aspect was ticked, and that the module's reported `changed` set equals the set that really differs.
7. P118 forces `strength: "subtle"` on the generated input. It checks drum hit set, filled pad-step indices, part count and each part's `(step, length)` pairs.
8. `tasks.md` is not ticked.

## Task 1.4

- Added `tests/app/audio/variation.test.ts` (23 tests). Nothing under `tests/rights` or `src/rights` was touched, and `variation.ts` was not changed.
- `npx vitest --run tests/app/audio/variation.test.ts`: 23 passed. `npm run typecheck`: exit 0 on the first run.
- Bugs found in `variation.ts`: none.

Coverage: naming (letter base "A2", worded base "Verse 2", skipping used names, number stripped from a numbered base, cut base keeps the number including " 10", digits-only base becomes "Scene 2"); refusal; `changeableAspects` (empty Scene, no Melody_Part, no Bass_Part, empty drum roll, Subtle with hits, empty pad row, one filled Pad versus two, engine with no alternative Patch); Subtle Aspect_Budget of 1 over 60 Seeds (exactly one Aspect, never drums, drum roll unchanged) and Clear at most 2.

Deviations and choices:

1. The module exposes no refusal text, only `{ ok: false, reason: "no-change" }`, so the tests assert that outcome. The Requirement 1.11 sentence is for `useVariations` (task 2.x / 4.1).
2. I used local fixtures in the test file rather than `variation-helpers.ts` or `variation-generators.ts`, since these are example tests on hand-built Scenes.
3. `tasks.md` is not ticked.

## Task 2.1

- Added `src/app/screens/SeanceTable/useVariations.ts`. Added to `src/app/audio/variation.ts` a pure Repeat_Pass planner: `repeatedSections(song)`, `repeatFreeSlots(slots, song)`, `planRepeatPass(slots, song, base, recordId)` and the types `RepeatPassBase`, `RepeatPlan`. Task 2.2 can test P119 through `planRepeatPass` or through `renderHook`. Nothing in the Bounce, the Mix, render code, `useScenes.ts`, `useProject.ts` or `SeanceTable.tsx` changed, so the default-mix Bounce of a Project without variations is unaffected.
- `npm run typecheck`: exit 0. `npx vitest --run tests/app/audio/purity.test.ts tests/app/audio/variation.test.ts`: 151 passed. `variation.ts` was already on the purity list; its new imports (`SCENE_SLOTS`, `isEmptyScene`, `Song` type) are from `src/app/audio/`.
- The hook is not wired into `SeanceTable.tsx` yet (task 3.1).

API the panel and the Program header need: `aspects/setAspects`, `strength/setStrength`, `sourceLabel` ("Scene A" or "Scene A, Verse"), `writeDisabledReason/onWrite`, `canAnother/anotherDisabledReason/onAnother`, `repeatDisabledReason/onRepeatPass`, `notice` (refusal or failure text, "" otherwise), `canUndo/undoLabel/onUndo`. Input: `{ scenes, project, recordId, recordKey, focusSceneTab?, announce? }`. `focusSceneTab(index)` is called after a write, re-roll or scene undo (the DOM ref lives in the panel). `announce` defaults to `say`; each action announces exactly once. The exported reason strings are `FULL_REASON`, `EMPTY_SOURCE_REASON`, `SUBTLE_DRUMS_REASON`, `NO_CHANGE_MESSAGE`, `ANOTHER_EDITED_REASON`, `NO_REPEATS_REASON`.

Deviations and choices:

1. Sound library: the hook passes `project.library` plus every Patch the Project holds only as an embedded copy (read from `project.currentProject().patches`, as non-factory entries), so those parts can be swapped. No new embedding code: the written Scene carries the final `patchId`s and the existing `build()`/`embedUsed` in `useProject` embeds them on the next render and autosave.
2. `writeVariation` keeps the source's name; the hook applies `nextVariationName` over every Scene name in the slots. "Another" keeps the Variation's existing name.
3. Repeat_Pass free slots: a slot counts as free when it is null or an empty Scene at the start of the pass and no Section plays it. The second condition goes beyond the spec: writing into an empty Scene that a Section points at would change what that Section plays. Each free slot is used once, in ascending order. A Repeated_Section whose Scene is empty, or that `writeVariation` cannot change, is skipped and uses no slot, but still counts in "m" of "Varied n of m repeats". `repeatDisabledReason` uses the same free-slot count (so a Song that points at all the empty slots reads as "All 8 scenes are in use").
4. Repeat_Pass announces "Varied n of m repeats. No free scenes left. Undo is available." when n < m (also when n < m because a Section could not be changed, a case the spec does not separate), else "Varied n repeat(s). Undo is available." A pass that varies nothing writes nothing, shows `NO_CHANGE_MESSAGE` and leaves the Undo entry alone.
5. Write/Another put the new Scene on the table with `scenes.applyNow(scene, index)`, which applies at once even while the table plays. `onSelect`'s "at the next bar" path is not used because it reads the slot from a render that has not happened yet. Task 3.1 may want to revisit this.
6. Variation_Undo is separate from `useScenes`' Undo. Undo of a write empties the slot (restores the slot's previous value), puts the Source_Scene back on the table and restores the page state (Aspects, Strength, "Another" record) from before. Undo of "Another" restores the previous Variation and the page state from before the press. Undo of a Repeat_Pass restores every slot and the Song as they were at the start. The Undo and the "Another" record drop on a Project load (`loadId` change: import or song switch).
7. "Another" is enabled only while the Variation's slot and the Source_Scene's slot still equal their JSON fingerprints taken at the write; `anotherDisabledReason` is "" until a Variation exists. A refusal on Another shows `NO_CHANGE_MESSAGE`; a thrown error shows "The variation could not be re-rolled." and keeps slot, selection and Undo as they were.
8. The first Seed uses a per-Visit counter (`useRef`) that increments only after a successful write.
9. `tasks.md` is not ticked.

## Task 2.2

- Added `tests/app/P119-repeat-pass-writes-only-free-slots.property.test.ts` (2 tests, 100 runs each, `RUNS` from `variation-helpers.ts`). Nothing under `tests/rights` or `src/rights` was touched, and `variation.ts` and `useVariations.ts` were not changed.
- `npx vitest --run tests/app/P119-repeat-pass-writes-only-free-slots.property.test.ts`: 2 passed (about 6 s). `npm run typecheck`: exit 0 on the first run.
- Bugs found in the code: none.

What it checks (through `planRepeatPass`, with `fcSongWithRepeats()`, `padBanks()` and `fcRecordKey()`, all Aspects ticked): inputs not mutated; every written slot was null or an empty Scene at the start; every other slot is identical to the input; each written slot appears once; Section count, `bars`, `chords` and `overrides` kept; the first Section of each Scene keeps its `sceneIndex`; a changed Section is a Repeated_Section that now points at a written slot; `validateProject` accepts `projectAround` of the result (after a JSON round trip).

Deviations and choices:

1. The task text names `fcSlotLayout()` too. `fcSongWithRepeats()` already builds on it, so the layout is drawn through that.
2. The renderHook case was practical (`tests/app/renderHook.ts` supports state, refs, memo, callback and effects). It passes minimal stand-ins for `scenes` and `project` (cast with `as never`), whose `setScenes` and `setSong` record the final slots and Song. It asserts that `onRepeatPass` leaves the slots and Song as `planRepeatPass` computes them, leaves them untouched when the button is disabled or nothing varies, and announces exactly once when something varied.
3. `tasks.md` is not ticked.

## Task 2.3

- Added `tests/app/screens/useVariations.test.ts` (28 tests), beside the other hook tests (`useDesk.test.tsx`, `useProject.test.tsx`). It uses `tests/app/renderHook.ts` as the P119 test does, with a stand-in for `scenes` and `project` that keeps real state (slots, Song, selection) and records `applyNow`, `focusSceneTab`, `setSong` and `announce` calls. Nothing under `tests/rights` or `src/rights` was touched, and `useVariations.ts` was not changed.
- `npx vitest --run tests/app/screens/useVariations.test.ts`: 28 passed on the first run. `npm run typecheck`: exit 0 on the first run.
- Bugs or requirement mismatches found in the hook: none.

Coverage: every reason string is asserted against its exported constant and, in one test, against the requirement text as a literal; each reason is also asserted as a literal in the test that triggers it (1.6, 1.7, 2.15, 4.7, 5.6, 5.7, and the 1.11 refusal text). Write: first empty slot (an empty Scene counts), selection, focus, one announcement, names "A2" and "Verse 2", source and other slots untouched, Song not written, Undo empties the slot and restores selection, refusal keeps the Undo entry. Another: same slot and name, source untouched, one Undo entry, Undo restores the prior Variation, single-level Undo, refusal and thrown failure (4.6) leave slot, selection and Undo as they were. Vary the repeats: later repeats get their own slots, first occurrences untouched, bars and overrides kept, singular and plural announcements, "Varied n of m" when slots run out and when a repeat is an empty Scene (notes "Task 2.1" choice 4), a no-change pass writes nothing, one Undo restores slots and Song.

Choices:

1. The announced sentences are asserted as literals as the hook writes them (for example "Verse 2 written into scene C from scene A. Undo is available."). Requirements 1.3 and 5.8 give the content, not the wording, so these literals pin the hook's choice. The "Varied n of m repeats. No free scenes left." sentence of Requirement 5.5 is asserted with the hook's added " Undo is available." suffix, which Requirement 5.8 asks for.
2. Not covered here: a Project load ending the Undo (`loadId`), and the Pads and Sound Aspects through the hook (they are covered by the module's own tests).
3. `tasks.md` is not ticked.

## Task 3.1

- Added `src/app/screens/SeanceTable/VariationPanel.tsx` and `variationpanel.css`. In `SeanceTable.tsx`: `useVariations` is created once in `Table` right after `useSynthDesk` (above both modes, outside any play-only guard, so task 3.2 can read `variations` for the Program header), and `<VariationPanel variations={variations} />` sits right after `<SceneStrip>` under the same `hasStems && mode === "play"` guard. No Bounce, Mix, render, `useScenes`, `useProject` or `useVariations` code changed. No existing test was edited.
- Checks, each run once: `npm run typecheck` exit 0. `npx vitest --run` on `tests/app/colour.test.ts`, `tests/app/build/colour-literals.test.ts`, `tests/app/components/SceneStrip.test.tsx`, `tests/app/a11y/song-builder.test.tsx` and `tests/app/screens`: 28 files, 468 tests passed (includes `useVariations.test.ts`). `tests/app/components/panel-headings.test.tsx` (renders `Table`) run once as well, see the result line in the report.
- The panel has no test of its own yet (task 3.3 runs the a11y scan on it, task 4.1 the example tests). No browser check was run.

Choices:

1. `focusSceneTab` is passed from `SeanceTable` and focuses `#ss-tab-<letter>` (the id `SceneStrip` gives each tab), since the tab refs live inside `SceneStrip` and it was not changed.
2. Controls: five native checkboxes in a `fieldset` ("What may change"); Strength as `role="radiogroup"` of three `role="radio"` buttons with `aria-checked`, one Tab stop, Arrow/Home/End roving (same key handling as `ModeBar`); "Write a variation of <sourceLabel>", "Another" and "Undo variation (<label>)" use `aria-disabled` with an early return in `onClick`, never `disabled`.
3. Reason lines: the write line shows `notice` when set, else `writeDisabledReason`, and is the write button's `aria-describedby`. "Another" has its own line for `anotherDisabledReason`, also its `aria-describedby`. The Undo button has no reason line (its label says what it undoes). Each line is always rendered with `min-height: var(--space-6)`. The panel adds no live region, since the hook already announces through `say()` once per action.
4. Reduced motion: the only movement is a fade of `--dur-fade` on the warning line and an opacity transition on buttons, so the reduced-motion block repeats the same fade.
5. No new token. The CSS uses `--surface-1/2`, `--line-brass`, `--line-control`, `--parchment*`, `--amber*`, `--oxblood-text`, space, text, radius and `--dur-fade` tokens.
6. `tasks.md` is not ticked.

## Task 3.2

- Added `src/app/screens/SeanceTable/VaryRepeats.tsx` and a few rules (`.vr*`) at the end of `variationpanel.css`. In `SeanceTable.tsx`: one import and `<VaryRepeats variations={variations} />` inside the existing `headerSlot` fragment, after `bounceButtons`. `ProgramProps` and `Program.tsx` are unchanged. No Bounce, Mix or render code changed. No existing test was edited.
- Checks, each run once: colour tests, colour-literals test, `tests/app/a11y`, `tests/app/screens` and `panel-headings.test.tsx` (29 files, 484 passed); `tests/app/components/Program.test.tsx` (6 passed); `npm run typecheck` exit 0. No browser check was run.

Choices:

1. Button: visible text "Vary the repeats", accessible name "Vary the repeats in the song" (starts with the visible text). It uses `aria-disabled` (early return in `onClick`, never `disabled`) and `aria-describedby` pointing at a reason line that is always rendered, `min-height: var(--space-6)`. The line shows `notice` (warn colour) when set, else `repeatDisabledReason`. Styled with the existing `pb-btn` (44 px minimum, `aria-disabled` look already defined in `padbank.css`) so it matches Bounce, Stop and Play song.
2. Undo: the same "Undo variation (<label>)" button (`undoButtonLabel` from the panel, `onUndo`) sits beside it in the header, because the Variation_Panel is only mounted in Play mode, so otherwise a pass could not be undone in Arrange mode. It uses `aria-disabled` while there is nothing to undo.
3. Tokens only (`--space-*`, the existing `.vp-reason` rules). I did not read the Program mockup beyond what `pb-btn` already draws; the disabled look comes from the existing class.
4. `tasks.md` is not ticked.

## Task 3.3

- Added `tests/app/a11y/variation-panel.a11y.test.tsx` (14 tests). No component, CSS, existing test, `src/rights` or `tests/rights` file changed. `tasks.md` is not ticked.
- Checks, each run once: `npx vitest --run tests/app/a11y/variation-panel.a11y.test.tsx` 14 passed; `npx vitest --run tests/app/colour.test.ts tests/app/build/colour-literals.test.ts` 177 passed; `npm run typecheck` exit 0. No violations found, so nothing needed fixing.
- Colour coverage: `colour-literals.test.ts` walks every `.css`/`.ts`/`.tsx` under `src/app/` (except `tokens.css`), so `VariationPanel.tsx`, `VaryRepeats.tsx` and `variationpanel.css` are already scanned. `colour.test.ts` reads `tokens.css` only, and no token was added.
- The scan test renders both components through `scanMarkup` in five states: enabled, disabled with reasons, notice shown, Another and Undo visible, and Subtle with one Aspect. It also asserts: one Tab stop on the radiogroup and the Arrow/Home/End keys calling `setStrength` with the next choice; the five checkbox names; the write button's name "Write a variation of Scene A, Verse"; every `aria-describedby` resolving to a rendered `.vp-reason` line (empty or not), in every state, for both components.

Deviations and choices:

1. The test uses a stand-in `UseVariations` object and the `hookHarness` `mount` for the key handling (it calls `onKeyDown` as a key press would). No browser was used, so real focus movement is not checked here.
2. Look-v2 `Program.dc.html` has no disabled or reason-line control (no `disabled`, `aria-disabled` or reason text in it), so there was nothing to match and the CSS is unchanged. The disabled look stays the existing 0.55 opacity with `not-allowed`, and `pb-btn`'s own `aria-disabled` look for "Vary the repeats".

## Task 3.4

- `npm run build`: exit 0. `npm run check:bundle`: exit 0 ("ok"). Each run once. `tasks.md` is not ticked; no code, budget or script changed.
- Entry chunk `assets/index-CnIZ_EFj.js`: 275184 B raw, 85223 B gzip; budget 93184 B (unchanged). The check does not print a pre-feature entry size, and notes.md records none for the entry alone. Compared with the 85263 B JS figure from Task 0.1 (first-load check): 85223 B is 40 B lower, so the entry did not grow. The exact before/after comparison is to be redone with the first-load check in 6.2. The 0.1 figure may count more than the entry chunk, so treat this as indicative.
- Seance chunk `assets/SeanceTable-Cct7zAoF.js`: 352459 B raw, 110434 B gzip.
- Boundary: searched every built JS file for unique strings from the new code. "Write a variation", "Vary the repeats", "Undo variation", "What may change", "All 8 scenes are in use", "Nothing to change with these choices", "No scene repeats in this song" and "could not be re-rolled" appear only in the SeanceTable chunk, not in the entry chunk. No fix to imports was needed. `ROUTE_MARKERS` unchanged; the seance marker is still only in the SeanceTable chunk.

## Task 4.1

- Added `tests/app/scene-variations.examples.test.ts` (5 tests). No source, frozen file, fixture, `tests/rights` or `tasks.md` change.
- Checks, each run once: the new file 5 passed (about 14 s); `tests/app/engine/frozen-reference.test.ts` 7 passed; `npm run typecheck` exit 0.

Cross-references (not duplicated): naming rule (1.4, 1.5) is in `tests/app/audio/variation.test.ts`. Each disabled reason (1.6, 1.7, 2.15, 4.7, 5.6, 5.7), "Another" end to end (Requirement 4) and the 1.11 refusal through the hook are in `tests/app/screens/useVariations.test.ts`.

New:

1. Default_Mix Bounce: `runFixtures` from `tests/app/engine/frozenRun.ts` runs the real `src` bounce, stem bounce and `prepareGuests` (the same wiring as `bounceDefaultPath.test.ts`) on the Frozen_Reference's fixture Projects, none of which holds a Variation. Every file's SHA-256 must equal `bounce-goldens.json`.
2. The same fixtures run again after `writeVariation` was called twice on an unrelated generated Scene (nothing written into a Project). Every output is compared byte for byte with the first run, and again with the goldens. Importing `variation.ts` is implied by the call.
3. Round trip (6.7): 25 seeded generated cases; each Variation is named with `nextVariationName`, put in slot 1 of `projectAround`, then `serializeProject` and `parseProjectText`. Scenes, Song and Patches are equal, and re-serializing gives the same text.
4. Provenance (6.6): `buildProvenanceFile` is pure and reachable, but its inputs are only the host text, the audible Guest_Entries and their texts, so a Variation cannot reach it. The test checks the no-guest output is the host text and never names the Variation, and a guest output is the same with and without a Variation existing. A Bounce-level comparison would need the fetch layer that `frozenRun.ts` keeps private (`guestDeps`); the `song-guest` goldens in item 1 cover the real `prepareGuests` text.

Choices: the sampled cases use fast-check `fc.sample` with fixed seeds (20260101 and 7), so the run is deterministic. The Variation scene in (1) of the provenance tests is not an input to the call; that is the point, as no API takes one.

## Task 5.1

- Added `scripts/scene-variations-checks.ts`. Output: `.kiro/specs/scene-variations/checks/scene-variations/` (`scene-variations-results.json` and `variation-panel-1280x800.png`, `-768x1024.png`, `-360x780.png`, all element captures). Downloads stay in the browser's own temp folder; no file was written into the repo besides the output folder.
- Command: `npx tsx scripts/scene-variations-checks.ts --out .kiro/specs/scene-variations/checks/scene-variations`. Run twice: the first run exited 1 on step 6, the second exited 0 (all 13 checks passed, 0 blocked requests expected). `npm run typecheck`: exit 0. No app code changed, so there are no app fixes to record.
- First run failure was a bug in my check, not the app: for each later repeat I also asserted that the first Section with the same `sceneIndex` was not the repeat itself, which is always true once the repeat points at its own Variation. I removed that line. No assertion was weakened: the check still requires a new, previously empty slot, distinct per repeat, the same bars, the first occurrence keeping its Scene, and every original Scene unchanged.

Results (Starter song on `columbia-14093-d-down-home-blues`, source Scene B "Verse"):

1. Write: selected E (next free), name "Verse 2" (equals `nextVariationName`), source unchanged.
2. Scene Bounces: source and Variation both peak 0.8913, same size (768454 B), bytes differ.
3. Another: slot E changed, source unchanged. 4. Undo: slot E back to the first Variation.
5. Fresh write went to F, Undo emptied F (slot null), E untouched.
6. Vary the repeats (fresh page, Arrange): 6 Sections, 2 later repeats: section 5 Scene B to E "Verse 2", section 6 Scene C to F "Chorus 2"; first occurrences and all original Scenes unchanged.
7. Song bounce: peak 0.8913, not silent.
8. Element screenshots of `.vp`: 1216x289, 704x289, 344x457 px.
9. First Scene tab shift across a write: 0 px top and left at all three sizes.

Deviations and choices:

1. Scene Bounce control: the existing "Bounce scene" button (in the Scene strip's action row) is used, with its confirm-US dialog.
2. Steps 6 and 7 run in a fresh browser context with a new starter, because step 5 leaves the first Variation in slot E and the Variation_Undo is single level. Steps 1 to 5 run in Play mode, steps 6 and 7 in Arrange mode (where "Vary the repeats" lives).
3. Saved Scene and Song content is read from the Project's autosave in `localStorage` (after the 500 ms debounce), not from React state.
4. The tab shift is measured in page coordinates (viewport position plus scroll), since pressing Write scrolls the page; the viewport values are also recorded in the details.
5. Steps 1 to 7 run only at 1280 x 800 (the bounces are slow). Steps 8 and 9 run at all three sizes.
6. The Variation's Scene Bounce has the same peak and size as the source's, so only the bytes differ; the check follows the spec (peak above 0, not byte-equal).
7. `tasks.md` is not ticked.

## Task 6.2 fix: panel layout

**Cause.** The Variation_Panel is mounted right after `<SceneStrip>` in `SeanceTable.tsx`, above the lanes. In its first form it was a framed card with the five checkboxes, the Strength radiogroup, then the buttons over their reason lines. At 1280 x 800 with scrollY 0 it pushed the first lane surface from y = 581.28 (mixing-desk `results.json`, `data.dragHitTest`) to y = 886.66 (height 96), below the 800 px viewport, so `drag-replaces-selection` hit nothing.

**Choice (deviation): option (a).** The panel is now one compact row on the Scene strip line, with no frame of its own: "Write a variation of <Scene>", "Another", a "Choices" disclosure button (`aria-expanded`, `aria-controls`) and "Undo variation". Each button group keeps its reserved two-line reason line (`--space-6`) right under it, so the row has a fixed height. The five checkboxes and the Strength radiogroup are in the `.vp-choices` region, which is `hidden` until the user opens "Choices". Opening it is user-initiated, so its shift is expected. `.vp` stays the root class. The write button's name and the Undo name (`/^Undo variation/`) are unchanged. Tokens only, 44 x 44 controls and the reduced-motion rules are unchanged. The a11y test gained a check that the disclosure starts closed (`aria-expanded="false"`, region hidden), that `aria-controls` names the region, and that a press opens it.

**Lane surface y at 1280 x 800, scrollY 0 (`data.dragHitTest.box.y`):**

| State | Lane y | Lane bottom | Panel height |
|---|---|---|---|
| Before the feature (mixing-desk) | 581.28 | 677.28 | none |
| First panel | 886.66 | 982.66 | 118 + 16 gap |
| Compact row, still framed | 715.28 | 811.28 | 118 |
| Compact row, no frame (final) | 689.28 | 785.28 | 92 (from `panel-screenshot`) |

The lanes are now fully inside the viewport, 108 px lower than before the feature: 92 px of panel plus the table's 16 px gap.

**Results.**
1. `npx vitest --run tests/app/a11y/variation-panel.a11y.test.tsx tests/app/build/colour-literals.test.ts tests/app/components/panel-headings.test.tsx`: exit 0, 3 files, 57 tests passed.
2. `npm run typecheck`: exit 0.
3. `npx tsx scripts/check-browser.ts` (checks dir `.kiro/specs/scene-variations/checks/check-browser`): exit 1, 43 of 44 passed. `drag-replaces-selection` still fails, but no longer from layout. `dragHitTest.hit` is now the voice `lane-surface` (`isSurface: true`) at y = 737.28, fully on screen. Yet the selection stays at the preselection 14.873..19 instead of the dragged 41.75..91.85. Something else is cancelling or overwriting the drag. This is open.
4. `npx tsx scripts/scene-variations-checks.ts --out .kiro/specs/scene-variations/checks/scene-variations`: exit 0, all passed. The panel measures 1216 x 92 at 1280 x 800, 704 x 200 at 768 x 1024 and 344 x 252 at 360 x 780.

## Task 6.2 fix: drag check

**Cause.** Position, not re-render. With the panel above the lanes the voice `.lane-surface` sat at y = 737.28 (bottom 785, in the strip the Mini_Player reserves), and the drag never reached the surface's `dispatch`. Before the feature the lane was at y = 581.28 and the drag worked. I did not trace which browser step drops the pointer in the Mini_Player band (focus scroll or capture); the experiments isolate position as the only variable.

**Evidence (`check-browser.ts`, each run once, same code except where the panel is mounted):**
1. Panel not rendered (`false ? <VariationPanel/>`): `drag-replaces-selection` PASSED, exit 0. The hook still ran in `Table`, so its `useMemo` re-renders are not the cause.
2. Panel rendered below the lanes (before the `st-tabs` tablist): PASSED, exit 0. The panel and its re-renders are active, so they do not cancel the drag either.
3. Panel above the lanes, after `<SceneStrip>`: FAILED (selection stayed 14.873..19).

**Fix (deviation from task 3.1).** `<VariationPanel variations={variations} />` moved in `SeanceTable.tsx` from right after `<SceneStrip>` to right after the lanes block, before the `st-tabs` tablist. Same guard (`hasStems && mode === "play"`). The lanes are back at their pre-feature position. `.vp`, button names, tokens, 44 x 44 controls, reserved heights and the a11y test are unchanged. The panel is still in the play-mode flow, just under the lanes, so it sits next to the pad and drum tabs instead of the Scene strip. The "Choices" disclosure now opens below the lanes and cannot push them.

**Results.**
1. `npx vitest --run tests/app/a11y/variation-panel.a11y.test.tsx tests/app/components/panel-headings.test.tsx tests/app/screens`: exit 0, 26 files, 291 tests passed.
2. `npm run typecheck`: exit 0.
3. `npx tsx scripts/check-browser.ts` (checks dir `.kiro/specs/scene-variations/checks/check-browser`): exit 0, `drag-replaces-selection` PASSED. Env var removed afterwards.
4. `npx tsx scripts/scene-variations-checks.ts --out .kiro/specs/scene-variations/checks/scene-variations`: exit 0, all passed (panel 1216 x 92, 704 x 200, 344 x 252).

Probe output went to `%TEMP%`; the throwaway `checks/probe-tmp` folder was deleted.

## Task 6.2 fix: desk layout shift

**Cause.** Every recorded shift source was a `.mx-meter-value` span (in `.mx-meter-readout`), never the Variation_Panel or VaryRepeats. The readout is a centred flex column, so the value span was as wide as its text. When the text changed between "-inf", "-10.9 dB" and "-126.6 dB", the span's left edge moved by a fraction of a pixel (y unchanged, height 24 or 8.14). Chrome counts that as a layout shift; `check-desk-scenario.ts` counts any shift whose source is inside `.mx-panel`. The score is tiny and depends on which meters are in the viewport and on the text at that moment. The panel mounted above the desk changes which strips are on screen, so a latent meter shift started to register.

**Evidence.** A probe (`%TEMP%\gp-probe\probe.ts`, a copy of the check with the layout-shift `sources` and their rects added; nothing added to the repo) gave, before the fix, `SPAN.mx-meter-value par=mx-meter-readout 629->629 h24->24` (0.000019 at 768) and `0->0 h8.14->8.14` (0.000007 at 1280), with the score varying from run to run (0 at some sizes, 0.00007 at others). After the fix the probe gave 0 entries at all three sizes in 3 consecutive runs. I did not need the render-as-null experiment: the sources name the element.

**Fix.** `src/app/screens/SeanceTable/mixpanel.css`: `.mx-meter-value { align-self: stretch; }`, so the value box fills the readout and its width and left edge no longer depend on the text. No colour, size or spacing literal added. The panel, VaryRepeats, reserved heights, `.vp`, button names, 44 x 44 controls and the a11y test are unchanged. The check script is unchanged. Bounce, Mix and render code are not touched.

**Runs** (each once):
1. `npx vitest --run tests/app/a11y/variation-panel.a11y.test.tsx tests/app/screens tests/app/components/panel-headings.test.tsx`: exit 0 (26 files, 291 tests).
2. `npm run typecheck`: exit 0.
3. `npx tsx scripts/check-desk-scenario.ts --out .kiro/specs/scene-variations/checks/desk-scenario`: exit 1. `no-layout-shift-drag-meter-solo` PASSED at all three sizes with 0 shift and 0 entries. The one failure is `default-mix-bounce-after-reset-matches-untouched-desk-bounce@1280x800`: its largest step was 18 against a noise floor of 14 (the two untouched Bounces differ run to run by up to 14 to 18 steps, about -113 dBFS). That check passed in the probe runs of the same script minutes earlier, so it is a Bounce noise-floor flake, not related to this change. Not touched. The two `not-run` entries are the usual ones.
4. `check-browser.ts` with `GRAMOPHANTOM_CHECKS_DIR` set to `.kiro/specs/scene-variations/checks/check-browser`: exit 0 ("All checks passed.").
5. `npx tsx scripts/scene-variations-checks.ts --out .kiro/specs/scene-variations/checks/scene-variations`: exit 0.

`tasks.md` is not ticked.

## Task 4.2

- `git status --porcelain -- tests/rights src/rights tests/app/engine/frozen package.json package-lock.json` printed nothing (exit 0).
- `npx vitest --run tests/app/engine/frozen-reference.test.ts`: 7 passed, unedited.
- At that point the only modified tracked files were SeanceTable.tsx and purity.test.ts.
- An attempt to append these notes with a PowerShell command was blocked by the rights-guard hook, because the command text named the protected folders. That was a false positive: nothing under them was touched. It was not retried, and the notes are written here instead.

## Task 6.1, first pass

- `npm run typecheck`: exit 0.
- `npm test`: exit 1. Two new tests timed out at the 5 s default under full-suite load: P119 "useVariations.onRepeatPass applies the plan" and variation-generators "fcScene() is valid". Both passed alone.
- Fix: explicit timeouts (120000 ms on both P119 tests, 60000 ms on the generator test). No assertion changed.
- Rerun: typecheck exit 0, then `npm test` exit 0 (324 files, 2965 passed, 1 todo).
- `npm run build`: exit 0. `npm run check:bundle`: exit 0, entry 85223 B gzip, budget 93184 B. `npm run check:licenses`: exit 0.
