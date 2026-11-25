# Implementation Plan: first-visit

## Overview

About one day of work in TypeScript, matching the design. Order: pure helpers and their property tests (P65 to P67), then the starter chord change, then Hear_It_Built, the Seance_Guide, Program label fit, the pointer-driven pad drop, and last the browser check script and a final checkpoint.

Rules for every task:
- Commands run in PowerShell 7 (no bash syntax). Run tests with `npx vitest run <path>`, never in watch mode.
- No commits, no deploy, no `--remote`. Browser checks run against localhost only.
- No change under `src/rights/` or `tests/rights/`. No new runtime dependency, no colour literal outside `src/app/styles/tokens.css`.
- Update an existing test only where this spec changes its subject, and list each one in the Notes section below.

## Tasks

- [ ] 1. Pure helpers and their property tests
  - [ ] 1.1 Create `src/app/audio/starterChords.ts`
    - Export `StarterForm`, `starterFormOf(recordStyle)` and `starterChords(song, form)` as in the design, reading every progression from `FORMS` in `forms.ts`
    - Pure: no clock, no random call, no DOM
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 7.4_

  - [ ] 1.2 Create `src/app/lib/shortName.ts`
    - Export `shortName(label)`: non-empty, at most 12 characters, unchanged when 12 or fewer, same first word, no ellipsis inside the result
    - Note: R4.3 says the Short_Name carries no ellipsis, but the design's draft appends one. Make the function match the requirement (cut at a word boundary or use a bank-letter suffix such as "Voice p. A") and flag the mismatch in the task notes
    - _Requirements: 4.3, 4.4, 4.5, 7.4_

  - [ ] 1.3 Create `src/app/lib/guideFlag.ts`
    - Export `StorageLike`, `GUIDE_FLAG_KEY` (`gramophantom.guide.seen`), `guideFlagSet(storage)` and `setGuideFlag(storage)`, both wrapped in try and catch and taking storage as an argument
    - _Requirements: 3.10, 3.17, 7.4_

  - [ ] 1.4 Create `src/app/lib/hearIntent.ts`
    - Export `HearIntent` (kinds `play` and `no-stems`), `setHearIntent(id, kind)` and `takeHearIntent(id)`, which always clears the pending intent and returns it only for a matching id
    - Module-level variable only; never in the URL hash or in storage
    - _Requirements: 1.3, 1.10, 1.11, 1.12, 7.4_

  - [ ] 1.5 Add shared generators to `tests/app/generators.ts`
    - A Song-shape generator honouring `STARTER_SECTIONS`, a `StarterForm` generator, a Record_Style generator (the five real crate keys plus arbitrary strings and undefined), a storage-behaviour `fc.oneof` (working, throwing read, throwing write, throwing both, null) and a Track_Label generator (1 to 40 characters, including bank labels)
    - Append only; do not change existing generators
    - _Requirements: 2.15, 3.18, 4.13_

  - [ ] 1.6 Write property test P65 in `tests/app/audio/P65-starter-chords.property.test.ts`
    - **Property 1: Starter chord plan (P65)**
    - At least 100 runs; title and leading comment tagged `Feature: first-visit, Property 1`
    - Checks: valid Chord values, list length equals Bar count, determinism, blues first 12 Verse and Chorus Bars equal `twelve-bar-blues`, Scenes/Song bars/Patches/banks independent of Record_Style
    - **Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.15**

  - [ ] 1.7 Write property test P66 in `tests/app/lib/P66-guide-flag.property.test.ts`
    - **Property 2: Guide_Flag storage never throws (P66)**
    - **Validates: Requirements 3.10, 3.18**

  - [ ] 1.8 Write property test P67 in `tests/app/lib/P67-short-name.property.test.ts`
    - **Property 3: Short_Name shape and distinctness (P67)**
    - Include the bank-letter distinctness clause using the label-plus-bank-letter string the Program builds
    - **Validates: Requirements 4.4, 4.5, 4.13**

  - [ ] 1.9 Extend `tests/app/audio/purity.test.ts`
    - Add `src/app/audio/starterChords.ts`, `src/app/lib/shortName.ts`, `src/app/lib/guideFlag.ts`, `src/app/lib/hearIntent.ts` and `src/app/screens/SeanceTable/padPointerDrag.ts` to the explicit file list
    - Task 6.1 creates `padPointerDrag.ts`; run this test after 6.1 exists
    - _Requirements: 7.4, 7.7_

