# Design Document

## Overview

This design redesigns the look of the whole App and the use of the séance table, from `requirements.md` and the brief at `C:\Nick\Kiroween\redesign-brief.md`. It sits on top of the record-shop and catalog-api specs and changes none of their rules: rights, refusals, provenance, what the Export_Sheet downloads, and the pure modules behind P10, P13, P20, P21 and P22.

The work falls into five parts.

1. **Visual system.** One token stylesheet holds every colour, size, space step, radius, shadow and duration. Two self-hosted OFL typefaces. A glow colour per stem kind. Generated sleeves. A test fails on any colour literal outside the token file.
2. **Shop floor and record page.** Filter chips, spirit badges, a 15-second preview, an arrivals shelf with a countdown, a persistent mini player, and a turntable page that fits Summon and Leave an offering above the fold.
3. **Séance workspace.** One full-viewport workspace: transport bar, a lane per stem with a shared playhead, drag-to-select phrases that slice straight to the pads, 8 pads that flash and show their slice, and a step grid with a moving playhead column. Withheld stems appear as greyed lanes.
4. **Export sheet as an overlay.** "Leave an offering" slides over whatever is underneath without ending the session.
5. **Two small server changes.** The record detail gains an optional `withheld` list (kinds only) and optional `beats` and `loopPoints` on each published stem.

The silent-pads problem is investigated in its own section (Pads: root cause investigation). It has not been confirmed from code alone. The design states the ranked hypotheses, the probe that tells them apart, and the fix for each outcome.

### Research findings that shaped the design

All findings come from reading the existing code and data. No external research was needed, because the stack is fixed by the steering files.

- **What exists.** `src/app/engine/tableCore.ts` already holds the transport, voices, pad rendering and `playPad`. `src/app/audio/chop.ts` already holds the slice maths (P20). `PhraseCard.tsx` is the only way to make pads, and it needs typed start and end seconds plus a "Slice into pads" press. `Pads.tsx` disables its buttons and its key listener until pads are mapped, and gives no feedback on a hit. `Ribbons.tsx`, `Desk.tsx` and `seance.css` stack unrelated boxes.
- **What the API gives.** `GET /api/records/:id` returns published stems as `{kind, format, bytes, url, tempoBpm?}`. The crates, search and arrivals lists carry no stem information. Withheld stems are filtered out in `src/worker/routes/api.ts` and never reach the app, which is why they "vanish".
- **What the catalog stores.** `decidePublish` already stores `tempo_map_json` as `{"medianBpm", "beats"}` and `loop_points_json` as `[{"startSec","endSec"}]`. `parseManifestFile` already validates both. Only `medianBpm` is read today (`src/worker/routes/tempo.ts`).
- **What the real record has.** `pipeline/work/columbia-14093-d-down-home-blues/state.json` shows: published `voice` and `instrument-piano` (plus `clean`, `dust`); withheld `band` (leak 23.5 dB under the 30 dB threshold), `instrument-cornet` and `instrument-tuba` (silent chunk). Tempo map: median 116.05 BPM, first beat 0.124 s, last beat 164.94 s, duration 166.995 s, three loop points starting at 1.107 s, 3.054 s and 4.986 s. Stems are mono 48 kHz, 24.05 MB WAV and 3.34 MB MP3.
- **What the spike proved.** `spike-notes.md` records that Signalsmith renders inside an `OfflineAudioContext` and that all 8 slices carried sound for a synthetic phrase. That makes a dead offline render a less likely cause of silent pads than the data-dependent causes below.

## Architecture

```mermaid
flowchart TD
  subgraph Worker
    API[routes/api.ts record route]
    TEMPO[routes/tempo.ts marks parsers]
    LIST[catalog/listing.ts withheldListing]
    POL[catalog/policy.ts decideRecordPage]
    API --> POL
    API --> TEMPO
    API --> LIST
  end
  subgraph App
    CLIENT[api/client.ts strict parse]
    subgraph Pure
      AUD[audio/: phrase, playhead, taptempo, loop, level, chop, tempo, grid, peaks]
      LIB[lib/: glow, chips, sleeve, countdown, colour, nowPlaying, announce, seance]
    end
    subgraph Engine
      CORE[engine/tableCore.ts]
      PREV[engine/preview.ts]
      NEEDLE[engine/needle.ts]
      WAVE[engine/waveform.ts]
    end
    subgraph Screens
      FLOOR[ShopFloor]
      TT[Turntable]
      ST[SeanceTable]
      EX[ExportSheet overlay]
      MINI[MiniPlayer]
    end
    TOK[styles/tokens.css]
  end
  API -->|json| CLIENT
  CLIENT --> FLOOR
  CLIENT --> TT
  CLIENT --> ST
  FLOOR --> LIB
  ST --> AUD
  ST --> CORE
  CORE --> AUD
  FLOOR --> PREV
  PREV --> NEEDLE
  TT --> NEEDLE
  PREV --> LIB
  TT --> LIB
  MINI --> LIB
  TOK -.read by.-> Screens
```

### Layer rules (unchanged, extended)

- `src/rights/` and `tests/rights/` are not touched. `src/catalog/` gets one pure function and type-only additions. `src/worker/routes/tempo.ts` and `api.ts` gain the new fields.
- New pure modules go in `src/app/audio/` (audio-shaped logic) or `src/app/lib/` (everything else). Each new `audio/` file is picked up by the existing purity scan, which reads every `.ts` in that folder. Each new `lib/` file that must stay pure (`glow.ts`, `chips.ts`, `sleeve.ts`, `countdown.ts`, `colour.ts`, `announce.ts`) is added by name to the `files` list in `tests/app/audio/purity.test.ts`, as `exportSheet.ts` and `fileName.ts` are today (R12.5).
- Only `src/app/engine/` touches `AudioContext`, Tone, wavesurfer and the stretcher. The playhead, the step column and the loop read the clock in the engine; the pure modules turn the numbers into positions.
- The Worker still makes no rights or visibility decision. The `withheld` list is built inside the branch that runs only after `decideRecordPage` allowed a `cleared` page (R9.10).

### Key design decisions

| # | Decision | Rationale |
|---|---|---|
| D-1 | Glow colours are named tokens (`--glow-voice`, `--glow-instrument-piano`, `--glow-fallback-3`). `glowToken(kind)` returns the token name, never a colour value. | Keeps colour literals out of TypeScript (R1.1) and lets P32 test identity without colour maths. Canvas and wavesurfer read the computed value from the token at draw time through `engine/tokens.ts`. |
| D-2 | Colour accessibility is tested on the token file's values by `tests/app/colour.test.ts`, with pure maths in `src/app/lib/colour.ts` (contrast ratio, Machado CVD matrices, CIE76 ΔE). | R1.3 and R1.9 demand tests on real token values. The palette in this document is a starting point; the tests decide the final values. |
| D-3 | Fonts come from `@fontsource-variable/fraunces` (display serif) and `@fontsource/atkinson-hyperlegible` (readable sans), both SIL OFL 1.1. Only the Latin subset CSS is imported, so Vite copies the `woff2` files into the build and nothing loads from a font host. The license check is extended to read each package's `LICENSE` file and print "SIL Open Font License" for these two. | R1.6, R1.7, R12.7. The packages are MIT-licensed wrappers around OFL fonts, so the check must read the license text and not the `license` field. Exact versions are read with `npm view` in the install task. This is a new dependency pair, installed with `npm install --save-exact` in PowerShell. |
| D-4 | The sleeve is HTML and CSS over an inline SVG pattern, not SVG text. Title and artist use CSS line clamp with an ellipsis. The figure's accessible name holds the full title, artist and year. | SVG `<text>` cannot truncate with an ellipsis (R1.13). The existing `Sleeve.tsx` wraps by character count and drops text that does not fit. |
| D-5 | Lane waveforms are drawn by wavesurfer (`interact: false`, no cursor). Selection by dragging is handled by our own pointer handlers on a transparent surface, using pure functions. The regions plugin is no longer used on the table. | One selection across any lane, with clamping and 80 ms rules that P29 can test. The regions plugin owns its own drag state and cannot express the "keep the old selection" rules (R5.4, R5.23). |
| D-6 | The Playhead is one overlay element over the lanes' shared waveform column. A `requestAnimationFrame` loop in `PlayheadOverlay` reads `engine.position()` and writes `transform` directly, with no React re-render. | R4.13 needs one line across all lanes within 50 ms. Per-frame React state would be wasteful. Reduced motion needs no change, because the position is never eased. |
| D-7 | The step-grid column is computed from the engine's transport position by the pure `stepColumn`, in the same rAF loop, minus `ctx.outputLatency` (or `baseLatency` when it is 0). The Sequence's `onStep` callback stays but is no longer what the UI highlights. | The Sequence callback fires at schedule time, up to the look-ahead (about 100 ms) before the step is audible, which would break R6.2's 30 ms. |
| D-8 | The Export_Sheet is a native `<dialog>` opened with `showModal()`. `App` keeps the base screen mounted while the route is `export`. | `showModal()` gives the focus trap, inert background, dialog role and Escape handling (R7.3, R7.4). Keeping the base screen mounted keeps the session and playback running (R7.1). |
| D-9 | The Reference_Lane is a Track with kind `original` loaded from `/audio/:id/original`. It borrows `tempoBpm`, `beats` and `loopPoints` from the first published stem that has them. | The original is the same recording as the stems, so one tempo map describes both. It reuses the engine's Track path with no new voice code. |
| D-10 | The floor learns each record's stems by fetching `GET /api/records/:id` for cleared records, through a small cache, four at a time, starting with sleeves near the viewport. A stem chip press fetches the rest. | R9.12 and R10.8 forbid changing the list routes, so stems are only reachable in the detail. The cost is about 40 small requests, once per visit. A stem-summary field on the list routes would be cheaper, but it is outside this spec. |
| D-11 | `loopPoints` keep the stored shape `{startSec, endSec}`. | R10.2 says "no value added, dropped or rounded", and the stored list already has this shape. |

