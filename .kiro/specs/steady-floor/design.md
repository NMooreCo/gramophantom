# Design Document: steady-floor

## Overview

Three things move the shop floor after first paint, and one more moves at phone width. The arriving band and its nav link are inserted when the arrivals load. The hero's two brass controls and the Tonight card are inserted when the featured record's detail loads. The hero disc is centred against the copy, so it moves too. The kicker reflows when Big Shoulders Display replaces Arial Narrow. The design reserves every one of those boxes from the first render and makes the fallback face take the same space as the webfont.

## Architecture

```mermaid
flowchart TD
  SF[ShopFloor container] -->|crates, byCrate, spirits| UF[useFeatured]
  UF -->|choice, detail state| FP["featuredPhase (lib/featured.ts, pure)"]
  FP --> V[ShopFloorView]
  SF -->|arrivals Load| AP["arrivalsPhase (lib/featured.ts, pure)"]
  AP --> V
  V --> H[Hero: real controls, or Placeholders]
  V --> B[Arriving_Band: always while no search]
  V --> N[Nav: Arriving link always while no search]
```

## Components and Interfaces

### Pure phases (`src/app/lib/featured.ts`)

```ts
export type FeaturedPhase = "waiting" | "ready" | "none";
export type DetailState = "idle" | "loading" | "ready" | "error";
/** waiting while anything that can still choose or describe the featured record is loading; none once all has settled with nothing to show. */
export function featuredPhase(choice: FeaturedChoice, cratesSettled: boolean, detail: DetailState): FeaturedPhase;
export type ArrivalsPhase = "waiting" | "ready" | "none" | "error";
export function arrivalsPhase(arrivals: { state: "idle" | "loading" | "ready" | "error"; value?: { records: readonly unknown[] } }): ArrivalsPhase;
```

