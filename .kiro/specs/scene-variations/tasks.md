# Implementation Plan: Scene Variations

## Overview

Six steps: the pure Variation_Module and its property tests, the glue hook, the two UI surfaces (Variation_Panel and "Vary the repeats"), example tests, the browser scenario, and the verification runs plus `notes.md`. Pure code goes under `src/app/audio/`, screen code under `src/app/screens/SeanceTable/`. TypeScript strict mode, no `any`. Property tests are `tests/app/P<N>-<slug>.property.test.ts`, numbers P112 to P119 (P112 to P118 are in task 1.3, P119 is in task 2.2), each at least 100 cases, with shared generators in `tests/app/variation-generators.ts`.

## Standing rules for every task

- Run commands in PowerShell 7 only, one command per line, in the foreground. No `Start-Process`, no `Start-Sleep`, no log file written into the repository.
- The Dev_Server on `http://localhost:5173` is started by the owner. No task starts it. If a browser script cannot reach it within 5 seconds, stop the browser checks, leave the task open, record it in `notes.md`, and ask the owner. Exception: task 0.1 does not stop. If the Dev_Server is unreachable there, record it in `notes.md` and continue with task 1.1.
- Run tests once with `npx vitest --run <path>`, never in watch mode. Typecheck with `npm run typecheck`.
- No edits under `src/rights/`, `tests/rights/` or `src/worker/`. No `cf deploy`, nothing `--remote`, no `cloudflare.config.ts` change, no change to the `dependencies` or `devDependencies` of `package.json`.
- The Frozen_Reference, `frozen-manifest.json`, `bounce-goldens.json` and every file under `tests/app/engine/frozen/` are never edited by this spec.
- Colours, sizes, spaces and durations come from `src/app/styles/tokens.css` only. This spec is not expected to need a new token (see design), but if one is needed it is added to that file first, with its contrast pair in the existing contrast test.
- Never weaken an existing assertion. Edit an existing test only where this spec changes its subject, and record the edit in `notes.md` first.
- No slurs, artist photos, label logos or performer names anywhere, including test data and default names. The Variation_Panel's copy never names a musician as a ghost.
- No sub-agent of the kirocrew family is used for any task.
- Make no git commit and stage nothing in any task. The owner commits after review.
- No test-related sub-task is optional in this plan: every test is written and run, so no sub-task carries the `*` postfix.
- If a task would break one of these rules, leave it open and record the task and the rule in `notes.md`.

## Task Dependency Graph

```mermaid
flowchart TD
    T0_1[0.1 before first-load numbers] --> T1_1[1.1 variation.ts]
    T1_1 --> T1_2[1.2 generators]
    T1_2 --> T1_3[1.3 property tests]
    T1_1 --> T1_4[1.4 unit tests]
    T1_1 --> T2_1[2.1 useVariations]
    T2_1 --> T2_2[2.2 P119 repeat pass property]
    T1_2 --> T2_2
    T2_1 --> T2_3[2.3 useVariations tests]
    T2_1 --> T3_1[3.1 VariationPanel]
    T2_1 --> T3_2[3.2 Vary the repeats]
    T3_1 --> T3_3[3.3 token/a11y check]
    T3_1 --> T3_4[3.4 chunk boundary check]
    T3_2 --> T3_4
    T1_3 --> T4_1[4.1 example tests]
    T2_2 --> T4_1
    T2_3 --> T4_1
    T3_1 --> T4_1
    T4_1 --> T4_2[4.2 rights/frozen untouched]
    T3_3 --> T5_1[5.1 browser scenario]
    T3_4 --> T5_1
    T4_2 --> T6_1[6.1 foreground checks]
    T5_1 --> T6_2[6.2 browser checks]
    T6_1 --> T6_2
    T6_2 --> T6_3[6.3 notes.md]
    T0_1 --> T6_3
```

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["1.1"] },
    { "id": 2, "tasks": ["1.2", "1.4", "2.1"] },
    { "id": 3, "tasks": ["1.3", "2.2", "2.3", "3.1", "3.2"] },
    { "id": 4, "tasks": ["3.3", "3.4"] },
    { "id": 5, "tasks": ["4.1"] },
    { "id": 6, "tasks": ["4.2"] },
    { "id": 7, "tasks": ["5.1"] },
    { "id": 8, "tasks": ["6.1"] },
    { "id": 9, "tasks": ["6.2"] },
    { "id": 10, "tasks": ["6.3"] }
  ]
}
```

## Tasks

- [x] 0. Baseline
  - [x] 0.1 Capture the before first-load numbers
    - Run `npm run build` first if the built assets are missing. Then run `npx tsx scripts/first-load-check.ts --label before --out .kiro/specs/scene-variations/checks/first-load-check`.
    - If the Dev_Server on `http://localhost:5173` is unreachable, record that in `notes.md` and continue without stopping.
    - _Requirements: 10.11_