## Components and Interfaces

### Pads: root cause investigation (R5.19, R5.20)

#### What reading the code shows

| # | Fact | Where |
|---|---|---|
| F1 | `columbia-14093-d-down-home-blues` has no `band` stem. It published `voice` and `instrument-piano`. The first ready lane, and so the lane `PhraseCard` selects by default, is `voice`. | `state.json`; `PhraseCard`: `useState(ready[0]?.kind)` |
| F2 | Pads stay disabled, and their key listener stays off, until a phrase has been typed and sliced. A hit before that makes no sound and no flash. | `Desk.tsx`: `mapped={ready && state.padsReady}`; `Pads.tsx`: `if (!mapped) return` |
| F3 | The default path is a plain copy of 8 slices out of the decoded stem (`copySlices`). The Signalsmith offline render runs only when the lane is locked, which the table does when a ribbon is dropped on the table or the lock toggle is pressed. | `tableCore.activeRate`; `stretcher.renderSliceData` |
| F4 | A slice that falls past the end of the buffer becomes 1 silent frame (`toAudioBuffers`). A silent render raises no error. The only fallback is the `catch` around `renderSlices`, which handles a throw and not a result full of zeros. | `stretcher.toAudioBuffers`; `tableCore.renderOnce` |
| F5 | `playPad` returns `false` and plays nothing when the pad has no buffer. The caller (`Desk`: `void table.playPad(i)`) ignores the result, so there is no message. | `tableCore.playPad`; `Desk.tsx` |
| F6 | The voice stem is a separation output. It is near silent wherever the singer is not singing. The record's loop points (1.107 s to 9.197 s and two overlapping ones) fall in the first 14 seconds, where a blues record often has an instrumental intro. | `state.json`; separation design |

#### Ranked hypotheses

| Rank | Hypothesis | Mechanism | What the probe would show if true |
|---|---|---|---|
| H1 | **The slice window lands on near-silence in the lane chosen.** Because the record has no band lane, the default lane is the voice, and the voice stem is near silent outside the singing. | `copySlices` cuts real samples, but the samples in that window are near 0. Every pad plays and is silent. | Rate-1 slices of the voice lane over the chosen window all have peak below 0.001, while the same stem has peak above 0.05 in other seconds. The piano lane over the same window has a normal peak. |
| H2 | **The stretch render returns zeros without throwing.** After a lock, pads render through the Signalsmith offline path. | `renderSliceData` returns data, `renderOnce` accepts it, the pads are mapped and silent. The fallback to rate 1 never triggers. | Slices at rate 1 have a normal peak. Slices at the lane's lock rate (about 0.775 at a 90 BPM session and 116.05 BPM stem) have peak below 0.001. |
| H3 | **The stems do not reach the browser.** The stem object is missing or empty in the Dev_Server's local R2, or its size differs from the catalog. | `loadOne` returns `unavailable`, so no lane has a buffer, `PhraseCard` offers no lane, and the pads are never mapped. | `GET /audio/columbia-14093-d-down-home-blues/voice?format=mp3` returns a non-200 status or a body whose length differs from the record detail's `bytes`; lanes show as unavailable. |
| H4 | **The pads were never mapped.** The owner pressed keys or pads before typing a phrase. | F2: nothing plays and nothing flashes. | `padsReady` is false at the hit; `buttons[disabled]` count is 8. |
| H5 | **The output chain drops the sound.** Buffers are fine and the context is not running, or the master gain is wrong. | `playPad` schedules on a suspended context, or `master` is disconnected. | Pad buffer peaks are normal. An analyser on `master` reads 0 while `ctx.state` is not `running`. |

H4 explains "pads make no sound" on any record, and the brief says pads need typed seconds on every record. The owner singled out down-home-blues, which points at something specific to it: H1 (no band, voice-first), then H3 (data). H2 is third because the spike showed the offline path working for a synthetic phrase. The order is a reading of the code, not a finding.

#### How the task confirms it

The first pads task is a probe. It changes no behavior, and it runs against the Dev_Server on `localhost:5173` only.

1. **Instrumentation (development only).** `tableCore` gains `padMeter()`, returning `{plays, lastIndex, lastBufferPeak, lastOutputPeak}`. At `prime()` it creates an `AnalyserNode` on `master`. After each `playPad` it reads the analyser's time-domain data over the next 100 ms and keeps the largest absolute sample. `getBuffers()` already exists. The `Table` component exposes `{engine, padMeter}` on `window.__gpTable` only inside `if (import.meta.env.DEV)`, with the marker string `__GRAMOPHANTOM_DEV_ONLY__` that `scripts/check-bundle.ts` already treats as a leak if it reaches a production file.
2. **Probe script** `scripts/probe-pads.ts` (run with `tsx`, drives installed Edge through `playwright-core`, the same driver as the browser check). For the record it records:
   - the record detail's stem list and each stem URL's status and byte length, against the listed `bytes` (H3);
   - each lane's status, buffer duration, whole-buffer peak, and peak per second (H1);
   - for the preselected or a typed phrase: the 8 slice peaks from `renderSliceData` at rate 1 and at the lane's lock rate (H1, H2);
   - `padsReady` before any phrase, and the state of the 8 pad buttons (H4);
   - for each of 8 hits: `lastBufferPeak`, `lastOutputPeak` and `ctx.state` (H5).
3. **Decision table.** The task writes the observed values into the Root cause result below and picks the row.

| Observation | Cause | Fix |
|---|---|---|
| Rate-1 slice peaks below 0.001 on voice, above 0.001 elsewhere | H1 | Lane eligibility rule I-1 (below). |
| Rate-1 peaks fine, lock-rate peaks below 0.001 | H2 | Silent-render guard (below), then a task note on the Signalsmith offline cause. |
| Stem fetch not 200, or byte count differs | H3 | Re-publish the stem to the local R2 with the pipeline's own publisher (local only). The app already marks the lane unavailable. |
| `padsReady` false at the hit | H4 | Fixed by preselection (R5.5) and by the "not ready" message (R5.22). |
| Buffer peaks fine, output peak 0, `ctx.state` not `running` | H5 | `playPad` awaits `room.resumed()` before the first pad when the context is not running. |

More than one row can be true; the fix list is cumulative.

#### Fixes that are made whatever the probe says

- **Preselection** (R5.5 to R5.9) removes H4 as a cause, because the pads are mapped at open.
- **Silent-render guard.** After `renderSlices`, `renderOnce` computes the peak of each slice with the pure `sliceLevels`. If the source window has peak above 0.001 but every rendered slice has peak at or below 0.001, the render is treated as a stretch failure and rendered again at rate 1, which is the path the existing `catch` already takes for a throw.
- **Pad level data.** `sliceLevels` also supplies each pad's mini waveform (R5.14). A silent slice therefore shows a flat waveform, so silence is visible and not mysterious.
- **Not-ready message.** `playPad` returns a reason (`"rendering"` or `"unavailable"`) when it has no buffer, and the Pads component shows it within 100 ms and announces it (R5.22, R8.7).

#### I-1: lane eligibility for the preselection (applies only if H1 is confirmed)

R5.5 says to preselect on "the first ready Lane (in Lane order, Reference_Lane excluded) whose stem has" marks. Read literally, that picks `voice` on down-home-blues, and the pads can still be silent, which breaks R5.19 on the exact record the owner named. If the probe confirms H1, the design adds one refinement: a lane is eligible only if the span `preselectPhrase` returns for it has a peak above 0.001 in that lane's decoded buffer. The first eligible lane wins. If no lane is eligible, the first lane with marks is used, as the requirement says.

This is a reading of R5.5 and R5.19 together, not something the requirements state. It is recorded as **gap G-1** and is implemented only after the probe confirms H1. If the probe finds another cause, R5.5 stays literal.

#### Root cause result

Probe run: `npx tsx scripts/probe-pads.ts` against `http://localhost:5173`, record `columbia-14093-d-down-home-blues`, 2026-11-23. The Dev_Server was reachable (HTTP 200).

**Observed values**

- **H3 (stems).** Record detail 200, status `cleared`. All 9 stem entries (clean, dust, voice, instrument-piano, each mp3 and wav, plus original mp3) fetched with status 200 and `receivedBytes` equal to the listed `bytes` (3,341,647 mp3; 24,047,646 wav; 6,682,633 original). The probe's own hint `H3_anyStemFailed: true` contradicts these rows. No row shows a failure, so the hint is a probe flag error, not a finding.
- **H1 (lanes).** Two lanes are ready: `voice` (166.995 s, whole-buffer peak 0.690) and `instrument-piano` (166.995 s, peak 0.424). No band lane. The voice is near silent (peaks 0.00005 to 0.00016) for seconds 0 to 9 and in several gaps, and loud elsewhere. Rate-1 slice peaks of the voice over the loudest 2 s (35.6 to 37.6 s): 0.499, 0.575, 0.503, 0.098, 0.459, 0.572, 0.481, 0.304, all above 0.001. Over the first 2 s: 0.00002 to 0.00007, all below 0.001. Piano over the same span as the chosen voice window: 0.044 to 0.146, all loud.
- **H2 (stretch).** At the lock rate 0.7755 (90 BPM session, 116.05 BPM stem), voice slices over 35.6 to 37.6 s: 0.115 to 0.625, all above 0.001. The stretch render does not return zeros. (The first-2-s window is quiet at both rates, which is the source, not the render.)
- **H4 (mapping).** Before any phrase: `padsReady` false, 8 of 8 pad buttons disabled. After a typed phrase (voice, 35.6 to 37.6 s): `padsReady` true, 0 buttons disabled, `ctx.state` `running`.
- **H5 (output).** Eight hits (A S D F J K L ;): `lastBufferPeak` 0.098 to 0.575, `lastOutputPeak` 0.203 to 0.572, all above 0, `ctx.state` `running` on every hit.

