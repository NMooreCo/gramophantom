# Requirements Document

## Introduction

After first-load, the shop floor paints in about 1.4 s on the first-load throttle profile, but its Cumulative Layout Shift is 0.1268 at 1280 x 800 and 0.1334 at 360 x 780. This spec brings it under 0.05 at both sizes by reserving the space that data fills in after first paint, and adds a CLS assertion to `scripts/first-load-check.ts`.

The baseline shift list (`scripts/first-load-check.ts --label baseline --out .kiro/specs/steady-floor/checks`, first run of each size) names every shift above 0.001:

- 1280 x 800, about 1.8 s, 0.0294: the arrivals load. The nav gains "Arriving January 1", which moves "Why it's free" 150 px to the right, and the arriving band appears above the crates, which moves the crates down.
- 1280 x 800, about 2.5 s, 0.0969: the featured record's detail loads. "Hear it built", "Summon tonight's spirits" and the Tonight card appear in the hero copy, "Browse the crates" drops a row, and the hero disc (centred against the copy) and the arriving band move down 121 px.
- 360 x 780, about 1.8 s, 0.1030: the new nav button wraps the nav onto a second row, the header grows 44 px and `main` moves down.
- 360 x 780, about 1.9 s, 0.0189: text in the hero's kicker moves when a webfont replaces its fallback.
- 360 x 780, about 2.4 s, 0.0116: the hero disc moves out of the viewport when the hero copy grows.

Within one load the shifts fall into one session window, so their values add up.

Out of scope: any change to the rights gate module or its tests, the Worker, the catalog, the entry budget, the font preloads (Bodoni Moda normal and italic only), the needle drop, the route prefetch, and shifts caused by user input (a search, a chip, a crate retry).

Property tests of this spec are numbered from P88 (P87 is the highest used, in first-load).

## Glossary

- **Shop_Floor**, **Hero**, **Featured_Record**, **Hear_It_Built**, **Design_Tokens**, **Dev_Server**: As defined in the record-shop, shop-redesign and first-visit specs.
- **First_Load_Check**, **Throttle_Profile**, **Entry_Budget**, **Preloaded_Fonts**: As defined in the first-load spec.
- **Arriving_Band**: The Shop_Floor section `section.arriving` with the class heading, the countdown, the sentence about the sealed records and the shelf of sealed sleeves.
- **Arriving_Nav_Link**: The header button "Arriving <month day>" that scrolls to the Arriving_Band.
- **Tonight_Card**: The `aside.tonight` card in the Hero with the Featured_Record's title, its line and its spirit badges.
- **Hero_Actions**: The Hero's action row: Hear_It_Built, "Summon tonight's spirits" and "Browse the crates".
- **Featured_Phase**: The state of the Featured_Record: `waiting` while anything that can choose it or describe it is still loading, `ready` when its detail has loaded, `none` when everything has settled and there is no Featured_Record to show.
- **Arrivals_Phase**: The state of the arrivals request: `waiting`, `ready` (at least one sealed record), `none` (no sealed record) or `error`.
- **Placeholder**: Markup drawn in the shop's own look that holds the same box as the filled element before its data arrives: dim sleeves and dim, inert button shapes, never grey skeleton bars.
- **Shift_List**: The layout shifts the First_Load_Check records for a run: time, value and each moved element with its box before and after.

## Requirements

### Requirement 1: Reserve the hero's featured space

**User Story:** As a producer opening the shop on a slow connection, I want the hero to hold still while tonight's record arrives, so that nothing jumps under my eyes or my pointer.

#### Acceptance Criteria

1. WHILE the Featured_Phase is `waiting`, THE Hero SHALL show Placeholders for Hear_It_Built and "Summon tonight's spirits" with the same text, classes and box as the real controls, dimmed, inert, hidden from assistive technology and not focusable, and SHALL show "Browse the crates" as it does today.
2. WHILE the Featured_Phase is `waiting`, THE Hero SHALL show a Tonight_Card Placeholder with the same box as a filled Tonight_Card and the quiet line "Choosing tonight's record…", and SHALL mark the hero copy with `aria-busy="true"`.
3. THE Tonight_Card SHALL have the same box in every Featured_Phase: its title holds one line and is cut with an ellipsis, its line holds up to two lines and is cut after the second, and its badge row holds one row.
4. WHEN the Featured_Phase becomes `ready`, THE Hero SHALL replace the Placeholders with the real controls and the filled Tonight_Card, and SHALL remove `aria-busy`.
5. WHEN the Featured_Phase becomes `none`, THE Hero SHALL keep the boxes of the two controls without showing them, SHALL keep the Tonight_Card's box with the quiet line "No record is on the counter tonight.", and SHALL remove `aria-busy`. The notes SHALL record why this was chosen over collapsing the space, with the measurement.
6. THE Hero SHALL keep the full title, artist line and badges of the Featured_Record available: the cut title keeps its full text in a `title` attribute and in the link's accessible name.
7. THE Featured_Phase SHALL be computed by a pure function from the featured choice, whether the crates have settled, and the state of the Featured_Record's detail request.