- [x] 1. The pure Variation_Module
  - [x] 1.1 Implement `src/app/audio/variation.ts`
    - Types `Aspect`, `Strength`, `VariationInput`, `VariationOutcome`; constants `ASPECTS`, `ASPECT_BUDGET`; `nextVariationName`, `changeableAspects`, `firstSeed`, `anotherSeed`, `repeatSeed`, `writeVariation`, and the internal `buildVariation`. Imports only from other files under `src/app/audio/` (`sceneModel.ts`, `rollNotes.ts`, `scale.ts`, `grid.ts`, `padStepRow.ts`, `padBank.ts`, `starter.ts`, `starterTake.ts`, `patchLibrary.ts`, `patchSchema.ts`, `recordKey.ts`, `prng.ts`). No I/O, no DOM, no clock, no `Math.random`, no Web Audio. Add the file to the explicit list in `tests/app/audio/purity.test.ts`.
    - Implement the five per-Aspect algorithms exactly as the design describes: Melody (options a and b, seeded contour), Bass (root-and-fifth, walking, pedal), Drums (density-filtered pick from the flattened `INTRO_PATTERNS`/`VERSE_PATTERNS`/`CHORUS_PATTERNS`), Pads (same-bank different-filled-Pad), Sound (same-engine different-Patch from `libraryOf`, up to two parts).
    - Implement the eight-seed retry in `writeVariation` and the Aspect_Budget selection (Fisher–Yates draw over the changeable, ticked Aspects, dropping the tail beyond the Strength's budget) in `buildVariation`.
    - _Requirements: 1.4, 1.5, 1.11, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.10, 2.11, 2.12, 2.13, 2.14, 3.1, 3.2, 3.4, 3.5, 3.6, 3.7, 3.8, 3.12, 3.13, 3.14_
  - [x] 1.2 Create the shared generators for Scene_Variations
    - `tests/app/variation-generators.ts`, built on `tests/app/generators.ts`'s existing Scene, Project, Song, SynthPart and PadBank generators: `fcScene()` (across a 100-case run, includes empty-`parts` Scenes, parts with a median pitch in neither range, `padSteps` cells into banks with exactly one filled Pad, Synth_Parts of every `EngineKind`, and Guest_Entry-backed Pads), `fcVariationInput()`, `fcRecordKey()` (including `null`), `fcSong()` (sometimes containing Repeated_Sections), `fcSlotLayout()` (a Scene_Slot layout mixing empty and occupied slots) and `fcSongWithRepeats()` (a Song whose Sections include Repeated_Sections, paired with a slot layout). Every generated value passes `validateScene`/`validateProject` before use.
    - _Requirements: 9.4_
  - [x] 1.3 Write property tests P112 to P118 (Requirement 3)
    - **Property 112: Deterministic** — `tests/app/P112-deterministic.property.test.ts`. Tag: `// Feature: scene-variations, Property 112: For all Source_Scenes and Variation_Inputs, building a Variation twice with equal arguments produces Scenes that serialize to the same text.` **Validates: Requirements 3.1**
    - **Property 113: Source untouched** — `tests/app/P113-source-untouched.property.test.ts`. **Validates: Requirements 3.4**
    - **Property 114: In key and in range** — `tests/app/P114-in-key-and-in-range.property.test.ts`. **Validates: Requirements 3.5, 3.6, 3.7**
    - **Property 115: Only known Lanes, Pad_Banks and Guest_Entries** — `tests/app/P115-only-known-lanes-pad-banks-and-guest-entries.property.test.ts`. **Validates: Requirements 3.8**
    - **Property 116: Valid Project** — `tests/app/P116-valid-project.property.test.ts`. **Validates: Requirements 3.9**
    - **Property 117: Aspect_Budget** — `tests/app/P117-aspect-budget.property.test.ts`. **Validates: Requirements 3.10, 2.12, 2.13**
    - **Property 118: Subtle keeps the Rhythm** — `tests/app/P118-subtle-keeps-the-rhythm.property.test.ts`. **Validates: Requirements 3.11, 2.14**
    - Each file uses fast-check, at least 100 runs, reports the fast-check seed and shrunk counterexample on failure, and is tagged with its Feature/Property comment. Run each once with `npx vitest --run <path>`.
    - _Requirements: 9.1, 9.2, 9.3_
  - [x] 1.4 Write unit tests for `variation.ts`
    - `tests/app/audio/variation.test.ts`: the naming rule (a single-letter base gives "A2"; a worded base gives "Verse 2"; a too-long result is cut from the base, keeping the number), the Requirement 1.11 refusal (an input that cannot produce a different Scene after eight seeds), `changeableAspects` for a Scene with no Melody_Part, no Bass_Part, an empty drum roll, an empty pad row and a part whose engine has no alternative Patch, and the Subtle-Aspect-Budget-of-1 behaviour.
    - _Requirements: 1.4, 1.5, 1.11, 2.5, 2.9, 2.12, 2.14_

- [x] 2. The glue hook
  - [x] 2.1 Implement `src/app/screens/SeanceTable/useVariations.ts`
    - Page-state `aspects` (default all five), `strength` (default "clear"), the last-written-Variation record, and the Variation_Undo slot (`{ kind: "scene"; sceneIndex; before } | { kind: "repeat"; scenes; song } | null`), separate from `useScenes`'s own Undo.
    - `onWrite`, `onAnother`, `onRepeatPass`, and the three disabled-reason computations (`writeDisabledReason`, `anotherDisabledReason`, `repeatDisabledReason`), each matching the exact visible text Requirements 1.6, 1.7, 2.15, 4.7, 5.6 and 5.7 give.
    - `onWrite`/`onAnother` embed any newly used non-factory Patch through the same path `embedUsed`/`useProject`'s autosave already uses (no new embedding function). `onRepeatPass` batches its Scene_Slot and Song writes into one update and one Undo entry.
    - Every write/re-roll/undo calls `say()` once with the exact announced sentence the requirement names, and moves focus to the selected Scene's tab (coordinate with task 3.1's panel for the actual focus call, since the DOM ref lives there).
    - _Requirements: 1.2, 1.3, 1.6, 1.7, 1.9, 1.10, 2.8, 2.9, 2.15, 2.16, 3.2, 3.3, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11, 7.5, 7.6_
  - [x] 2.2 Write property test P119 (Requirement 5)
    - **Property 119: A Repeat_Pass writes only free slots** — `tests/app/P119-repeat-pass-writes-only-free-slots.property.test.ts`. Uses fast-check with at least 100 runs, through `useVariations` and the `renderHook` helper in `tests/app/renderHook.ts`, with `fcSlotLayout()` and `fcSongWithRepeats()`. Assert that a Repeat_Pass writes only into slots that were empty, changes no occupied slot, keeps the Section count and every Section's Bars, and leaves a Project that passes `validateProject`. Run once with `npx vitest --run <path>`. **Validates: Requirements 5.10**
    - _Requirements: 5.10, 9.1, 9.2, 9.3_
  - [x] 2.3 Write unit tests for `useVariations`
    - `tests/app/screens/useVariations.test.ts` (or the existing hook-test location this codebase uses for `useScenes`/`useProject`), using the existing `tests/app/renderHook.ts` helper: "Write a variation" writes into `firstEmptySlot` and selects it; "Another" overwrites the same slot and replaces the one Undo entry; Undo after "Another" restores the prior Variation; Undo again after a fresh write empties the slot; "Vary the repeats" on a Song with Repeated_Sections varies each later repeat and leaves the first occurrence untouched; "Vary the repeats" with insufficient free slots varies only the earliest-fitting Repeated_Sections and announces the "Varied n of m" sentence; every disabled-reason string matches the requirement text exactly.
    - _Requirements: 1.2, 1.3, 1.6, 1.7, 1.9, 4.1 to 4.8, 5.3, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11_