**Decision-table row chosen: H4.** Pads make no sound before a phrase is set because they are never mapped (all 8 disabled, `padsReady` false). Once a phrase exists, the pads are audible on this record.

**Hypotheses**

| H | Verdict | Basis |
|---|---|---|
| H1 | Not confirmed | The loudest voice window and the same piano span are loud at rate 1. Caveat: the probe did not call `preselectPhrase`, so it did not measure the span R5.5 would choose. The voice is silent in seconds 0 to 9. |
| H2 | Not confirmed | Lock-rate slices are loud. |
| H3 | Not confirmed | All 9 stems 200 with matching bytes. |
| H4 | **Confirmed** | `padsReady` false and 8 disabled buttons before a phrase. |
| H5 | Not confirmed | Output peak above 0 and context running on all 8 hits. |

**Fixes that follow.** Preselection (R5.5) and the not-ready message (R5.22) from the H4 row. The silent-render guard and the resume-before-first-pad fix remain as the design makes them whatever the probe says.

**I-1 (gap G-1): NOT to be implemented in task 4.10.** H1 is not confirmed, and the design implements I-1 only if the probe confirms H1. R5.5 stays literal. If task 4.x finds that `preselectPhrase` returns a span inside the voice's silent opening, reopen G-1 then, with that measurement.

### Visual system (R1)

**Files.**

| File | Content |
|---|---|
| `src/app/styles/tokens.css` | The only file with colour literals. `:root` custom properties for colour, type, space, radius, shadow, duration and the glow colours. `color-scheme: dark`. |
| `src/app/styles/fonts.css` | Imports the two Fontsource Latin subsets. Declares the font stacks with generic fallbacks, `font-display: swap`. |
| `src/app/styles/base.css` | Reset, body type, focus ring, `prefers-reduced-motion` rules, the 44 px control minimum. |
| `shop.css`, `turntable.css`, `seance.css`, `export.css` | Rewritten to read tokens only. |

**Tokens (starting values; the tests set the final ones).**

| Group | Tokens |
|---|---|
| Surfaces | `--ink` shellac black `#0b0908`; `--surface-1` warm charcoal `#191411`; `--surface-2` `#241d18`; `--surface-3` `#30271f` |
| Text | `--parchment` `#efe3cc`; `--parchment-dim` `#bba98c` (4.5:1 or better on every surface it is used on) |
| Accent | `--amber` candle amber `#f0b24a` (primary actions); `--amber-ink` `#1a1208` for text on amber |
| Warning | `--oxblood` `#7d2025` (fill, with parchment text on it); `--oxblood-text` `#e7867d` (text on dark surfaces) |
| Glow | `--glow-voice` pale cyan `#9ae7f0`; `--glow-band` `#f0b24a`; `--glow-reference` `#bba98c`; eight fixed instrument tokens and eight fallback tokens |
| Space | `--space-1` 8px, `--space-2` 16px, `--space-3` 24px, `--space-4` 32px, `--space-6` 48px, `--space-8` 64px |
| Radius | `--radius-1` 8px, `--radius-2` 16px |
| Type | `--text-small` 0.875rem, `--text-body` 1.0625rem (17 px), `--text-lead` 1.25rem, `--text-h3` 1.5rem, `--text-h2` 2rem, `--text-h1` 3rem; body line height 1.55 |
| Motion | `--dur-flash` 120ms, `--dur-playhead` 150ms, `--dur-rise` 600ms, `--dur-flicker` 1100ms, `--dur-sheet` 450ms, `--dur-fade` 200ms |

The fixed instrument set is `piano`, `cornet`, `tuba`, `guitar`, `banjo`, `clarinet`, `violin` and `bass-saxophone`, the instruments that appear in the pipeline's run. The palette uses three lightness tiers (L\* about 55, 70 and 85) and spreads hues within each tier, so that two colours that merge under one colour-vision deficiency still differ in lightness. The Machado matrices (severity 1.0) for protanopia, deuteranopia and tritanopia are applied in linear RGB, then CIE76 ΔE is measured in Lab. If any of the 45 pairs among the 10 colours (voice, band and 8 instruments) falls below 10, the task adjusts the offending token and re-runs the test. Each glow must also reach 3:1 against `--surface-1` and `--surface-2`.

**Pure helpers.**

```ts
// src/app/lib/glow.ts  (pure)
export const FIXED_INSTRUMENTS: readonly string[];          // 8 names
export const FALLBACK_COUNT = 8;
export function glowToken(kind: string): string;           // "glow-voice" | "glow-band" | "glow-instrument-piano" | "glow-fallback-3" | "glow-reference"
// "instrument-<name>": a fixed name gives its own token; any other name gives
// glow-fallback-(fnv1a32(name) mod 8). Never throws; "" or non-strings give "glow-fallback-0".

// src/app/lib/colour.ts  (pure)
export function contrastRatio(fg: string, bg: string): number;       // WCAG relative luminance
export function simulate(rgb: Rgb, kind: "protan" | "deutan" | "tritan"): Rgb;
export function deltaE76(a: Rgb, b: Rgb): number;

// src/app/lib/sleeve.ts  (pure)
export interface SleeveSpec { pattern: number; crateToken: string; }   // pattern 0..SLEEVE_PATTERNS-1
export const SLEEVE_PATTERNS = 8;
export function sleeveSpec(id: string, crate: string | undefined): SleeveSpec;
// pattern = fnv1a32(id) mod 8; crateToken = "crate-<key>" for the five known crates, else "crate-default".
// An empty or missing id gives pattern 0.
```

**The colour-literal scan** (`tests/app/build/colour-literals.test.ts`) reads every `.css` file under `src/app/` except `tokens.css`, and every `.tsx` and `.ts` file under `src/app/`. It fails on a hex value, a `rgb(`, `rgba(`, `hsl(`, `hsla(`, `oklch(`, `color-mix(` or `color(` call, and on a CSS named colour (full list of 148 names) as a whole word in a declaration value. In `.tsx`, it also checks the `fill`, `stroke`, `stop-color`, `style` and `color` attributes and any string passed to a style key. `transparent`, `currentColor`, `inherit`, `none` and `url(...)` are allowed. Planted-string tests prove each rule fires. Existing literals found today (`WAVE_COLOR`, `PROGRESS_COLOR` in `usePlayer.ts`, `REGION_COLOR` in `PhraseCard.tsx`) move behind `engine/tokens.ts`, which returns `getComputedStyle(document.documentElement).getPropertyValue("--token")`.

**Motion.** Lamp flicker, ribbon rise, pad flash, parallax and sheet slide are CSS animations that read `--dur-*`. Under `@media (prefers-reduced-motion: reduce)` each is replaced by an opacity fade at `--dur-fade` (200 ms), the flicker stops, and the Playhead has no transition. The spec's 100 to 1200 ms range holds for every token (R1.11).

**Light scheme.** `color-scheme: dark` and no `prefers-color-scheme: light` rule exist anywhere (R1.15).

**Font failure.** The stacks are `"Fraunces Variable", Georgia, serif` and `"Atkinson Hyperlegible", system-ui, sans-serif`. With `font-display: swap` the text shows at once in the fallback if the file fails (R1.17).

**Design-language file.** A task rewrites `.kiro/steering/design-language.md` with the tokens, glow colours, typefaces, scale, grid, motion and sleeve rules, and keeps the rules that still hold: no photos or logos, nothing plays until the user acts, the accessibility rules and the interface names (R1.16).

### Sleeves (R1.13, R1.14, R1.18)

