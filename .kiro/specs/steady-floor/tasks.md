# Implementation Plan: steady-floor

## Overview

A small follow-up to first-load in TypeScript and CSS: measure the shifts, reserve the hero's featured space and the arriving band, match the label font's fallback, assert CLS, then run every check.

Rules for every task:

- Commands run in PowerShell 7, one at a time in the foreground, with output to the TEMP folder, never into the repo. Tests run with `npx vitest run <path>`, never in watch mode.
- No change to the rights gate module or its protected tests. No new dependency. No colour literal outside `src/app/styles/tokens.css`.
- The entry budget, the font preloads, the needle drop and the prefetch stay as they are. No assertion is loosened.

## Tasks

- [x] 1. Shift list and baseline
  - [x] 1.1 Record each shift's sources with their boxes before and after in `scripts/first-load-check.ts`, list every shift above 0.001 in `summary.md`, and add `--out`
    - _Requirements: 3.1_
  - [x] 1.2 Run `npx tsx scripts/first-load-check.ts --label baseline --out .kiro/specs/steady-floor/checks` on the unchanged app
    - _Requirements: 3.2, 5.6_

- [x] 2. Phases
  - [x] 2.1 Add `featuredPhase`, `DetailState`, `arrivalsPhase` and `ArrivalsPhase` to `src/app/lib/featured.ts`
    - _Requirements: 1.7, 2.1_
  - [x] 2.2 Make `useFeatured` track the detail request and return `{ info, phase }`; export `cratesSettled`; pass `featuredPhase` to the view
    - _Requirements: 1.4, 1.5, 1.7_

- [x] 3. Reserve the hero's featured space
  - [x] 3.1 Placeholders for the two brass controls, the Tonight_Card in every phase, `aria-busy` on the copy while waiting, and the quiet lines
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6_
  - [x] 3.2 Fix the Tonight_Card's box in CSS: one title line with ellipsis, two line-clamped lines, one badge row; inner focus outline on the cut title
    - _Requirements: 1.3, 5.4_

- [x] 4. Reserve the arriving band and its nav link
  - [x] 4.1 Show the band and the nav link whenever no search is active; the shelf Placeholders, the quiet lines, `aria-busy`, and the three-line sentence box
    - Keep the arrivals alert and its one Try again in the crates section
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 5.4_

- [x] 5. The kicker's font swap
  - [x] 5.1 Add the two `Big Shoulders Fallback` faces to `fonts.css` and name them in `--font-label`
    - _Requirements: 3.3, 5.2_

- [x] 6. CLS assertion
  - [x] 6.1 Fail the `after` run at each size when any run's CLS is 0.05 or above, naming every run's CLS and the worst one
    - _Requirements: 4.1, 4.2_

- [x] 7. Tests
  - [x] 7.1 Write property test P88 in `tests/app/lib/P88-featured-phase.property.test.ts`
    - **Property 1: The hero never says "none" while a featured record can still arrive**
    - **Validates: Requirements 1.4, 1.5, 1.7**
  - [x] 7.2 Unit tests in `tests/app/steady-floor.test.tsx` for the phases, the view in each phase, the cut title and the fallback faces
    - _Requirements: 1.1, 1.2, 1.5, 1.6, 2.1, 2.2, 2.3, 2.5, 2.6, 3.3_

- [x] 8. Measure and verify
  - [x] 8.1 Measure the `none` featured state both ways (space kept, space collapsed) and keep the one that measures better
    - _Requirements: 1.5_
  - [x] 8.2 Build and run `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/steady-floor/checks`, then fix or explain every shift above 0.001
    - _Requirements: 3.2, 4.3, 5.3_
  - [x] 8.3 Run `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, `scripts/check-browser.ts`, `scripts/look-v2-shots.ts` (with `GRAMOPHANTOM_CHECKS_DIR` unset), the first-visit checks, the guest-scenario check and `npx tsx scripts/first-load-check.ts --label after`, one at a time
    - _Requirements: 5.1, 5.2, 5.3, 5.5_
  - [x] 8.4 Write `notes.md` with the before and after shift lists, the `none`-state decision, the results and every deviation
    - _Requirements: 1.5, 3.2, 5.6_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "5.1", "6.1"] },
    { "id": 2, "tasks": ["2.2", "7.1"] },
    { "id": 3, "tasks": ["3.1", "4.1"] },
    { "id": 4, "tasks": ["3.2", "7.2"] },
    { "id": 5, "tasks": ["8.1"] },
    { "id": 6, "tasks": ["8.2"] },
    { "id": 7, "tasks": ["8.3"] },
    { "id": 8, "tasks": ["8.4"] }
  ]
}
```

## Notes

- Property number P88 follows first-load's P87.
- The `after` run in the default folder updates first-load's `after` entry to the steady-floor build, as the final check list asks.