- [x] 3. The Variation_Panel and "Vary the repeats"
  - [x] 3.1 Implement `src/app/screens/SeanceTable/VariationPanel.tsx` and `variationpanel.css`
    - Five checkboxes in a labelled group, the Strength radiogroup (one Tab stop, Arrow-key roving selection, matching `ModeBar.tsx`'s existing tablist pattern adapted to `role="radio"`), the "Write a variation of <Scene>, <section>" button, its reserved-height reason line wired as `aria-describedby`, and the "Another" button with its own reason line. Every control at least 44 by 44 px, visible focus ring in `--amber` with at least 3:1 contrast, no colour literal anywhere in the CSS (reuse `--surface-1`, `--line-control`, `--parchment`, `--amber`, `--amber-wash`, `--oxblood-text` as the design specifies).
    - On a successful write, re-roll or undo, move focus to the selected Scene's tab and call `say()` exactly once (coordinating with `useVariations`, which computes the sentence).
    - Wire into `SeanceTable.tsx` as a sibling immediately after the existing `<SceneStrip>` block, under the same `hasStems && mode === "play"` guard.
    - _Requirements: 1.1, 1.3, 1.8, 2.1, 2.16, 4.1, 4.3, 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.13_
  - [x] 3.2 Add "Vary the repeats" to the Program_View header
    - Pass the button into `Program.tsx`'s existing `headerSlot` fragment from `SeanceTable.tsx`, driven by `useVariations().repeatDisabledReason`/`onRepeatPass`. No new prop added to `ProgramProps`.
    - _Requirements: 5.2, 5.6, 5.7_
  - [x] 3.3 Confirm the look-v2 token and a11y rules hold
    - Run `tests/app/colour.test.ts` (or the project's static colour-literal scan) against the two new files; run `tests/app/a11y/scan.ts` against the Variation_Panel; fix any violation before continuing. Check the Program mockup (`.kiro/specs/shop-redesign/look-v2/Program.dc.html`) for how a disabled-with-reason control is already drawn, and match it.
    - _Requirements: 7.1, 7.2, 7.12_
  - [x] 3.4 Confirm the Seance_Chunk boundary
    - Run `npm run build` then `npm run check:bundle`; confirm the entry chunk's gzip size is unchanged from its pre-feature value and that none of `variation.ts`, `useVariations.ts` or `VariationPanel.tsx` appears reachable from the entry chunk (the existing `ROUTE_MARKERS`/leak scan in `scripts/check-bundle.ts` needs no new marker, per the design; this task only confirms that stays true).
    - _Requirements: 8.1, 8.2_

- [x] 4. Example tests for the whole feature
  - [x] 4.1 Write the Requirement 9.5 example tests
    - The naming rule (Requirement 1.4, 1.5) — may already be covered by task 1.4; cross-reference rather than duplicate.
    - Each disabled reason (Requirement 1.6, 1.7, 2.15, 4.7, 5.6, 5.7) with its exact visible text, each as its own `it(...)`.
    - "Another" end to end (Requirement 4): write, another, assert slot changed and Source_Scene unchanged.
    - The Requirement 1.11 refusal end to end through `useVariations`.
    - The Default_Mix Bounce of a Project with no Variation: bounce a fixture Project before and after this feature's code exists in the build (i.e. assert today's Bounce path, unexercised by any Variation code, is byte-identical to a reference captured before this feature — reuse the existing bounce test fixtures rather than capturing a new Frozen_Reference, since this spec does not touch `bounce.ts`).
    - _Requirements: 9.5_
  - [x] 4.2 Confirm `tests/rights/` and the Frozen_Reference are untouched
    - Run `git status --porcelain -- tests/rights src/rights`; it must print nothing. Run `npx vitest --run tests/app/engine/frozen-reference.test.ts` (or this repository's equivalent Frozen_Reference test) and confirm it still passes unedited.
    - _Requirements: 9.6_

- [x] 5. Browser scenario
  - [x] 5.1 Implement `scripts/scene-variations-checks.ts`
    - Follow the shape of `scripts/check-desk-scenario.ts`/`scripts/song-shelf-checks.ts`: open only `http://localhost:5173`, abort requests to any other origin, wait up to 5 seconds for the Dev_Server and stop with an owner prompt if it does not answer, write all output to `scene-variations/` under the Checks_Folder via `GRAMOPHANTOM_CHECKS_DIR`/`--out`, keep scratch files in `%TEMP%`.
    - Implement the nine steps the design's Browser Scenario Design section lists: write a Variation and check its slot/name; bounce the source and the Variation as Scene Bounces and check the Variation's file is not silent and not byte-equal to the source's; press "Another" and check the slot changed while the source did not; Undo once and check the prior Variation returns; Undo again and check the slot is empty; "Vary the repeats" on a Starter song and check each later repeat points at its own Variation while the first occurrence keeps the original; bounce the Song and check it is not silent; element-capture screenshots of the Variation_Panel at 1280×800, 768×1024 and 360×780; at each size, measure the first Scene tab's position before and after a write and fail on any non-zero shift.
    - Run it once with `npx tsx scripts/scene-variations-checks.ts` against the owner-started Dev_Server.
    - _Requirements: 10.5, 10.6, 10.7, 10.8, 10.9_

- [x] 6. Verification runs and notes
  - [x] 6.1 Run the foreground checks in order
    - `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, each alone, each must exit 0. On any non-zero exit, stop, record the failing command and output in `notes.md`, fix the cause, and re-run that check and every check after it.
    - _Requirements: 10.1, 10.2_
  - [x] 6.2 Run the browser checks in order
    - With the owner-started Dev_Server: `npx tsx scripts/check-browser.ts` into `check-browser/`, `npx tsx scripts/look-v2-shots.ts` into `look-v2-shots/`, the first-visit check into `first-visit/`, `npx tsx scripts/check-guest-scenario.ts` into `guest-scenario/`, `npx tsx scripts/song-shelf-checks.ts` into `song-shelf/`, `npx tsx scripts/check-desk-scenario.ts` into `desk-scenario/`, `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/scene-variations/checks/first-load-check`, then this spec's own `scripts/scene-variations-checks.ts` into `scene-variations/`. Each gets its own subfolder of the Checks_Folder and must exit 0; on failure, record it in `notes.md`, fix the cause, and re-run that script until it passes.
    - _Requirements: 10.3, 10.4, 10.5_
  - [x] 6.3 Write `notes.md`
    - Record the pass/fail result and exit code of every check from 6.1 and 6.2, every deviation from this spec (or the word "none"), the first-load transfer size and load time before (from task 0.1) and after (from task 6.2), and which tasks in this file are ticked.
    - Compare the before numbers from 0.1 with the after numbers from 6.2. If 0.1 could not run, write "unavailable" for the before numbers, with the reason.
    - _Requirements: 10.11_

## Notes

- No task in this plan touches `src/rights/`, `tests/rights/`, the Frozen_Reference, the Bounce path, the Mix, Guest_Entry or Pad_Bank creation, or Lane creation.
- No task adds a dependency or a devDependency, and no task makes a git commit.
- Tasks 1.1 through 1.4 can complete before any screen file is touched, so the pure module and its properties are proven correct before the UI is built on top of them.