`components/Sleeve.tsx` renders a `<figure role="img" aria-label="Title, Artist, Year">` containing an inline SVG pattern (one of 8 geometric or hand-drawn patterns in the crate's colour token) and an HTML lettering block: title (2-line clamp), artist (1-line ellipsis) and year. The pattern and colour come from `sleeveSpec(id, crate)`, so drawing the same record twice gives the same sleeve. Missing artist or year omits that line. An unknown crate gives `crate-default`. Sealed sleeves keep their wax seal and tape band. No photo, logo or label artwork is drawn; the label name stays out of the sleeve.

### Shop floor (R2)

**Layout.** A compact header (at most 160 px at 1280 x 800): wordmark, one-line promise (at most 100 characters), search. Below it the chip bar, then one grid of sleeves, then the arrivals shelf.

**Data.** `ShopFloor` loads `crates()` and, for each crate, `crate(key)` at mount (5 requests). It keeps one list of records tagged with crate keys. The existing search, its 500 ms debounce and its 100-character limit stay (R2.19). `Crate.tsx` is superseded by a grid.

**Chips** (`lib/chips.ts`, pure):

```ts
export type StemChip = "voice" | "band" | "instrumental";
export interface ChipState { crate: string | null; stems: readonly StemChip[]; }
export interface ChipRecord { id: string; crate: string; kinds: readonly string[] | undefined; } // published kinds, or undefined while unknown
export function matchesChips(r: ChipRecord, s: ChipState): boolean;
export function listRecords(rs: readonly ChipRecord[], s: ChipState): ChipRecord[];
export function pressChip(s: ChipState, chip: { type: "all" } | { type: "crate"; key: string } | { type: "stem"; chip: StemChip }): ChipState;
```

`matchesChips` is true when the crate matches (or none is pressed) and every pressed stem chip matches. "voice" needs a `voice` kind; "band" needs a `band` kind; "instrumental" needs an `instrument-*` kind, or a `band` kind with no `voice` kind. A record with `kinds === undefined` or `[]` matches no stem chip. `pressChip` keeps crate chips exclusive, stem chips independent, "All" pressed exactly when nothing else is, and pressing a pressed chip unpresses it. Each chip is a `<button aria-pressed>`.

**Spirits cache** (`lib/useSpirits.ts`): a module-level `Map<id, readonly string[] | "failed">`, a queue of 4 concurrent `api.record(id)` calls, and an `IntersectionObserver` that enqueues sleeves within 400 px of the viewport. Pressing a stem chip enqueues every listed cleared record. While any request is outstanding and a stem chip is pressed, a `role="status"` line says "Checking the spirits, 12 of 38". Arriving records never request detail. A failed request leaves the record with no badges, and no stem chip lists it.

**Sleeve badges.** One `SpiritBadge` per published kind, in the order voice, band, instruments, drawn in the glow colour with the kind name as text. Withheld stems and missing stems get none.

**Preview** (`engine/preview.ts`, using `needle.ts`):

- Pressing a sleeve's Preview button runs, in the click turn: `nowPlaying.claim("preview", id)` (which stops any other owner), `room.ensure()`, `needle.arm(/audio/<id>/original)`, `needle.connect()`, `needle.play()`. The route is the Turntable's route.
- A timer armed on the element's `playing` event stops it when `position >= 15`. A `timeupdate` check backs the timer. Both stop within 250 ms of the 15 s mark. Pausing and resuming keeps the position, so the 15 s limit counts played time.
- On a fetch or decode error the sleeve shows "The preview could not be played." in a `role="status"` line, `nowPlaying` is cleared, other playback is untouched, and the button works again.
- The Preview button appears on hover or focus, and always when `(hover: none)` matches. It is absent on sealed sleeves and never requests audio for an arriving record. No context exists until the first press.

**Countdown** (`lib/countdown.ts`, pure): `countdown(nowMs, targetMs) → {days, hours, minutes, seconds, arrived}`. At or after the target it returns zeros and `arrived: true`. The target is the next January 1 at 12:00 UTC from `nextArrivalYear`. A component re-reads the clock once per second.

**Mini_Player** (`components/MiniPlayer.tsx`, `lib/nowPlaying.ts`). `nowPlaying` is a small external store: `{ owner: "preview" | "turntable" | null, recordId, title, state: "playing" | "paused" }` plus registered `toggle()` and `stop()` callbacks. `claim` stops the previous owner first, so only one thing plays. The Turntable's `usePlayer` registers as owner `turntable` while its needle is down or paused. The bar shows title, a play/pause button and an "Open record" link, each at least 44 x 44 px. It is absent when `owner` is null, including after a Preview ends. `App` adds `padding-bottom: calc(var(--miniplayer-h) + var(--space-1))` through a class on the root while the bar is showing, so the last row of content ends at least 8 px above it (R2.17, R8.8). The Seance_Table unmounts the Turntable, which stops its needle, so the bar disappears there; a Preview started on the floor is stopped by the same claim rule when a record opens.

**Empty result.** If chips and search leave nothing, a `role="status"` line says nothing on the shelves matches, and every chip stays pressed (R2.21).

### Turntable page (R3)

`Turntable.tsx` becomes a two-column grid at 1024 px and wider: the platter and tone arm on the left; on the right the title block (title, artist and year, content note when rated `mild`), Spirit_Badges, the "Summon the spirits" primary button, the "Leave an offering" secondary button, then the waveform with progress and the clean / with-dust switch. The details card (sleeve details, personnel, label, catalog number, bio, rights text, archive credit) follows below the waveform. At 768 px the columns stay but shrink; at 360 px they stack with the platter above the title block, and both buttons stay inside the first viewport. The platter is sized with `min(100%, 40vh)` so that at 1280 x 800 the waveform and switch are entirely inside the viewport. "Summon the spirits" links to `seanceHash(id)`. For a cleared record with no Published_Stem the button is a disabled `<button>` with `aria-describedby` pointing at a visible line "This record's spirits haven't been separated yet." For an arriving record neither button renders. Needle drop, error and retry states and the live announcements are unchanged (R3.9).

### Séance workspace (R4, R5, R6)

**Layout.** At 1024 px and wider, `SeanceTable` is a full-height CSS grid with rows `auto 1fr auto`: the Transport_Bar; the lanes area; and a bottom band that holds the phrase readout, the pads and the step grid side by side. The lamp and round table are a fixed background layer behind the grid (an SVG with a radial gradient from tokens), not a box (R4.23). With four or fewer lanes at 1280 x 800 nothing scrolls the page; more lanes scroll inside the lanes area only. Below 1024 px everything is one column, and the Transport_Bar is `position: sticky; top: 0`.

**Component map.**

| Component | Role |
|---|---|
| `TransportBar` | Play/stop, tempo number field with nudge buttons and tap tempo, loop toggle, master volume, "Leave an offering" button |
| `Lanes` and `Lane` | One row per lane: name, waveform in the glow colour, solo, mute, lock, volume, tempo/stretch readout |
| `LaneSurface` | Transparent pointer and keyboard layer over a lane's waveform; owns drag state and selection region |
| `PlayheadOverlay` | The one line across all lanes, driven by rAF |
| `PhraseReadout` | Start, end and length to 3 decimals, the preselection note and the "at least 80 ms" message |
| `Pads` | 8 pads, 4 x 2, with key letter, mini waveform and flash |
| `StepGrid` | 5 voices x 16 steps, beat groups, moving column |
| `GreyedLane` | Withheld stem: name, "didn't separate cleanly yet", disabled controls |

`Ribbons.tsx`, `PhraseCard.tsx`, `Desk.tsx`, `TempoControl.tsx` and the `st-*` rules in `seance.css` are replaced. `Lamp.tsx` becomes the background layer.

**Lanes** (`lib/seance.ts`, extended):

```ts
export type LaneModel =
  | { type: "stem"; kind: string; label: string; track: Track }
  | { type: "withheld"; kind: string; label: string }
  | { type: "reference"; kind: "original"; label: "original"; track: Track };
export function lanesOf(record: Pick<RecordDetail, "id" | "stems" | "withheld">): LaneModel[];
```

Order: `voice`, `band`, then instruments, with published and withheld kinds interleaved by kind name (the Catalog_API lists both in `r2_key` order, which sorts instruments by name); the reference lane last. A kind that is both published and withheld shows only its published lane (R4.20). A stem offered in two formats is one lane (R4.11). Only `stem` and `reference` lanes become engine Tracks, so no audio is requested for a greyed lane (R4.19). The Track carries `beats` and `loopPoints` from the first format that has them. The reference Track's `sources` is `[{format: "mp3", url: "/audio/<id>/original"}]`.

Initial mix: `{ solo: [], mute: ["original"] }`. Solo and mute rules (`effectiveMix`, `isAudible`) are unchanged and count the reference as a lane (R4.21).

**Transport** (`audio/taptempo.ts`, `audio/loop.ts`, engine additions):

```ts
// audio/taptempo.ts
export const TAP_GAP_MS = 2000;
export function addTap(taps: readonly number[], nowMs: number): number[];   // starts a new sequence when nowMs - last > 2000
export function tapTempo(taps: readonly number[]): number | null;           // latest 4 taps, mean interval, rounded and clamped; null below 4 taps
// audio/loop.ts
export function loopBars(longestSeconds: number, sessionTempo: number): number;        // ceil, at least 1
export function loopSeconds(bars: number, sessionTempo: number): number;                // bars * 240 / tempo
export function nextBoundary(startAt: number, period: number, now: number, ahead: number): number | null;
```

Engine additions on `TableEngine`: `position(): number` (anchor lane's source seconds, or the stop position), `seek(seconds)`, `setLoop(on: boolean)`, `setMasterVolume(v: number)`, `setLaneVolume(kind, v)`, `beatPosition(): number`, `padMeter()` and a `playPad` that returns `{ok: true} | {ok: false, reason}`. The anchor lane is the first ready unlocked lane in lane order, else the first ready lane.

- *Loop.* When loop is on, a scheduler (50 ms timer, 200 ms look-ahead, boundaries from `nextBoundary`) restarts every voice with `voice.start(boundary, loopStartSource)`. The loop length is the phrase's length when a phrase exists, else `loopSeconds(loopBars(longestReady, sessionTempo), sessionTempo)`. `BufferVoice.start` is changed to stop the old source at `at` and not at `currentTime`, so the restart is sample-accurate and the gap is at most one render quantum (about 3 ms at 44.1 kHz). The step sequence loops through the same Transport restart. A fake-clock test in `tests/app/engine/table.test.ts` asserts that every restart is scheduled at the boundary exactly.
- *End of track.* With loop off, when the longest ready stem ends the engine calls `stop()` and `position()` returns 0.
- *Master volume.* A gain stage between `master` and the destination; a `setTargetAtTime` change with a 10 ms constant reaches its target well inside 100 ms. Lane volumes are separate `GainNode`s multiplied in series with the mute/solo gain.
- *Session position for the Playhead.* The anchor's `Voice.position()` over the anchor buffer's duration, through `playheadFraction(position, duration)`; the engine subtracts `ctx.outputLatency` worth of rate-scaled time so the line matches what is audible.

**Phrase selection** (`audio/phrase.ts`, pure):

```ts
export interface Marks { beats?: readonly number[]; loopPoints?: readonly { startSec: number; endSec: number }[]; }
export type Preselection =
  | { selection: PhraseSelection; source: "loop-point" | "beats" | "start-of-lane" }
  | { selection: null; reason: "too-short" };
export function preselectPhrase(marks: Marks, duration: number): Preselection;

export interface PhraseModel { selection: PhraseSelection | null; lane: string | null; }
export type PhraseEvent =
  | { type: "drag"; lane: string; fromTime: number; toTime: number; duration: number }   // times unclamped, from pointer position
  | { type: "nudge"; mode: "move" | "start" | "end"; delta: number; duration: number }
  | { type: "bracket"; edge: "start" | "end"; at: number; duration: number }
  | { type: "preselect"; lane: string; selection: PhraseSelection }                       // ignored if the user already set one
  | { type: "cancel" };
export type PhraseNote = "too-short" | "outside-track" | null;
export function phraseReducer(m: PhraseModel, e: PhraseEvent): { model: PhraseModel; note: PhraseNote };
export function dragSelection(fromTime: number, toTime: number, duration: number): PhraseSelection;   // clamp to [0, duration], order the ends
export function isClick(fromTime: number, toTime: number): boolean;                                   // |to - from| < 0.08, measured before clamping
```

`preselectPhrase` works in three steps:

1. **Inside the track.** Keep the beats that satisfy `0 <= b <= duration`. The set is usable when at least 2 remain and the stored order is strictly increasing. (The API guarantees the order; a list that is not strictly increasing is treated as unusable.)
2. **Loop point.** With usable beats and at least one loop point, snap the first loop point's start and end each to the nearest usable beat (a tie goes to the earlier beat). If `end - start >= 0.08`, return it with source `"loop-point"`. Otherwise go to step 3.
3. **Eight beats.** With usable beats, return from the first beat to the beat 8 beats later, or the last beat when fewer follow, if that span is at least 0.08 s (source `"beats"`).

If steps 2 and 3 do not apply, the fallback is `[0, min(2, duration)]` when `duration >= 0.08` (source `"start-of-lane"`), else `{selection: null, reason: "too-short"}`.

A loop point with no usable beats cannot be snapped, so it is treated as unusable. The pipeline always writes beats with loop points, so this case is only a safety net. Discarding beats outside the track lets a stem that is a little shorter than its beat map still preselect on beats, and it is what makes "ends on a Beat_Marker inside the track" hold for every generated duration (P28).

`phraseReducer` rules:

- **drag.** If `isClick` (pointer movement under 80 ms of audio time, before clamping), the model is unchanged and the host moves the Playhead instead (R4.15). Otherwise `dragSelection` gives the clamped range. If it is at least 80 ms, it replaces the selection and `lane`; if not, the model is unchanged and the note is `"too-short"` (R5.4). Because movement is measured before clamping, a drag that starts near a track edge and runs off it can pass the click test and then fail the 80 ms test; that case shows the message and keeps the old selection. This is the reading that makes R4.15 and R5.4 consistent.
- **nudge.** Left/Right is `move` by 10 ms; with Shift 100 ms; Alt moves only the start; Alt and Shift moves only the end (10 ms). If any part would leave `[0, duration]` or the length would fall below 80 ms, the model is unchanged and the note is `"outside-track"` or `"too-short"`, naming the rule.
- **bracket.** `[` sets the start and `]` the end at the Playhead, under the same two checks.
- **preselect.** Applied only when `selection` is null, so a user's selection is never replaced (R5.5).
- **cancel.** Escape or `pointercancel` during a drag leaves the model unchanged (R5.23).

After any accepted change the host calls `table.setPhrase({kind, start, end})`, which cancels and restarts the pad render. The existing 250 ms debounce in the engine applies to re-renders from lock or tempo changes, and a direct `setPhrase` renders at once. R5.12 allows up to 250 ms.

**Keyboard.** A `LaneSurface` is focusable with `role="group"` and an accessible name that states the lane and the selection. The key set above works on it while the selection is on that lane. One addition: pressing `Enter` on a lane that does not hold the selection moves the current selection onto that lane (clamped to that lane's duration). Without it a keyboard-only user could only ever chop the lane that was preselected. This is not in the criteria; it is recorded as **gap G-2** and costs one `preselect`-like event.

**Pads** (`Pads.tsx`, `lib/padsView.ts`):

- 4 x 2 grid. Each pad is a `<button>` with the key letter as text and an accessible name like "Pad A, slice 1 of 8, voice". A mini waveform (SVG polyline from `peaksOf` of the slice, 32 buckets) in the source lane's glow token. A pad is never `disabled` for lack of a selection; while its slice renders it shows `data-state="loading"` and stays enabled (R5.16).
- On `pointerdown` (click or touch) or its key: a `data-flash` attribute is set in the same event turn and cleared after `--dur-flash`; the engine's `playPad` starts the slice in the same turn. Under reduced motion the flash is an opacity fade of at most 200 ms.
- If `playPad` returns `{ok: false, reason}`, the component shows "That pad is not ready: still rendering." or "...: the stem is unavailable." in a `role="status"` line within 100 ms, plays nothing, and leaves the phrase and other pads unchanged.
- Key handling stays as in `Pads.tsx` today: auto-repeat ignored, text fields keep their keys, Enter and Space on a focused pad. The window key listener stays on whenever the table is ready, whether or not pads are mapped, so a key before mapping produces the not-ready message and not silence.
- Each pad is at least 44 x 44 px; 8 pads fit in 4 columns at 360 px.

**Step grid** (`audio/playhead.ts`, `StepGrid.tsx`):

```ts
// audio/playhead.ts
export function stepColumn(positionSeconds: number, tempo: number): number;     // floor(position * tempo / 60 * 4) mod 16, in 0..15
export function playheadFraction(positionSeconds: number, durationSeconds: number): number;  // clamped to 0..1, 0 for a bad duration
```

`stepColumn` never returns a negative zero or a value outside 0..15 for any non-negative position and any tempo from 60 to 180. The grid shows exactly one highlighted column while playing, none while stopped. Beat groups of four are separate `<div role="group" aria-label="Beat 1">` blocks with a gap, each carrying the beat number as text. Cells are `<button role="checkbox" aria-checked>` with a name like "Kick, step 5, off", a check mark glyph for on, and arrow-key roving focus (edges leave the focus where it is). Each cell is at least 44 x 44 px; at 360 px the grid scrolls inside its own box. The drum voices, 16 steps per Bar and the toggle-takes-effect-next-pass rule (R6.9, R6.10) are unchanged, since the Sequence already reads the pattern through a getter.

**Level helpers** (`audio/level.ts`, pure): `peakOf(samples)`, `sliceLevels(data: readonly (readonly Float32Array[])[]): number[]`, `spanPeak(channels, sampleRate, start, end)`. They serve the silent-render guard, the lane-eligibility rule I-1, the pad waveforms and the test that asserts a rendered pad has peak above 0.001.

### Export sheet as an overlay (R7)

**Routing.** `parseHash` is unchanged: `#/record/:id/export` is still the sheet's address. `App` keeps a ref `base` holding the last non-export route. When the route is `export`, `App` renders the base screen (the Seance_Table if the sheet was opened from it and the id matches, else the Turntable for that id) with the same React key as before, so it stays mounted, and renders `<ExportSheet>` over it. Opening the address cold has no base, so the Turntable shows behind the sheet with no session. Closing sets the hash back to the base route. The "Leave an offering" controls on the Turntable and the Transport_Bar are links to `exportHash(id)` that also record themselves in `lib/overlay.ts` (`opener`), so that closing returns focus to the opener, or to the screen's `<h1>` when the opener is gone (R7.2).

**Dialog.** `ExportSheetView` renders `<dialog aria-labelledby>`. On mount it calls `showModal()`, and the browser makes the rest of the document inert and traps Tab. The dialog's `cancel` event is handled: if the US-use confirmation is showing, the handler calls `preventDefault()` and dismisses only the confirmation (R7.4); otherwise the sheet closes. A static render uses the `open` attribute, so the existing static-render tests and the accessibility scan can read it. The slide uses a CSS transform over `--dur-sheet` (450 ms, inside 600 ms); under reduced motion it is a fade of `--dur-fade`.

**Rows and progress.** `exportOffer` is unchanged (P21) and still lists only `wav` stems, so withheld stems never appear (R7.5, R7.11). Each row is a labelled checkbox with the kind name, duration (`m:ss`) and size (`bytes` formatted as KB or MB). The API does not carry a duration, so `lib/exportSheet.ts` gains a pure `wavSeconds(bytes)`: `(bytes - 44) / (48000 * 3)`, the size of the pipeline's 48 kHz, 24-bit, mono WAV (audio standards), shown as `m:ss`. It is exact for pipeline output and is the only duration source that needs no extra request or API field. If the table's decoded buffer for the stem is available it wins. `runExport` gains an `onProgress(fileId, fraction)` callback fed by a streaming read of the response body (`Content-Length` known, else indeterminate). The sheet shows "n of m", a percentage per file at least once a second, and announces each finished file through the announcer. Closing the sheet mid-export does not abort the run: `runExport` is started from a module-level controller (`lib/exportRun.ts`), not from the sheet's lifecycle, so reopening shows the same progress (R7.8). Downloads, file names (P22), the provenance request, refusals and the US confirmation text are unchanged (R7.9).

**Width.** At most 560 px at 768 px and wider; full width at 360 px; every control at least 44 x 44 px.

### Announcements and accessibility (R8)

`lib/announce.ts` is a pure reducer: `announce(state, message) → state` with a sequence number, and `shouldSpeak(prev, next)`, so a message is spoken once per change. `components/Announcer.tsx` mounts one `role="status" aria-live="polite"` region at the root. Events that call it: playback start, pause and stop; a not-ready pad; a refused selection; an export file finishing or failing. Every control gets an accessible name through a `label` prop that components must pass; names state the lane or record wherever the role repeats ("Solo voice", "Mute piano", "Volume, voice"). Toggles use `aria-pressed`, rows use `aria-checked`, and the state attribute updates in the same render as the state.

The a11y scan (`tests/app/a11y/scan.ts`) is a small tokenizer for the well-formed markup React's `renderToStaticMarkup` produces. It does not add a dependency. It resolves `aria-label`, `aria-labelledby` (by id), `<label for>`, wrapped labels, `alt`, `title` and text content, and fails on: a button, link, input, select or `role=slider|checkbox|switch|button` with no name; a toggle, chip or checkbox row with neither `aria-pressed` nor `aria-checked` (nor a native checkbox); a `dialog` or `role=dialog` with no name.

### Worker and API changes (R9, R10)

**`src/catalog/listing.ts` (pure, new function).**

```ts
export function withheldListing(rows: readonly StemRow[]): { kind: string }[];
```

It keeps rows with `status === "withheld"` and a kind that is `voice`, `band` or `instrument-*`; drops any kind that also has a `published` row; lists each kind once; orders `voice`, `band`, then instruments in row order (rows arrive in `r2_key` order from `loadSideStems`). It returns objects with the single field `kind`, and reads no other field of the row. A row with another status or an invalid kind is skipped, and the record is still returned (R9.5).

**`src/worker/routes/tempo.ts` (extended).**

```ts
export function beatsOf(json: string | null): number[] | null;          // 2..20000 finite numbers >= 0, strictly increasing
export function loopPointsOf(json: string | null): { startSec: number; endSec: number }[] | null;  // 1..16 pairs, finite, >= 0, end > start
export async function loadStemMarks(db: SqlPort, sideId: string):
  Promise<Map<string, { bpm?: number; beats?: number[]; loopPoints?: { startSec: number; endSec: number }[] }>>;
```

`loadStemMarks` selects `kind, format, tempo_map_json, loop_points_json` for the side's published stems, parses each column on its own, and omits whatever fails, so a bad `beats` never hides a good `loopPoints`, a good `bpm`, or another stem (R10.5). `medianBpmOf` and `loadStemTempos` stay exported and tested; the record route switches to `loadStemMarks`, whose `bpm` equals what `loadStemTempos` returned.

**`src/worker/routes/api.ts`.** Inside `if (page.value.status === "cleared")`: `body.stems` entries gain `beats` and `loopPoints` when present; after the stems are built, `const withheld = withheldListing(stems); if (withheld.length > 0) body.withheld = withheld;`. The key is absent when the list is empty, and no other branch sets it, so arriving, locked and refused answers are byte-for-byte as before (R9.6, R9.7, R10.6). The audio route is not touched, so a withheld stem is refused as before (R9.9).

**`src/catalog/types.ts`.** Type-only: `RecordResponse.stems[]` gains `beats?: number[]` and `loopPoints?: {startSec: number; endSec: number}[]`; `RecordResponse` gains `withheld?: { kind: string }[]`.

**`src/app/api/types.ts` and `client.ts`.**

```ts
export interface LoopPoint { startSec: number; endSec: number }
export interface StemInfo { /* existing */ beats?: number[]; loopPoints?: LoopPoint[]; }
export interface WithheldStem { kind: string }
export interface RecordDetail { /* existing */ withheld?: WithheldStem[]; }
```

`parseStem` reads `beats` and `loopPoints` as optional; when present they must meet the Worker's validity rules or the whole record fails with `shape` (R10.7). `parseRecordDetail` reads `withheld` as optional; each entry must be an object whose only own key is `kind` and whose kind passes `ribbonLabel(kind) !== null`; anything else is a `shape` error (R9.11). `tempoBpm` stays lenient as before.

## Data Models

```ts
// Wire (Worker to App)
interface StemInfo    { kind: string; format: string; bytes: number; url: string;
                        tempoBpm?: number; beats?: number[]; loopPoints?: LoopPoint[] }
interface LoopPoint   { startSec: number; endSec: number }
interface WithheldStem { kind: string }                       // exactly one field
interface RecordDetail { /* ListItem + sleeve, credit, archiveCredit, bio?, stems?, rights? */
                         withheld?: WithheldStem[] }          // cleared records only, never empty

// Engine
interface Track { kind: string; label: string; sources: StemSource[]; tempoBpm: number | null;
                  beats?: number[]; loopPoints?: LoopPoint[] }
interface TableState { /* existing */ loop: boolean; masterVolume: number;
                       laneVolume: Record<string, number>; lastPad: PadResult | null }
type PadResult = { ok: true } | { ok: false; reason: "rendering" | "unavailable" }
interface PadMeter { plays: number; lastIndex: number; lastBufferPeak: number; lastOutputPeak: number }

// UI
type ChipState   = { crate: string | null; stems: StemChip[] }
type LaneModel   = StemLane | WithheldLane | ReferenceLane
interface NowPlaying { owner: "preview" | "turntable" | null; recordId: string | null;
                       title: string; state: "playing" | "paused" }
```

Nothing is stored: the app persists nothing. The spirits cache and the export controller live in module memory for the visit.

**Test hooks as data attributes.** `data-phrase-start` and `data-phrase-end` on the selection region, `data-state="ready|loading"` on each pad, `data-flash` on a pad during its flash, `data-lane` and `data-kind` on lanes. These are read by the browser check (R11) and the component tests; they carry no secrets and are not development-only.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**Numbering.** P28 to P33 are the numbers the requirements fix (P1 to P27 belong to the rights-gate, catalog-api, record-shop and pipeline specs). Test files are `P<N>-<slug>.property.test.ts`; app properties live under `tests/app/` with generators in `tests/app/generators.ts`; P30 lives under `tests/worker/`. Each test title starts with its P-ID and runs at least 100 cases.

**Reflection.** Of the criteria the prework marked as properties, these were merged or dropped. R5.1, R5.3, R5.4, R5.10, R5.11, R5.12 and R5.23 all describe one reducer (`phraseReducer`) plus the slice function, so they are one property (P29). R5.6 to R5.9 all describe `preselectPhrase`, one property (P28). R9.1 to R9.4, R9.7, R9.8 and R9.9 describe the withheld listing and the audio refusal, one property (P30). R2.3 to R2.6 and R2.22 describe the chip matcher, one property (P33). R4.20 is covered by the lanes properties in the testing strategy. R1.5 is P32. R6.2 and R6.5 are P31. R7.5, R7.9 and R7.11 are the existing P21 and P22 and add no new property.

### Property 1: P28 - The preselected phrase lies on beat markers and inside the track

*For any* tempo map (including none and including markers past the end of the track), *any* loop points (valid, off the markers, past the duration, or none) and *any* track duration from 0.1 to 600 seconds, `preselectPhrase` returns either no selection (only when the duration is under 80 ms) or a selection where: `0 <= start`, `end <= duration`, `end - start >= 0.08`; and when at least 2 beat markers lie inside `[0, duration]`, both `start` and `end` are among those markers. When fewer than 2 markers lie inside the track, the result is the fallback `[0, min(2, duration)]`, which satisfies the first three conditions. The loop-point branch snaps each end to the nearest marker, and the 8-beat branch ends at most 8 markers after the first or at the last marker.

**Validates: Requirements 5.6, 5.7, 5.8, 5.9**

Module API tested: `preselectPhrase` (`audio/phrase.ts`). File: `tests/app/P28-preselected-phrase-on-beats.property.test.ts`. Reading note: R5.8 and the requirements' wording of P28 say "starts and ends on Beat_Markers" without covering a map whose markers are all past the end of the track. This design drops markers outside the track first (see gap G-3), so the on-marker clause is conditional on 2 or more markers inside the track.

### Property 2: P29 - Every pad's slice stays within the selection after any drag

*For any* track duration, *any* starting selection (or none), and *any* sequence of drag, nudge, bracket and cancel events, including drags that start or end outside the track and run in either direction: after each event, the selection is either unchanged from before the event or lies inside `[0, duration]` with length at least 80 ms; a drag whose clamped range is under 80 ms leaves the selection unchanged and sets the note `too-short`; a cancel leaves it unchanged; a click (pointer movement under 80 ms) leaves it unchanged. For every selection the reducer accepts, `sliceSelection` returns 8 slices, each inside the selection, contiguous, non-overlapping, and covering the selection exactly.

**Validates: Requirements 5.1, 5.3, 5.4, 5.10, 5.11, 5.12, 5.13, 5.23, 4.15**

Module API tested: `phraseReducer`, `dragSelection`, `isClick` (`audio/phrase.ts`), `sliceSelection` (`audio/chop.ts`). File: `tests/app/P29-pad-slices-within-selection.property.test.ts`.

### Property 3: P30 - A withheld stem never carries a URL or bytes in any response field

*For any* record with any mix of published and withheld stems (including a kind in both lists, a kind in several formats, stems with an invalid kind or a status other than `published` or `withheld`, and a record with only withheld stems), the record detail answer has these properties: its `withheld` list holds each withheld kind that has no published stem exactly once, each as an object whose only key is `kind`, ordered `voice`, `band`, then instruments in catalog order; the `withheld` field is absent when that list would be empty; the JSON text of the `withheld` list, and every part of the answer that comes from a withheld row, contains no `url`, `/audio/`, `bytes`, `format`, `beats`, `loopPoints` or `tempoBpm` key and no checksum; and a request to the Audio_Route for each withheld kind returns the same response as a request for an unknown record.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 10.6**

Module API tested: the Worker `GET /api/records/:id` and `GET /audio/:id/:kind` through `tests/worker/harness.ts` and `shop.ts`, with rows seeded into the local D1 and R2 test bindings. File: `tests/worker/P30-withheld-listing-has-no-url.property.test.ts`. The pure `withheldListing` also gets a model-based property in `tests/catalog/` against a brute-force oracle, so a Worker-harness failure can be told from a logic failure.

### Property 4: P31 - The step-grid playhead column is always a valid step and advances with time

*For any* non-negative transport position (0 to 3600 seconds, non-integers included) and *any* whole Session_Tempo from 60 to 180, `stepColumn` returns a whole number from 0 to 15 equal to `floor(position * tempo / 60 * 4) mod 16`; and for positions `a <= b` that lie within the same Bar (`floor(a * tempo / 240) === floor(b * tempo / 240)`), `stepColumn(a) <= stepColumn(b)`.

**Validates: Requirements 6.2, 6.5**

Module API tested: `stepColumn` (`audio/playhead.ts`). File: `tests/app/P31-step-playhead-column.property.test.ts`.

### Property 5: P32 - A record's glow colours are distinct and stable

*For any* set of stem kinds drawn from `voice`, `band` and the fixed set of 8 instrument names, `glowToken` gives each kind a different token, and the same kind gets the same token on every call and in every order of the set. *For any* instrument name of 1 to 64 characters outside the fixed set, `glowToken` returns the same token on every call, the token is one of the 8 fallback tokens, it differs from the `voice` and `band` tokens, and no call throws.

**Validates: Requirements 1.3, 1.5**

Module API tested: `glowToken` (`lib/glow.ts`). File: `tests/app/P32-glow-colours-distinct-and-stable.property.test.ts`. The token names are what is distinct here; that the tokens' colours stay apart under colour-vision deficiency is the separate colour test on `tokens.css` (R1.3).

### Property 6: P33 - Stem filter chips match exactly the records that have the stem

*For any* list of records with any published kinds (including none, an unknown list, and withheld-only records, which carry no published kinds), the records the "has voice", "has band" and "instrumental" chips list are exactly those with a published stem the chip's rule names: `voice` needs `voice`; `band` needs `band`; `instrumental` needs an `instrument-*` kind, or a `band` kind with no `voice` kind. A record with an unknown or empty list matches no stem chip. *For any* combination of pressed chips, `listRecords` returns exactly the records that match the pressed crate chip (when one is pressed) and every pressed stem chip, in their original order. The same holds when the input list is a search result.

**Validates: Requirements 2.3, 2.4, 2.5, 2.6, 2.8, 2.22**

Module API tested: `matchesChips`, `listRecords` (`lib/chips.ts`). File: `tests/app/P33-stem-chips-match-published-stems.property.test.ts`.

## Error Handling

| Situation | Behaviour |
|---|---|
| A typeface file fails to load | The generic serif or sans from the stack shows, text stays visible, and no request goes to another origin (R1.17). |
| A record's crate has no pattern or colour, or its artist or year is missing | The sleeve uses the default pattern and `--crate-default`, sets only the text that exists, and shows no error (R1.18). |
| A record-detail request fails while the floor reads stems | That record gets no badges and no stem chip lists it. Other records are unaffected. The record-shop floor error messages and retry buttons for the crate and search lists stay (R2.18). |
| A Preview cannot be fetched or decoded | The sleeve shows "The preview could not be played." The mini player does not appear, other playback keeps running, and the button works again (R2.20). |
| A stem will not fetch or decode for the table | Its lane shows "unavailable" as today and the engine treats it as unavailable in the mix. No pad can use it (R4.22). |
| A stem has no beats or loop points | The preselection falls back to the first 2 seconds with a note that it is a starting selection. A track under 80 ms gets no selection and a note that it is too short (R5.9). |
| A drag is under 80 ms after clamping | The old selection stays and the message "The phrase must be at least 80 ms long." shows and is announced (R5.4). |
| A nudge or bracket would leave the track or go under 80 ms | The selection stays and a message names the rule (R5.11). |
| A pad is hit with no buffer | `playPad` returns a reason, no audio plays, and the component shows and announces "That pad is not ready: still rendering" or "...: the stem is unavailable" within 100 ms (R5.22). |
| The pad render returns only silence for a non-silent window | The render is repeated at rate 1 (silent-render guard). If that is silent too, the pads stay mapped and their flat mini waveforms show it. |
| The stretch node fails | The lane falls back to its buffer voice as today and shows "Not locked" (R4.22). |
| The export sheet is open and the user presses Escape with the US confirmation showing | Only the confirmation closes (R7.4). |
| The user closes the sheet during an export | Started downloads finish, delivered files stay, and reopening shows the same progress (R7.8). |
| The record detail has a malformed `withheld`, `beats` or `loopPoints` | `ApiError("shape")`, so the existing "could not be reached" state shows and no part of the answer is used (R9.11, R10.7). |
| The Worker finds unparseable or invalid `tempo_map_json` or `loop_points_json` | The invalid field is left out of that stem, and the rest of the record is returned (R10.5). |
| The Dev_Server is not on `localhost:5173` when the browser check runs | The check stops before opening any page, starts no server, and the task notes say so; the task stays open (R11.9). |
| A task would need to edit `src/rights/` or `tests/rights/`, deploy, use `--remote` or commit | The task stops, stays open, and its notes name the task and the criterion (R12.9). |

User-visible messages never include a status code, a stack, an id or a URL, as in record-shop.

## Testing Strategy

### Where property-based testing applies, and where it does not

PBT applies to the pure modules: `phrase.ts`, `playhead.ts`, `glow.ts`, `chips.ts`, `taptempo.ts`, `loop.ts`, `level.ts`, `sleeve.ts`, `countdown.ts`, `announce.ts`, `lanesOf`, `withheldListing`, `beatsOf` and `loopPointsOf`. The library is fast-check (already installed), with at least 100 runs per property and a comment above each test of the form `// Feature: shop-redesign, Property N: <text>`.

PBT does not apply to the visual system, layout, the focus trap, motion, or real audio output. Those use static-render example tests, CSS and token scans, and the browser check, because the same input always gives the same result and extra runs find nothing new.

### Property tests

- **P28 to P33** as above, in the named files.
- **Supporting property tests** (not numbered, so they do not collide with other specs): chips state (`pressChip` keeps crates exclusive, stems independent, All derived); `countdown` (parts recompose to the remaining time, zeros at or after the target); `taptempo` (evenly spaced taps give the rounded and clamped BPM; a gap over 2 s starts a new sequence); `loopBars` (at least 1, never shorter than the stem); `lanesOf` (one lane per kind, voice then band then instruments, a published kind never also greyed, the reference last); `announce` (one utterance per distinct change); `beatsOf` and `loopPointsOf` (accept exactly the lists meeting R10.3 and R10.4, and the stored list comes back verbatim); step-grid focus movement (never leaves the 5 by 16 grid); `sleeveSpec` (deterministic, pattern in range, unknown crate gives the default).
- **Unchanged:** P10, P13, P20, P21 and P22 run with their files untouched (R12.6).

### Example and component tests

- **Static render** tests (existing approach: `renderToStaticMarkup`) for the floor, turntable, table, pads, step grid, lanes (with a Greyed_Lane and the Reference_Lane), sleeves and the sheet (rendered with `open`). The old tests for `Ribbons`, `PhraseCard`, `Desk` and `TempoControl` are replaced with tests of the new components.
- **Engine** tests with the existing fakes in `tests/app/engine/table.test.ts`: loop restarts at boundaries; end-of-track stop; master and lane gain; `position()` and `seek()`; `playPad` returns a reason; the silent-render guard; the reference lane starts at the same context time and offset as the stems.
- **Pad render test (R5.21).** In `tests/app/engine/stretcher.test.ts`: (a) a sine source goes through the real `renderSliceData` at rate 1, which runs in Node because that path is typed-array work, and each of the 8 slices has peak above 0.001; (b) the stretch path runs with an injected offline-context stand-in that applies `frameRanges` and `cutSlices` to a pass-through render, and each slice has peak above 0.001; (c) a stand-in that returns zeros makes the guard re-render at rate 1, and a test that feeds a silent source asserts the check fails (so the test cannot pass on silence). The real worklet is covered by the browser check, not by Node.
- **Worker tests** in `tests/worker/api.test.ts`: `withheld` present for a cleared record with withheld stems; absent for arriving, locked and unknown; `beats` and `loopPoints` present only on published stems; an unparseable column omits only itself.
- **Client tests** in `tests/app/api/client.test.ts`: accepts absent fields; refuses a `withheld` entry with an extra key, an invalid kind, or non-list; refuses bad `beats` or `loopPoints`.
- **Scans:** colour literals (planted-string tests per rule), CSS spacing in multiples of 8 (borders and outlines exempt), reduced-motion block present, no `prefers-color-scheme: light`, no external font host in built CSS, tokens' contrast and colour-vision tests, the purity list, and the existing bundle and license checks (the license check now prints both typefaces as "SIL Open Font License").
- **Accessibility scan** (`tests/app/a11y/`) as described under Announcements and accessibility.

### Browser check (R11)

`scripts/browser-check.ts` (tsx; typechecked under `tsconfig.cli.json`) drives the machine's installed Edge through `playwright-core` (Apache-2.0, a new dev dependency; `channel: "msedge"` means no browser download). It needs no second server: it first requests `http://localhost:5173/` and stops with a notice if that fails. A route handler aborts any request whose origin is not `localhost:5173` and counts it. It:

1. opens the floor, a cleared record's turntable, its table and its export sheet at 1280 x 800, 768 x 1024 and 360 x 780, saves `.kiro/specs/shop-redesign/checks/<screen>-<w>x<h>.png` (12 files), and prints `scrollWidth`, `clientWidth` and pass or fail for each;
2. at 1280 x 800 on the turntable, prints whether "Summon the spirits", "Leave an offering" and the clean / with-dust switch are fully inside the viewport at scroll 0;
3. on `columbia-14093-d-down-home-blues`, reads `data-phrase-start` and `data-phrase-end` and the pad `data-state` values before any input (R11.6), then hits each pad once by click and once by key, measuring the time to `data-flash` and the `padMeter()` peaks (R11.5);
4. drags across a lane's waveform for more than 80 ms of audio time and confirms the selection equals the drag within 10 ms (R11.7);
5. confirms a Greyed_Lane with the text "didn't separate cleanly yet" and no waveform for each `withheld` kind (R11.8). Down-home-blues has three (band, cornet, tuba), so a record to test it exists in the Dev_Server's catalog, provided its stems are in the local R2;
6. prints the results, which the task copies into the task notes by file tool. The script writes only the screenshots. The probe in the pads section is a second mode of the same script (`--probe`), and it writes nothing.

If a check cannot run or fails, the notes say which one and why, and the task stays open (R11.10).

### Commands

All commands run in PowerShell 7: `npx vitest --run <path>`, `npm run typecheck`, `npm run check:bundle`, `npm run check:licenses`, `npx tsx scripts/browser-check.ts`. No script uses bash syntax, no command passes `--remote`, and there is no deploy or commit.

## Gaps and open items

The workflow says to offer a return to requirements when the design finds a gap. None blocks the design, and each has a stated default so work can continue. They can be settled by editing `requirements.md` or by accepting the default.

| ID | Gap | Default in this design |
|---|---|---|
| G-1 | R5.5 picks "the first ready Lane whose stem has marks". On down-home-blues that is `voice`, which may be silent in the preselected span, and R5.19 needs audible pads on that record. | Implemented only if the probe confirms H1: a lane is eligible when the preselected span has peak above 0.001 in its buffer. Otherwise R5.5 stays literal. |
| G-2 | R5.10 gives no keyboard way to put the selection on a lane that does not hold it. | `Enter` on a focused lane moves the current selection onto that lane. |
| G-3 | R5.7 defines usable beats as all inside the track; P28's text says starts and ends are on markers without covering a map with markers past the end. | Markers outside `[0, duration]` are dropped first; the on-marker clause holds when 2 or more remain inside. |
| G-4 | R2.7 and R2.2 need each record's stems, but the list routes carry none and R9.12 and R10.8 forbid changing them. | One detail request per cleared record through a small cache, 4 at a time (D-10). A stem summary on the list routes would be cheaper and is out of scope. |
| G-5 | R7.5 needs a duration per export row, and the API carries none. | Derive it from the WAV size with the pipeline's fixed format (`wavSeconds`). |
| G-6 | R4.15 (click under 80 ms moves the Playhead) and R5.4 (drag under 80 ms shows a message) both describe a short pointer gesture. | Click is judged on unclamped pointer movement; the message shows when the clamped range is under 80 ms after a movement that was not a click. |


## Look v2: "shellac and ectoplasm"

The owner approved a new visual direction on November 23, 2026. The reference is `.kiro/specs/shop-redesign/look-v2/` (README.md and four mockups). It is a visual reference only: nothing is imported from it and none of its runtime is copied. Look v2 changes how every screen looks and how a few screens are laid out. It changes no rights decision, no refusal, no provenance text, and nothing about what the export sheet downloads. `src/rights/` and `tests/rights/` are untouched. The steering file `.kiro/steering/design-language.md` holds the tokens, type and motifs.

### What changes

| Area | Decision |
|---|---|
| Tokens | Same names where they existed, new values (`--amber` is now brass `#E2BE76`, `--ink` shellac `#0E0B09`). New tokens for lines (`--line-control` keeps input edges at 3:1), muted text steps, oxblood seals, the withheld spirit, the piano roll and the textures (`--tx-grooves`, `--tx-sheen`, `--tx-paper`, `--tx-ecto`, `--tx-lamp`, `--tx-hatch`, `--tx-bakelite`, `--tx-roll`). Every gradient lives in `tokens.css`, so the colour-literal test still holds. |
| Glow colours | Voice, band, cornet, piano and guitar are the approved values. Banjo, tuba, clarinet, violin and bass saxophone were chosen by a search over lightness and hue for the largest minimum distance under all three colour-vision simulations (every one of the 45 pairs is 11.3 or more; the test floor is 10). Bass saxophone is close to `--glow-reference`, which is outside the test; both are labelled in text. |
| Type | Bodoni Moda (display, italic for names), Big Shoulders Display 600 and 800 (labels), Atkinson Hyperlegible (body), IBM Plex Mono 500 (numbers). All SIL OFL, from `@fontsource-variable/bodoni-moda`, `@fontsource/big-shoulders-display`, `@fontsource/atkinson-hyperlegible` and `@fontsource/ibm-plex-mono`. Fraunces is removed (nothing else used it). `check-licenses.ts` reads each package's LICENSE file. |
| Drawn label | New `components/RecordLabel.tsx`: crate colour, brass ring, and only catalogue number, title and artist. The catalogue number comes through `catalogNumberOnly(number, label)`, which drops the label company's name. Lettering scales with container query units. |
| Sleeve | `Sleeve.tsx` is a paper square with a hole that shows the label and the record peeking out. A sealed sleeve shows an oxblood seal with the date. |
| Shop floor | Header (wordmark with record mark, nav, search), hero with a Tonight card and a big 78, the countdown band with sealed sleeves, crate tabs and spirit filters, the shelf, and a "Why it's free" strip with the gate's rule text. |
| Record page | Plinth with a slowly spinning record and a brass tone arm; kicker, title, artist and personnel lines; Summon and offering; player; Spirits waiting; "Why it's free" card; details card. |
| Séance table | Brass plate transport (sticky), glowing lanes, greyed hatched withheld lanes, bakelite pads, the piano roll, and the phone layout with a Pads / Drum roll switch. |
| Export sheet | Same behaviour, restyled with the plate gradient, pill buttons and the new line tokens. |

### Data decisions

- **Featured record.** `src/app/lib/featured.ts` holds `FEATURED_SIDE_IDS`, a short curated list that starts with `columbia-14093-d-down-home-blues`. `pickFeatured` takes the first curated id that is on the floor and cleared. Otherwise it takes the first cleared record, in floor order, whose published kinds include `voice`; records whose stems are not yet known are requested one at a time through the spirits store, so the pick never guesses.
- **Countdown.** The target is the earliest arriving record's free-on date at 12:00 UTC (`nextUnlockMs` in `countdown.ts`). That is the rights gate's own rule: `usWideDate` subtracts 12 hours from a UTC time, so a date has begun in every US time zone at 12:00 UTC, and the unlock job runs then. No date is hard-coded. The app does not import `src/rights`; the rule is stated in the function's comment and tested.
- **Sealed sleeves.** The first four arriving records from `/api/arrivals`, then "and N more".
- **Spirit tags.** Published stem kinds from `GET /api/records/:id` through the existing spirits store. The hero reads the featured record's own detail.
- **Why it's free.** The Worker already sends `evidence` and `rights` in the record detail. The client now reads `evidence` tolerantly (a malformed block is dropped and never fails the record). `lib/whyFree.ts` lays out one block per side: the gate's own rule text (a copy of `RULE_TEXT` in `src/catalog/provenance.ts`, with a test that fails if the two drift), the stored evidence quotes and kinds (two per block, with "N more in the provenance file"), the stored notes, the composers, and the gate's own reason line. The two free-on dates come from that reason line and are shown only when it has the exact "recording free on D, song free on D" form. No per-record prose is written anywhere.
- **Withheld stems.** The lane or pill shows the stem's name and one fixed sentence ("didn't come through cleanly"). The owner's review notes are never read by the app.

### Layout and behaviour notes

- The drum roll reuses the step grid's DOM and behaviour (arrow-key roving focus, checkbox roles, the moving column). Cells are 44 px tall everywhere. They are 44 px wide below 1024 px and about 30 px wide at 1024 px and up, where the 16 steps share the card (above the 24 px WCAG 2.2 floor). `check:browser` now asserts exactly that.
- The pads, transport, lane controls, phrase selection, keyboard map and engine are unchanged. New in the transport: a "Back to the start" button (calls `seek(0)`). New on the roll: "Clear the roll".
- Reduced motion: the record spin, the hero glow, the lamp flicker, the dust and the pad's lit state are off or become a plain fade (`base.css` and each stylesheet's reduced-motion block).
- The turntable no longer fits Summon, the offering and the waveform in one 1280 x 800 view with the title at its new size; they still do (the check passes), because the title block stays above 400 px.

### Things the mockups show that the app does not

- Per-record prose in the Tonight card and the "Why it's free" card (replaced by stored evidence and rule text, as above).
- "Hear the original" as a pill on the phone lanes: the original stays a normal lane named "original", muted by default, as before.
- The tuba lane note that names what "came back" instead (a review note); replaced by the fixed sentence.
- Search placeholder "artist, title, instrument": search matches artist, title and style, so the placeholder says that.
