# first-visit notes

## Reviewer decisions applied
1. Sampler bass follows chords too: `bassPart` no longer has the Upright-only guard. A starter test asserts every bass part (Upright and Sampler) has `followChords`.
2. The no-spirits line is a `role="status"` paragraph above the player panel on the Turntable (`DeckView` takes a `notice` prop).
3. "Press Undo to restore your song." is appended to the "Starter summoned" announcement only when the Project had content (in `useScenes.applyStarter`, so it applies to every starter, not only Hear it built).
4. `LaneSurface.tsx` changed by two optional callbacks (`onCarry`, `onDropOnPad`). All existing lane, chop, phrase and audition tests pass unchanged.

## Cause of the missing lane-to-pad drag
A lane had no drag source: pressing on a lane always started a new selection, and the only drag source was the "Drag the selection onto a pad" button (HTML5 drag and drop). Pads only listened for HTML5 `DragEvent`s. Fix: a press inside the held selection that leaves the lane (16 px slop) becomes a carry. Release over a `[data-pad-index]` fills that pad; release anywhere else changes nothing. A release inside the lane behaves as before. The page also scrolls while a carry is near the top or bottom edge, because at 1280 x 800 the pads are about 1000 px below the lane (the browser check needed this: without it the drop could not be reached). The button and HTML5 path are untouched.

## Deviations from tasks.md
- Property tests live flat in `tests/app/` (P65, P66, P67), matching P60 to P64, not in subfolders. Their generators are inline; `tests/app/generators.ts` is unchanged.
- `shortName` appends no ellipsis (R4.3); the design's sample code did. Example: "Voice phrases A" gives "Voice p. A".
- Section headers show "2 bars" and "Scene A" as two flex-wrapped items (stacked in narrow columns, side by side in wide ones) with no "·" separator, which would dangle when wrapped.
- Task 4.5's Seance_Table fallback tests (empty Song, failed audio) are covered by the browser check, not a component test: the table needs a live engine.
- R6.9 (no-stems fallback in the browser): the Dev_Server data has no such record; covered by the `hearItBuilt` unit test and the `NO_SPIRITS_NOTICE` text test only.
- `runFirstVisitShots` is the same run as `runFirstVisitChecks` (one pass writes both results and screenshots).
- Screenshot numbering: 01 shop floor, 02 Arrange after the button (3 sizes), 03 guide (2 sizes), 05 blues chord row, 06 lane-to-pad drop. There is no 04.

## Existing tests changed
- `tests/app/audio/starter.test.ts` (appended cases; no assertion changed). `tests/app/audio/purity.test.ts` (file list).
- `tests/app/components/panel-headings.test.tsx`: its "Bounce song" button finder now matches `data-bounce-song`, because the guide adds a second button with that text.
- `patchFile.test.ts` timed out once in a full parallel run (5 s limit, property test) and passes alone. It is unrelated.

## Rights
No rights file was edited. The whole-repo `git status --short` lists none. The reviewer should run the per-folder `git status` check from task 9 in their own terminal (see the report).
- better-songs superseded P65-starter-chords: the starter no longer carries a chord plan or a bass line; R2's 'every starter bass follows the chords' is replaced by better-songs Requirement 4 (no generated melody or bass).
