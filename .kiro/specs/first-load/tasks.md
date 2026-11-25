# Implementation Plan: first-load

## Overview

A small spec in TypeScript, in the order the measurements need: the measurement script and its baseline first, then the route split, fallback and prefetch, the bundle budget, the font preloads, the Patch bar rename, the tests, the "after" measurement and every existing check.

Rules for every task:

- Commands run in PowerShell 7, one at a time in the foreground, with output to the TEMP folder, never into the repo. Run tests with `npx vitest run <path>`, never in watch mode.
- No change to the rights gate module or its protected tests. No new dependency. No colour literal outside `src/app/styles/tokens.css`.
- No assertion is loosened, skipped or deleted.

## Tasks

- [x] 1. Measurement script and baseline
  - [x] 1.1 Create `scripts/first-load-check.ts`
    - In-process server for the built output with gzip and the Dev_Server pass-through; Edge through playwright-core; the Throttle_Profile; FCP, LCP, CLS, JS bytes before idle, fonts and first-viewport faces; prefetch, click-to-title, needle drop and fallback position checks; `results.json`, `summary.md` and screenshots in `.kiro/specs/first-load/checks/`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [x] 1.2 Build the unchanged code and run `npx tsx scripts/first-load-check.ts --label baseline`
    - _Requirements: 7.8_
  - [x] 1.3 Capture the computed styles of the Patch bar, the pad bank panel and every other `.pb-btn` on the Dev_Server before the rename (probe kept outside the repo)
    - _Requirements: 6.3_

- [x] 2. Split the App by route
  - [x] 2.1 Create `src/app/lib/lazyOnce.ts` and `src/app/lib/routeChunks.ts`
    - `lazyOnce`, the three loaders and `prefetchRoute`, which ignores a failure
    - _Requirements: 3.3, 3.4_
  - [x] 2.2 Create `src/app/components/ScreenFrame.tsx` and `frame.css`
    - `RecordFrame`, `SeanceShell`, `RouteWait`, `RouteBoundary` and the three sentences; move the frame and shell rules out of `turntable.css` and `seance.css` unchanged
    - Make `TurntableFrame` and `SeanceFrame` render the shared frames with unchanged markup
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6_
  - [x] 2.3 Make `App.tsx` load the three screens with `React.lazy`, each in its own `RouteBoundary` and `Suspense`
    - Record and séance fall back to `RouteWait`; the export sheet falls back to nothing
    - Add the `chunkMarker` to `Turntable`, `SeanceTable` and `ExportSheet`
    - _Requirements: 1.1, 1.2, 1.3, 1.6, 1.7, 1.8, 2.4_
  - [x] 2.4 Prefetch on the Shop_Floor and the Mini_Player
    - Record cards and the Tonight link on pointer enter and focus; Hear it built and Summon tonight's spirits for their target; Open record in the Mini_Player
    - _Requirements: 3.1, 3.2, 3.5_
  - [x] 2.5 Build with source maps, break the entry down by module, and move out anything else the Shop_Floor never runs before input
    - _Requirements: 1.4, 1.5_

- [x] 3. Entry budget in `check:bundle`
  - [x] 3.1 Add `chunkSizes`, `budgetFailures`, `formatSizes`, `ROUTE_MARKERS` and `ENTRY_GZIP_BUDGET`; print every chunk's raw and gzip size; fail over budget and on a route marker in an eager chunk; keep every existing rule
    - Set the budget from the built entry's gzip size plus about 10 percent, rounded up to a whole kilobyte
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

- [x] 4. Fonts
  - [x] 4.1 Add `src/app/styles/firstViewportFonts.ts` and the `preloadFonts` plugin in `vite.config.ts`
    - Preload the two Bodoni Moda files that draw the hero heading (the owner's choice after the five-file measurement); fail the build when a name matches no built file or more than one
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 5. Patch bar class names
  - [x] 5.1 Rename every Patch bar class to `patchbar-*` in `PatchBar.tsx` and `patchbar.css`, and carry over the properties each panel received from the other file
    - _Requirements: 6.1, 6.2, 6.3_
  - [x] 5.2 Update the browser-check selector in `scripts/look-v2-shots.ts` and compare computed styles against task 1.3
    - _Requirements: 6.3, 6.4_

- [x] 6. Tests
  - [x] 6.1 Write property test P86 in `tests/app/lib/P86-lazy-once.property.test.ts`
    - **Property 1: A lazy route loader runs once and retries after a failure**
    - **Validates: Requirements 3.3, 3.4**
  - [x] 6.2 Write property test P87 in `tests/app/build/P87-entry-budget.property.test.ts`
    - **Property 2: The entry budget fails exactly when the entry is over it**
    - **Validates: Requirements 4.1, 4.2**
  - [x] 6.3 Unit tests for the frames, the route prefetch, the class split, the fonts and the measurement helpers
    - _Requirements: 2.1, 3.4, 5.1, 5.3, 6.1, 6.2, 7.3_

- [x] 7. Measure and verify
  - [x] 7.1 Build and run `npx tsx scripts/first-load-check.ts --label after`
    - _Requirements: 7.8, 3.6, 3.7, 2.3_
  - [x] 7.2 Run `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, `scripts/check-browser.ts`, `scripts/look-v2-shots.ts` (with `GRAMOPHANTOM_CHECKS_DIR` unset), the first-visit checks and the guest-scenario check, one at a time
    - _Requirements: 8.1, 8.2, 8.3_
  - [x] 7.3 Write `notes.md` with the before and after numbers, the budget, the font decision and every deviation
    - _Requirements: 8.4_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["2.1", "2.2", "4.1", "5.1"] },
    { "id": 3, "tasks": ["2.3", "5.2", "6.1"] },
    { "id": 4, "tasks": ["2.4", "3.1"] },
    { "id": 5, "tasks": ["2.5", "6.2", "6.3"] },
    { "id": 6, "tasks": ["7.1"] },
    { "id": 7, "tasks": ["7.2"] },
    { "id": 8, "tasks": ["7.3"] }
  ]
}
```

## Notes

- Task statuses are set as the work lands; any task that cannot finish stays open and is explained in `notes.md`.
- Property numbers P86 and P87 follow guest-spirits, whose design reserves up to P85.
