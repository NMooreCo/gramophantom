# steady-floor: notes

## Results

| Command (PowerShell, foreground, one at a time) | Result |
| --- | --- |
| `npm run typecheck` | passed |
| `npm test` | passed on the second run: 256 files, 2,315 tests, 1 todo (the todo was already there). The first run had 2 failures in `tests/app/build/review-tool.test.ts` (a 5 s timeout in its local review server, and a second test reading the file the timed-out one left behind). That file passed alone (10 of 10) and in the full re-run. This spec does not touch the review tool. |
| `npm run build` | passed |
| `npm run check:bundle` | passed: entry 85,227 bytes gzip, budget 93,184 (unchanged) |
| `npm run check:licenses` | passed; no new dependency |
| `npx tsx scripts/check-browser.ts` | passed: 121 checks |
| `npx tsx scripts/look-v2-shots.ts` | passed: 30 shots, no FAIL or MISS |
| `npx tsx scripts/check-browser.ts --only first-visit` | passed: 53 checks |
| `npx tsx scripts/check-guest-scenario.ts` | passed: 103 of 103 |
| `npx tsx scripts/first-load-check.ts --label after --out .kiro/specs/steady-floor/checks` | passed, including the new CLS check |
| `npx tsx scripts/first-load-check.ts --label after` | passed, including the new CLS check (this updates first-load's `after` entry to the steady-floor build) |

`GRAMOPHANTOM_CHECKS_DIR` was unset for every browser run. The rights gate module and its protected tests were not touched (git status shows no change there).

## CLS before and after

First-load throttle profile, built output, medians of 3 runs. Full numbers, every run and screenshots are in `checks/` (`results.json`, `summary.md`).

| | baseline | after |
| --- | --- | --- |
| CLS, 1280 x 800 (every run) | 0.1268 | 0 |
| CLS, 360 x 780 (every run) | 0.1334 | 0.0001 |
| FCP / LCP, 1280 x 800 | 1444 ms | 1496 ms |
| FCP / LCP, 360 x 780 | 1452 ms | 1484 ms |
| JS transferred before idle | 84,720 B | 85,273 B |
| Entry chunk, gzip | 84,665 B | 85,227 B |
| Needle drop, median of 5 | 6.8 ms | 6.8 ms |
| Click on a hovered card to the record title | 173 ms | 73 ms |

FCP is about 30 to 50 ms later, within the spread of single runs (1436 to 1560 ms across this spec's after runs). The entry grew 562 bytes for the placeholders and the phase logic. The click-to-title figures are single unthrottled samples, which vary from run to run.

## Shift lists

First run of each size; every shift above 0.001, with each moved element's box before and after (x,y width x height).

### Before

1280 x 800 (CLS 0.1268):

- 1774 ms, 0.0294: `section.crates` 0,738 1280x62 to out of view; `button.nav-link` ("Why it's free") 423,16 to 573,16. The arrivals arrived: the nav gained "Arriving January 1", and the arriving band was inserted above the crates.
- 2512 ms, 0.0969: `div.hero-disc` 625,86 to 625,207; `div.hero-ecto` 783,108 to 783,230; `section.arriving` 0,738 to out of view; `button.btn.btn-ghost` ("Browse the crates") 48,634 to 48,706. The featured detail arrived: the two brass controls and the Tonight card were inserted, and the disc, centred against the taller copy, moved down.

360 x 780 (CLS 0.1334):

- 1758 ms, 0.1030: `main.floor` 0,197 to 0,241; `form.search` 16,136 to 16,180; `button.nav-link` 111,76 to 15,120. The new nav button wrapped the nav onto a second row, and the header grew by 44 px.
- 1850 ms, 0.0189: three text runs of the hero's kicker (for example 16,304 to 15,275). Big Shoulders Display replaced Arial Narrow, which is wider, so "101" moved back up to the first line.
- 2357 ms, 0.0116: `div.hero-disc` 0,761 to out of view, as the hero copy grew.

### After

- 1280 x 800 (CLS 0): none above 0.001.
- 360 x 780 (CLS 0.0001): none above 0.001.

Below the floor, every run still has one shift at about 2.1 s: the kicker's text runs moving sideways, 0.00004 at 1280 and 0.00012 at 360, when Big Shoulders replaces the matched fallback. **Why it stays:** the fallback's advance matches Big Shoulders to within 2 to 4 px per text run. The lines break at the same places and keep the same height, so nothing moves vertically. Closing the last pixels would need a per-run match that no single `size-adjust` gives, or a preload of Big Shoulders 800, and the owner fixed the preload set in first-load.

## How each shift was fixed

- **The nav link** "Arriving <month day>" is always in the header. Its date comes from `nextUnlockMs`, which falls back to January 1 of the arrival year, so it reads the same before and after the arrivals load.
- **The arriving band** is always on the floor while no search is active. The heading and countdown are computed from the arrival year from the first render. While the arrivals load, the shelf holds four dim sealed sleeves and a fifth blank cell where "and N more" goes, with the quiet line "Counting the sealed records…" and `aria-busy="true"`. The sentence line holds three lines in every state.
- **The hero's brass controls** are held by `span.btn.btn-brass.btn-wait` shapes with the same text and classes, dimmed, inert and `aria-hidden`, while tonight's record is on its way. The hero copy is `aria-busy="true"` meanwhile. "Hear it built" exists as a button only once the record is known, so first-visit's "wait for the Hear it built button" still means the record is ready.
- **The Tonight card** is always rendered, with a fixed box: one title line cut with an ellipsis (full title in `title` and in the link), up to two line-clamped lines, and one badge row, which is kept even when the record has no spirits. While waiting, the title slot says "Choosing tonight's record…".
- **The kicker** uses a new local face, `Big Shoulders Fallback` (Arial Narrow at 71.1% for weights up to 699, Arial Narrow Bold at 81.9% for 700 to 900, with ascent and descent overrides divided by the same factor). It sits right after Big Shoulders Display in `--font-label`. It was measured in Edge on the kicker at 360 and 1280 px. It fetches nothing, and the preloads are unchanged.

## The empty state: kept, not collapsed

When everything has settled with no featured record, or no sealed records, the floor keeps the boxes. The two brass slots stay with `visibility: hidden`. The Tonight card says "No record is on the counter tonight." and the band says "No sealed records are waiting on this shelf yet." (or "The shelf of arriving records is out of reach." when the request fails). The shelf's placeholders stay hidden.

Measured on the Dev_Server with the featured detail answering 404 and the arrivals answering an empty list (probe kept outside the repo; dev mode, so both rows include about 0.004 to 0.008 of dev-only font-swap shifts):

| Empty state | 1280 x 800 | 360 x 780 |
| --- | --- | --- |
| space kept (shipped) | 0.0081 | 0.0035 |
| space collapsed in one step | 0.1127 (the disc and the crates move, 0.105) | 0.0141 (the disc moves, 0.010) |

Collapsing would put the old shift back whenever there is nothing to feature, so the space is kept.

## Deviations and other notes

- **Nav link condition.** R2.2 first said "while no search is active". The nav link already showed during a search whenever records were sealed, so it now always shows, and the requirement says so.
- **View default.** Without a `featuredPhase` prop, the view reads `ready` with a featured record and `none` without, so the existing view tests render the `none` boxes. No existing test asserted on the empty hero.
- **The arrivals alert** with its one "Try again" stays in the crates section, as the existing tests require. The band shows only its quiet line.
- **Line boxes in `lh` units.** The reserved line boxes use `lh` (Chromium 109, Firefox 120, Safari 16.4). The badge row reserves one badge's own box (`calc(var(--text-small) * 1.4 + 4px)`). Neither value is on the 8 px spacing grid; both follow the text, the way the drawn-object proportions do.
- **Measurement script.** `scripts/first-load-check.ts` now records each shift's sources with their boxes before and after, lists every shift above 0.001 in `summary.md`, takes `--out <dir>`, and in `--dry` mode prints each run's shifts. The new check for the label `after` is "the shop floor's CLS is under 0.05 in every run", at both sizes.
- **Process.** Files were written with PowerShell, one foreground command at a time. One probe run was interrupted and left a node process holding its log file in TEMP. I stopped that process (my own probe), not any other.