- [ ] 2. Starter chord change
  - [ ] 2.1 Wire the Chord_Plan into `src/app/audio/starter.ts`
    - Add optional `recordStyle?: string` to `StarterInput`; after building `song`, set each Section's `chords` from `starterChords(song, starterFormOf(input.recordStyle))`
    - Leave Scenes, Section Bar counts, Patches, banks and seeded choices exactly as they are
    - _Requirements: 2.2, 2.11, 2.14_

  - [ ] 2.2 Update and extend `tests/app/audio/starter.test.ts`
    - Change only the assertion (if any) that Starter Sections have no Chords, and list it in the Notes; P45 and every other assertion stay untouched
    - Add cases: the 12-bar blues example via `chordLabel` in a known Record_Key (R2.13), hot-jazz, old-time and missing crate fall back to verse-chorus, Upright bass `followChords === true`, and the Sampler bass current value recorded as a passing assertion
    - **ASK REVIEWER (open question 1):** R2.12 says the Sampler bass must also follow Chords, but the design found that only the Upright preset sets `followChords` and recommends leaving the Sampler branch as is. Do not change `bassPart` until the reviewer decides. If they say yes, the change is one line (drop the `patchId === PRESET_BASS_UPRIGHT` guard) and the Sampler assertion flips to `true`
    - _Requirements: 2.1, 2.12, 2.13, 2.16, 7.7_

  - [ ] 2.3 Pass the record's crate to `buildStarter` in `src/app/screens/SeanceTable/SeanceTable.tsx`
    - Read the crate from the loaded `RecordDetail` (`sleeve.crate`), widen the `record` prop type by that one field, and pass `recordStyle` only when the crate is known
    - _Requirements: 2.14_

- [ ] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Hear it built
  - [ ] 4.1 Create `src/app/engine/audioUnlock.ts`
    - Export `unlockAudio()` that calls `ensure()` from `room.ts` synchronously inside try and catch, never throws
    - Screens import only this wrapper, never `room.ts`
    - _Requirements: 1.4, 7.5_

  - [ ] 4.2 Add the button to `src/app/screens/ShopFloor/ShopFloor.tsx`
    - Render `<button type="button" className="btn btn-brass">Hear it built</button>` before "Summon tonight's spirits", under the existing `featured !== null` guard
    - Handler `onHearItBuilt(featured, deps)`: call `unlockAudio()` first, then if `featured.kinds.length === 0` set a `no-stems` intent and navigate to `recordHash`, otherwise set a `play` intent and navigate to `seanceHash`
    - No cross-origin request; "Browse the crates" stays the ghost button; touch target at least 44 x 44 px
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.10, 1.14, 1.15_

  - [ ] 4.3 Show the no-spirits message in `src/app/screens/Turntable/Turntable.tsx`
    - Call `takeHearIntent(id)` once on mount; for a `no-stems` intent render `<p role="status">This record has no spirits yet, but you can still hear the record.</p>` above the player, using existing notice styling and tokens
    - **ASK REVIEWER (open question 2):** the Turntable has no slot above the deck for a status message today. Add the small `<p>` as designed, and note it in the task notes so the reviewer can confirm or relocate it
    - _Requirements: 1.10, 1.11_

  - [ ] 4.4 Consume the intent in `SeanceTable.tsx`
    - On mount call `takeHearIntent(recordId)` once (keep it in a ref). For a `play` intent: set Mode to Arrange; if the Project has content keep it and announce "Playing your song"; otherwise build the Starter with no confirmation, keep the earlier Project in the Scene Undo, and announce the starter
    - Once stems have decoded and the Song has Sections, call the existing `startSong()` once. If the Song is empty show "Nothing to play yet. Press Summon a starter." If `audioError` is set, leave the Song stopped and show "Press Play song to hear it."
    - With no intent, Mode stays Play and no audio starts
    - **ASK REVIEWER (open question 3):** R1.5 asks to announce "Undo", but existing `applyStarter` speaks no Undo phrase. Proposed wording is to append "Press Undo to restore your song." only when a Hear_Intent replaced a non-empty Project. Implement only the existing `applyStarter` announcement until the reviewer confirms the phrase, and note it as pending
    - _Requirements: 1.3, 1.5, 1.6, 1.7, 1.8, 1.9, 1.11, 1.12_

  - [ ] 4.5 Write tests for Hear_It_Built
    - `tests/app/lib/hearIntent.test.ts`: set then take returns the intent once; second take returns null; a mismatched id returns null and still clears
    - Extend `tests/app/screens/shopfloor.test.ts` (existing file; list it in the Notes): button renders only when a featured record exists, `unlockAudio` runs before `navigate`, the no-stems branch goes to `recordHash`
    - Add a Seance_Table test covering the empty-Song and failed-audio fallbacks if they can run under the existing test setup
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.8, 1.9, 1.10, 1.11, 7.7_

