# Implementation Plan: song-form-polish

## Overview

Four fixes, in order: whole cycles, Bar 1 transitions, the band riser, then the parity test, the browser check and the final checks.

Rules for every task:
- Commands run in PowerShell 7, one command per line. Tests run with `npx vitest run <path>`, never in watch mode.
- No commits, no deploy, no `--remote`.
- Nothing changes in the rights-gate folders or their tests. No colour literal outside the token file.
- Never weaken an assertion; update a test only where this spec changes its subject, and list it in `notes.md`.

## Tasks

- [x] 1. Whole cycles in the starter
  - [x] 1.1 Add `starterSections(form)` and reset the chord cursor per Pair in `starterChords.ts`; build the Song from it in `starter.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_
  - [x] 1.2 Write property test P68 in `tests/app/P68-starter-whole-cycles.property.test.ts`
    - **Property 1: Pairs start at bar 1 and whole cycles**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5**
  - [x] 1.3 Update the tests whose subject changed (P65 shape check, `starter.test.ts` blues cases) and the first-visit browser check's exact chord expectation
    - _Requirements: 1.10_

- [x] 2. A transition in Bar 1 plays live
  - [x] 2.1 Add `startedAt()` to `tableCore.ts`, and schedule Bar 1's effects after `play()` in `songPlayer.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.6, 2.7_
  - [x] 2.2 Extend `tests/app/engine/songPlayer-transitions.test.ts` with Bar 1 riser, tape stop, later-Section start, not-started and no-double cases; add Drop and fill Bar 1 cases
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

- [x] 3. A riser from the band
  - [x] 3.1 Add the band data and pure functions to `transitions.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.9_
  - [x] 3.2 Write property tests P69 and P70 in `tests/app/P69-band-riser-source.property.test.ts`
    - **Property 2: Band source is inside the window**
    - **Property 3: Risers pick their source by the stem**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.6, 4.9**
  - [x] 3.3 Extend `playRiser`, and pass the band buffer from `bounce.ts`, `tableCore.ts` and the song player (`SeanceTable.tsx`)
    - _Requirements: 4.4, 4.5, 4.7, 4.8, 4.10_
  - [x] 3.4 Extend `transitionNodes.test.ts` with the band swell

- [x] 4. Transitions in the parity render
  - [x] 4.1 Add `renderLiveSong` and the Song parity cases to `bounce-parity.test.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 5. Checks
  - [x] 5.1 Run `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`
    - _Requirements: 5.1, 5.3, 5.4_
  - [x] 5.2 Run the first-visit browser check at 1280, 768 and 360 px and save screenshots to `checks/`
    - _Requirements: 5.2_
  - [x] 5.3 Write `notes.md` with every deviation
    - _Requirements: 5.5_

## Notes

- Existing tests changed by this spec are listed in `notes.md` once the work is done.
- Root cause of the Bar 1 gap: effects were scheduled only from the Bar boundary callback, which never fires for the transport's own start.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.2", "3.2", "3.3"] },
    { "id": 2, "tasks": ["3.4", "4.1"] },
    { "id": 3, "tasks": ["5.1"] },
    { "id": 4, "tasks": ["5.2"] },
    { "id": 5, "tasks": ["5.3"] }
  ]
}
```