`featuredPhase`: a `chosen` choice is `ready` when the detail is `ready`, `none` when it is `error`, and `waiting` otherwise. A `checking` choice is `waiting`. A `none` choice is `none` only once the crates have settled (the crate list failed, or every crate's records are ready or failed), and `waiting` before, because a crate still loading may hold the curated record.

`arrivalsPhase`: `idle` and `loading` are `waiting`; `ready` is `ready` with at least one record and `none` with none; `error` is `error`.

### Container (`ShopFloor.tsx`)

`useFeatured` keeps the detail request's state (`idle`, `loading`, `ready`, `error`) next to the detail, and returns `{ info, phase }`. `cratesSettled(crates, byCrate)` is exported for tests. The view gets a new optional prop `featuredPhase`. When it is absent, the view reads `ready` with a featured record and `none` without, so existing view tests render as before, with the `none` boxes held.

### View

- **Nav:** "Arriving <month day>" always shows (as it did whenever records were sealed). Its date comes from `nextUnlockMs`, which falls back to January 1 of the arrival year.
- **Hero actions:** in `ready`, the real controls as today. In `waiting`, `span.btn.btn-brass.btn-wait` Placeholders with the same text, `aria-hidden`, and the hero copy is `aria-busy="true"`. In `none`, the same spans with `.btn-gone` (`visibility: hidden`). "Browse the crates" is always real.
- **Tonight_Card:** always rendered. In `ready` it holds the real content. In `waiting` the title slot holds the quiet line "Choosing tonight's record…"; in `none`, "No record is on the counter tonight.". Its box is fixed by CSS: the title takes one line (`white-space: nowrap`, ellipsis, `min-height: 1lh`), with the full title in `title`; the line takes up to two lines (`-webkit-line-clamp: 2`, `min-height: 2lh`); the badge row takes one row (`flex-wrap: nowrap`, `overflow: hidden`, `min-height` of one badge). The cut title's link focus outline is drawn inside (`outline-offset: -3px`) so `overflow: hidden` cannot clip it.
- **Arriving_Band:** rendered whenever no search is active, with `aria-busy` while `waiting`. The heading and countdown are always real. The sentence: `ready` as today; `waiting` "Counting the sealed records…"; `none` "No sealed records are waiting on this shelf yet."; `error` "The shelf of arriving records is out of reach.". The line has `min-height: 3lh`. The shelf: `ready` as today. Otherwise four `li.card-item.card-wait` cells, each with a dim paper sleeve (`.sleeve` box with a `.sleeve-paper` at the sleeve's own size and `opacity`), a blank title line and a blank meta line, plus a fifth blank cell in the place of "and N more". In `none` and `error` the cells have `visibility: hidden`. The arrivals alert with its one "Try again" stays in the crates section, unchanged.

### Fallback face for Big Shoulders Display (`fonts.css`, `tokens.css`)

```css
@font-face { font-family: "Big Shoulders Fallback"; font-weight: 100 699; font-display: swap;
  src: local("Arial Narrow"), local("ArialNarrow");
  size-adjust: 71.1%; ascent-override: 137.8%; descent-override: 29.5%; line-gap-override: 0%; }
@font-face { font-family: "Big Shoulders Fallback"; font-weight: 700 900; font-display: swap;
  src: local("Arial Narrow Bold"), local("ArialNarrow-Bold");
  size-adjust: 81.9%; ascent-override: 119.7%; descent-override: 25.6%; line-gap-override: 0%; }
--font-label: "Big Shoulders Display", "Big Shoulders Fallback", "Arial Narrow", Impact, sans-serif;
```

The numbers were measured in Edge on the hero kicker at 360 and 1280 px wide. `size-adjust` is the ratio of glyph advance (letter-spacing removed) of Big Shoulders 600 and 800 to Arial Narrow and Arial Narrow Bold. Chromium scales the metric overrides by `size-adjust`, so each override is the Big Shoulders metric (ascent 0.98 em, descent 0.21 em) divided by it. With the faces applied, the kicker breaks its lines at the same places with the same line boxes in both fonts, within 2 to 3 px of advance per text run. `local()` fetches nothing; on a system without Arial Narrow the stack falls through as before. The Preloaded_Fonts are unchanged.

### First_Load_Check

- Each shift records its sources with `previousRect` and `currentRect`. `summary.md` lists every shift above 0.001 (`SHIFT_FLOOR`) per label and size.
- `--out <dir>` writes the results to another folder; this spec's baseline and after runs go to `.kiro/specs/steady-floor/checks/`.
- For the label `after`, at each size: `the shop floor's CLS is under 0.05 in every run` (`CLS_LIMIT`), naming each run's CLS and the worst one.

## Data Models

No stored data changes. `FeaturedPhase`, `DetailState` and `ArrivalsPhase` are in-memory unions.

## Correctness Properties

### Property 1: The hero never says "none" while a featured record can still arrive (P88)

For any featured choice, crates-settled flag and detail state: `featuredPhase` is `ready` exactly when the choice is `chosen` and the detail is `ready`; it is `none` only when either the choice is `chosen` with a failed detail, or the choice is `none` and the crates have settled; and every other combination is `waiting`.

**Validates: Requirements 1.4, 1.5, 1.7**

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Featured detail request fails | Phase `none`: the boxes stay, the Tonight_Card says "No record is on the counter tonight." |
| Crate list fails | Featured phase `none` once settled; the crates section shows its existing alert. |
| Arrivals request fails | Band stays with its quiet line; the existing alert and its one "Try again" stay in the crates section. |
| No Arial Narrow on the system | The fallback face does not load; the stack falls through to Impact or sans-serif, as before this spec. |

## Testing Strategy

- P88 in `tests/app/lib/P88-featured-phase.property.test.ts`.
- Unit tests in `tests/app/steady-floor.test.tsx`: `arrivalsPhase`; `cratesSettled`; the view in each phase (Placeholders `aria-hidden`, no focusable Placeholder, no "Hear it built" button while waiting, `aria-busy` on the copy and the band while waiting and not after, the quiet lines, the nav link in every arrivals phase, one "Try again" for a failed arrivals request); the Tonight_Card's cut title keeps the full title; the fallback faces exist in `fonts.css` with `local()` sources only and `--font-label` names them right after Big Shoulders Display.
- Browser: `first-load-check.ts --label baseline` and `--label after` with `--out .kiro/specs/steady-floor/checks`, then `--label after` in the default folder; the existing browser checks.