- [ ] 5. Seance_Guide
  - [ ] 5.1 Create `src/app/screens/SeanceTable/SeanceGuide.tsx` and its styles
    - `role="region"`, accessible name "Séance guide", an ordered list of four steps ("Summon a starter", "Play song", "Light a cell in the Program", "Bounce song") each a button with one short sentence, a "Got it" button, text only (no markup injection)
    - Disabled or absent steps stay as text with an `aria-describedby` reason (R3.5)
    - Styles from existing tokens only: `--surface-1`, `--surface-2`, `--line-brass`, `--parchment`, `--font-display`, `--font-label`, `--amber`, `--amber-ink`, `--dur-fade`, `--dur-sheet`; reduced-motion override; every control at least 44 x 44 px; at most half the viewport height at 360 x 780 before it scrolls inside itself
    - _Requirements: 3.2, 3.3, 3.5, 3.12, 3.13, 3.14, 3.15, 3.16_

  - [ ] 5.2 Wire the guide into `SeanceTable.tsx`
    - Shown when `guideFlagSet(storage)` is false; render as a normal-flow block above the arrange and lanes area; do not move focus on appear
    - Step buttons switch Mode if needed, wait one frame, then focus and scroll the real control. Add `data-bounce-song` to the real "Bounce song" button and use `[data-bounce-song]:not([disabled])` as that step's selector; add a `data-` hook for "Summon a starter" if none exists
    - "Got it" and Escape inside the guide: hide, `setGuideFlag`, announce "Guide closed", focus the Guide_Button. Add a header Guide_Button with `aria-expanded`; pressing it while shown hides without setting the flag; pressing it while hidden shows the guide and focuses its heading
    - Keep a component-state flag so a failed storage write still keeps the guide closed for the page session
    - _Requirements: 3.1, 3.4, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.17_

  - [ ] 5.3 Write tests in `tests/app/screens/seance-guide.test.tsx`
    - Use `renderToStaticMarkup` like `seance.test.tsx`: region role and name, four list items, disabled-step `aria-describedby`, "Got it" and Guide_Button `aria-expanded`
    - Run the guide markup through `tests/app/a11y/scan.ts`
    - _Requirements: 3.2, 3.3, 3.5, 3.8, 3.13, 3.16_

- [ ] 6. Program label and header fit
  - [ ] 6.1 Fit labels and headers in `src/app/screens/SeanceTable/Program.tsx` and its CSS
    - Track label: full text on up to two lines; when it does not fit, show `shortName(label + bank-letter suffix)`, set `title` to the full name and keep the full name in the row's accessible name. Use the existing `ResizeObserver` pattern to set a `data-overflow` attribute
    - Section header: three lines (name, "N bars", "Scene X") by default; one line "4 bars · Scene B" only when the section is 4 Bars or longer and it fits; accessible name stays the full text
    - Keep the 48 px per Bar column floor and the sticky label column at no more than 40 percent of the card at 360 x 780; all sizes from tokens, no colour literal
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11_

  - [ ] 6.2 Extend `tests/app/screens/program.test.tsx` (existing file; list it in the Notes)
    - Overflow attribute toggling with a minimal `ResizeObserver` fake, full accessible names, three-line versus one-line header branch at 4 Bars
    - _Requirements: 4.2, 4.6, 4.7, 4.10_

- [ ] 7. Pointer-driven drop from a Lane onto a Pad
  - [ ] 7.1 Create `src/app/screens/SeanceTable/padPointerDrag.ts`
    - Pure `DragState` and `onPointerMoveDuringDrag` as in the design; no DOM
    - _Requirements: 5.1, 5.2, 7.4_

  - [ ] 7.2 Wire the pointer drop across `LaneSurface.tsx`, `PadBankPanel.tsx` and `SeanceTable.tsx`
    - `LaneSurface` gains an `onPointerUp` callback that reports client coordinates; `Table` resolves them with `document.elementFromPoint` to a `.pb-pad[data-pad-index]` and calls the existing `fillPad(index, selection)`; a release outside every pad calls nothing
    - Feed the existing `data-dragging` outline state from the pointer drag as well as the HTML5 drag; keep the HTML5 drop path and the "Fill from selection" button working
    - Reproduce first with the Check_Script (task 8.1); record the confirmed root cause in the Notes. The design's explanation is that Playwright's mouse cannot drive HTML5 drag and drop
    - **ASK REVIEWER (open question 4):** confirm that touching `LaneSurface.tsx`, which every selection gesture shares, is in scope. Keep the change to one optional callback prop and run the Lane selection and Chop tests afterwards
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [ ] 7.3 Extend `tests/app/screens/padbankpanel.test.tsx` (existing file; list it in the Notes)
    - Pointer release over a pad calls `fillPad`; release outside every pad calls nothing; the dragging class is set during a pointer drag
    - _Requirements: 5.1, 5.2, 5.4, 5.5_