### Requirement 2: Reserve the arriving band and its nav link

**User Story:** As a producer, I want the countdown band and the header to be in place from the first paint, so that the page does not move when the sealed records load.

#### Acceptance Criteria

1. WHILE no search is active, THE Shop_Floor SHALL show the Arriving_Band in every Arrivals_Phase, with the class heading and the countdown computed from the arrival year when no sealed record is known.
2. THE header SHALL show the Arriving_Nav_Link in every Arrivals_Phase, with the date computed the same way.
3. WHILE the Arrivals_Phase is `waiting`, THE Arriving_Band SHALL show four dim sleeve Placeholders and a fifth Placeholder cell in the shelf, the quiet line "Counting the sealed records…", and `aria-busy="true"` on the band.
4. WHEN the Arrivals_Phase becomes `ready`, THE Arriving_Band SHALL show the sealed sleeves, the sentence about them and the "and N more" cell as today, and SHALL remove `aria-busy`.
5. WHEN the Arrivals_Phase becomes `none` or `error`, THE Arriving_Band SHALL keep the shelf's box with its Placeholders hidden, SHALL show the quiet line "No sealed records are waiting on this shelf yet." for `none` or "The shelf of arriving records is out of reach." for `error`, and SHALL remove `aria-busy`.
6. IF the arrivals request fails, THEN THE Shop_Floor SHALL keep its existing alert with one "Try again" button in the crates section.
7. THE sentence line of the Arriving_Band SHALL hold at least three lines in every phase.

### Requirement 3: Every remaining shift

**User Story:** As the owner, I want every shift on the first load accounted for, so that the number stays low for the right reasons.

#### Acceptance Criteria

1. THE First_Load_Check SHALL record, for every layout shift, its time, value and each moved element with its box before and after, and `summary.md` SHALL list every shift above 0.001 for each label and size.
2. WHEN the work is done, THE notes SHALL list every shift above 0.001 in the `after` run at both sizes, and for each one SHALL say how it was fixed or why it stays.
3. THE work SHALL fix the font-swap shift in the hero's kicker or explain in the notes why it stays, without changing the Preloaded_Fonts.

### Requirement 4: CLS assertion

**User Story:** As the owner, I want the check to fail when the floor starts shifting again, so that a regression is caught.

#### Acceptance Criteria

1. WHEN the First_Load_Check runs with the label `after`, THE First_Load_Check SHALL fail a check at each of 1280 x 800 and 360 x 780 IF any run's CLS is 0.05 or above.
2. THE check SHALL name the CLS of every run and the worst one.
3. THE `after` run SHALL pass this check at both sizes.

### Requirement 5: Keep the rest

**User Story:** As the owner, I want the first-load gains kept, so that this change costs nothing elsewhere.

#### Acceptance Criteria

1. `npm run check:bundle` SHALL pass with the Entry_Budget unchanged.
2. THE built `index.html` SHALL preload exactly the Preloaded_Fonts.
3. THE First_Load_Check's needle-drop, prefetch, no-fallback-after-hover and fallback-position checks SHALL pass.
4. Placeholders SHALL use only Design_Tokens and shop styles, with no colour literal, and SHALL have no animation.
5. THE final task SHALL run `npm run typecheck`, `npm test`, `npm run build`, `npm run check:bundle`, `npm run check:licenses`, `npx tsx scripts/check-browser.ts`, `npx tsx scripts/look-v2-shots.ts` with `GRAMOPHANTOM_CHECKS_DIR` unset, the first-visit checks, the guest-scenario check and `npx tsx scripts/first-load-check.ts --label after`, one at a time in the foreground, and SHALL record each result in `notes.md`, with no assertion loosened.
6. `notes.md` SHALL hold the before and after Shift_Lists.