- [ ] 8. Browser checks and screenshots
  - [ ] 8.1 Create `scripts/first-visit-checks.ts`
    - Export `runFirstVisitChecks()` and `runFirstVisitShots()`, modelled on `scripts/the-program-checks.ts`: localhost only, origin guard, reachability probe, same `Check` record shape, every output under `.kiro/specs/first-visit/checks/`
    - Shop floor screenshot at 1280 x 800 with Hear_It_Built (R6.2); at 1280 x 800, 768 x 1024 and 360 x 780 click Hear_It_Built in a fresh context, assert Arrange mode, no confirmation, song playing, at most 20 s from click to first Bar, no sideways scroll, and screenshot the Arrange view (R6.3, R6.4)
    - Guide screenshots at 1280 x 800 and 360 x 780 with an empty profile; behaviours: region not dialog, "Got it" persists after reload, Guide_Button restores it, each step moves focus; blocked-storage context via `addInitScript` (R6.5, R6.6, R6.8)
    - Blues Chord_Row screenshot for the Check_Record at 1280 x 800 (R6.7); no-stems message check if the dev data has such a record, otherwise cover it by the component test in 4.5 (R6.9)
    - Label and header clipping check at all three sizes, reporting each failing element (R4.12)
    - Lane to Pad drag with `page.mouse` only: select with at least 5 moves, drag onto an empty Pad, check the Pad_Slice start and end within 10 ms, the `--glow-voice` outline while held, the "Pad <n> filled from <Lane> <start> to <end> seconds" announcement, and that a release outside every Pad changes nothing (R5.1 to R5.4, R5.6)
    - Write `results.json` and `summary.md` listing every screenshot and failed check (R6.10, R6.11)
    - _Requirements: 1.13, 4.12, 5.1, 5.2, 5.3, 5.4, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11_

  - [ ] 8.2 Add the `--only first-visit` option to `scripts/check-browser.ts` and `scripts/look-v2-shots.ts`
    - Dispatch to `runFirstVisitChecks()` and `runFirstVisitShots()` the way `--only the-program` already does; add no npm script and no dependency
    - Start the Dev_Server manually in a separate PowerShell window (`npm run dev`), then run `npx tsx scripts/check-browser.ts --only first-visit`; do not start it from a task
    - _Requirements: 6.1, 6.12_

- [ ] 9. Final checkpoint - Ensure all tests pass
  - Run each in PowerShell from the repo root and fix any failure: `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`
  - Run `git status --short -- src/rights tests/rights` and confirm it prints nothing; record that in the Notes
  - Confirm no new runtime dependency in `package.json`, no Wrangler file, no commit made
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.7, 7.8_

## Notes

- Tasks marked with `*` are optional; none are used here because P65 to P67 must run.
- Existing tests changed by this spec (fill in as work proceeds): `tests/app/audio/starter.test.ts` (Chord assertion), `tests/app/audio/purity.test.ts` (file list), `tests/app/screens/shopfloor.test.ts`, `tests/app/screens/program.test.tsx`, `tests/app/screens/padbankpanel.test.tsx`, `tests/app/generators.ts` (appended).
- Open questions for the reviewer, not decided here: (1) Sampler bass Follow_Chords (task 2.2); (2) the no-spirits message slot on the Turntable (task 4.3); (3) the exact "Undo" announcement wording (task 4.4); (4) scope of the `LaneSurface.tsx` change (task 7.2).
- Design discrepancy to record: R4.3 forbids an ellipsis in a Short_Name, while the design's sample code appends one (task 1.2).
- Root cause of the missing pointer drag to be recorded here after task 7.2.
- Result of `git status` on `src/rights` and `tests/rights` to be recorded here after task 9.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "4.1", "7.1"] },
    { "id": 1, "tasks": ["1.5", "1.9", "2.1", "4.2", "4.3", "5.1", "6.1"] },
    { "id": 2, "tasks": ["1.6", "1.7", "1.8", "2.2", "2.3", "6.2"] },
    { "id": 3, "tasks": ["4.4", "4.5"] },
    { "id": 4, "tasks": ["5.2"] },
    { "id": 5, "tasks": ["7.2"] },
    { "id": 6, "tasks": ["5.3", "7.3"] },
    { "id": 7, "tasks": ["8.1"] },
    { "id": 8, "tasks": ["8.2"] }
  ]
}
```
