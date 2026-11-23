# Shop redesign notes

## Pads root cause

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

**Task 4.10: fixes made**

- **Silent-render guard** (`renderOnce`, `src/app/engine/tableCore.ts`): when the source window has a peak above 0.001 and every rendered slice has a peak at or below 0.001, it renders again at rate 1 (the same path the existing `catch` takes). It acts only when the active rate is not already 1. This answers H2 as a safeguard, not as a finding; the probe showed lock-rate slices loud.
- **Not-ready reason** (R5.22): `playPad` already returns `PadResult` (task 4.8). `Pads.tsx` now shows the reason in a `role="status"` paragraph in the same event turn as the press: "That pad is not ready: still rendering." or "...: the stem is unavailable.", plus "...: pick a phrase first." before any phrase exists. The status role is the announcement. `Desk.tsx` passes `mapped={ready}`, so the pads are enabled and the key listener is on whenever the table is ready, not only once slices exist (this is the H4 fix).
- **Resume before the first pad**: when `ctx.state` is not `running`, `playPad` waits for `room.resumed()` before starting the source, and returns `{ ok: true }` at once.
- **Preselection** (R5.5): `Table` in `SeanceTable.tsx` calls `preselectPhrase` on the first ready lane with marks (else the first ready lane) at open and when a lane becomes ready, and sets the phrase only when none exists. It never replaces a user's selection. One consequence: `setPhrase` calls the engine's `prime()` without a gesture, so the audio context is created (suspended) on open. Nothing plays.
- Evidence: `npm run typecheck` clean; `npx vitest --run tests/app` 51 files, 459 tests passed. No new tests here; the lanes and engine tests are task 4.9 and the Pads UI tests come with 10.x.

**I-1 was not implemented.** H1 was not confirmed, so R5.5 stays literal and there is no lane eligibility.

**Preselection span for down-home-blues (measured from `pipeline/work/columbia-14093-d-down-home-blues/state.json` and `voice.wav`)**

- Loop points: 1.107 to 9.197 s, 3.054 to 11.483 s, 4.986 to 13.461 s. Both ends of the first one are exact beats, so `preselectPhrase` returns 1.107 to 9.197 s (source `loop-point`, 8.090 s).
- The voice stem's peak per second is 0.00005 to 0.00017 for seconds 0 to 9, then 0.055 in second 10. Over the preselected span the voice peak is 0.00017, far below 0.001.
- **The first loop point lands in the voice's silent opening.** On this record the preselected phrase is the voice lane's silent span, so the pads would cut eight silent slices. The silent-render guard does not help, since the source window itself is silent. The second and third loop points have voice peaks of 0.173 and 0.444.

**G-1 was reopened as an open question for the owner.** Should preselection skip a lane, or a loop point, whose span is silent?

## G-1: resolved by owner decision "skip silent loop points" (task 13.2)

The owner chose to skip silent loop points. Silent lanes are not skipped (I-1 is not implemented).

**What was implemented**

- `preselectPhrase(marks, duration, isAudible?)` in `src/app/audio/phrase.ts` takes an optional pure predicate. With the predicate, it tries the loop points in order and takes the first snapped span (at least 80 ms long) that is audible. If none is audible, the existing 8-beat span applies (even if silent), then start-of-lane. Without the predicate, it behaves exactly as before (first loop point only), so P28 and the existing callers are unchanged.
- `usePhrase` supplies the predicate from the lane's decoded buffer (`table.getBuffers().get(kind)`): `spanPeak(channels, sampleRate, start, end) > 0.001` (`AUDIBLE_PEAK`).
- `startLane` (`usePhrase.ts`) now follows Lane order strictly. It returns the first lane with marks, excluding the Reference lane (`original`). If that lane is still loading, it returns `wait`, even if a later marked lane is already ready. It moves to the next marked lane only when the first one is `unavailable` or `failed`. If no marked lane is usable, it falls back to the first ready lane. `SeanceTable.tsx` has no second preselection path: `Table` only calls `usePhrase`.
- New tests: four `it`s in `tests/app/audio/phrase.test.ts` (skips a silent first loop point, uses the first audible one, all silent falls to the 8-beat span, no predicate gives the old behaviour), and a "startLane lane order" block in `tests/app/screens/pads.test.ts`. P28 and P29 were not edited.

**First audible loop point on down-home-blues: the second one, 3.054 to 11.483 s** (voice span peak 0.173; the first, 1.107 to 9.197 s, peaks at 0.00017). Measured in the browser (`results.json` `data.preselection`, 3 runs) and from `voice.wav`.

**The decision does not make the pads audible on this record.** The span-level rule passes a span whose tail is loud, but the pads cut it into 8 equal slices. Per-slice voice peaks from `voice.wav` are:

| Loop point | Slice peaks (pads A to ;) |
|---|---|
| 1: 1.107–9.197 | 0.0001, 0.0002, 0.0001, 0.0002, 0.0001, 0.0001, 0.0001, 0.0001 |
| 2: 3.054–11.483 (chosen) | 0.0001, 0.0002, 0.0001, 0.0001, 0.0001, 0.0001, 0.0001, **0.1731** |
| 3: 4.986–13.461 | 0.0002, 0.0001, 0.0001, 0.0001, 0.0001, **0.1438**, **0.2286**, **0.4438** |
| 8-beat span: 0.124–4.044 | all 0.0001 to 0.0002 |

Every loop point on the voice lane starts inside the silent opening (seconds 0 to 9). I briefly tried a stricter predicate (every slice above 0.001). With it, all three loop points counted as silent, so preselection fell to the silent 8-beat span and 16 of 16 hits failed. I reverted to the owner's span rule.

**G-1b: resolved by the owner decision below ("G-1b: resolved"). The "skip silent loop points" rule above is superseded.** Original question: under any loop-point rule, the 16 pad hits cannot all pass on this record. The options that would make them pass are outside this decision: skip a silent lane (I-1, which would pick piano), or let preselection start somewhere other than a loop point or the first beats (for example, the first audible 8-beat span).

## G-1b: resolved (owner decision, task 13.2)

Preselection no longer uses loop points on the audible-aware path.

- `preselectAcross(lanes)` in `src/app/audio/phrase.ts` (pure). Lanes come in Lane order (Reference lane left out). Per lane, it scans the usable beat markers and takes the first 8-beat window (start at beat i, end at beat i+8, both on beat markers, at least 80 ms) in which every one of the 8 pad slices (`sliceSelection`) has a peak above 0.001. If a lane has none, the next lane is tried. A lane still loading before the winner gives `"wait"`; unavailable or failed lanes are skipped.
- Fallback when no lane qualifies: the loudest 8-beat window of the first usable lane. Loudest = highest minimum slice peak, then highest sum of slice peaks, then the earliest window. A lane with fewer than 9 beats falls back to `preselectPhrase`.
- `preselectPhrase(marks, duration)` lost its predicate and is back to the blind rule (P28, P29 untouched). `usePhrase` builds the lanes (peak = `spanPeak` over the decoded buffer) and calls `preselectAcross` once. With no marked lane at all it uses `startLane` plus `preselectPhrase`.
- Tests: the 4 skip-silent-loop-point tests in `tests/app/audio/phrase.test.ts` were replaced by a `preselectAcross` block (6 tests). The `startLane` tests in `pads.test.ts` still apply.
- **P34 (new): `tests/app/P34-preselect-audible-window.property.test.ts`**, fast-check, 200/100/100 runs. (1) Whenever any 8-beat window on the lane has all 8 slices audible, the pick has every slice audible, both ends on beat markers, inside the track, exactly 8 beats long, is the first such window, and is deterministic. (2) A later lane is used only when the earlier lane has no audible window. (3) When no window qualifies, the pick is the loudest window (min slice peak, then sum, then earliest).
- Result on down-home-blues: voice, 14.873 to 19.000 s; slice peaks 0.345, 0.531, 0.466, 0.434, 0.468, 0.405, 0.276, 0.203 (all above 0.001).

## Step grid layout (owner decision B)

- At 1024 px and wider the step grid has its own full-width row under the readout and pads (`.st-grid-card` spans both columns). Readout and pads share the row above; pads are one row of 8. The bottom area is no longer clipped (the old 45dvh max-height is gone). To keep room for lanes, desktop cards use tighter padding, the "Steps" heading sits in the empty corner above the voice names, and the title and record line share a line. At 1280x800 the lanes area shows about 100 px (the top of one lane) and scrolls inside.
- 560 to 1023 px: two row blocks of 8 steps (steps 1-8, 9-16), each with the voice names on its left. Beat groups of four keep `role=group aria-label="Beat N"`.
- **Under 560 px: one row block per beat (4 steps).** 8 cells of 44 px are 352 px, which does not fit a 360 px screen even with zero margin (the content box is 328 px). So there is no way to do two rows of 8 at 360 with 44 px cells. Each beat block carries its own voice-name column (88 px) plus 4 cells. Nothing scrolls sideways.
- DOM: `.sg > .sg-half x2 > .sg-beat x2 > (.sg-labels, .sg-body)`. The 80 cells, names ("Kick, step 5, off"), roving focus and the single highlighted column (set by step number across all blocks) are unchanged. New test pins the two row blocks.

## Guard rails

- **Licences (owner decision C):** `@img/sharp-win32-x64` and `@img/sharp-wasm32` (Apache-2.0 AND LGPL-3.0-or-later, the latter also MIT) are ACCEPTED by the owner: dev-time tooling via miniflare, never in the bundle. `scripts/check-licenses.ts` now prints "accepted by owner: dev-time tooling via miniflare, not in the bundle" for them.

### Task 14.1: final guard-rail review

**R12.1: rights code untouched.** Both commands printed nothing:

```
> git status --short src/rights tests/rights
(empty)
> git diff --stat -- src/rights tests/rights
(empty)
```

**R12.3: no commit.** No start hash was recorded in these notes. Current HEAD is `aca3eee79f91a24e1062897474532505419ef226` ("pipeline: full local run, content screen fix, run summary", dated 2026-11-22, before this spec's work). `git status --short` shows every change of this spec uncommitted.

**R12.2: no deploy, no remote.** No `cf deploy` and no `--remote` appears in `package.json`, `scripts/`, `src/` (outside the existing catalog CLI flag parser, which this spec did not change), `.github/` or `cloudflare.config.ts`. The one `--remote-debugging-port` hit is the Edge flag in `scripts/probe-pads.ts`. Past command history can't be re-read; this is the evidence that remains in the tree.

**Wrangler:** no file named `wrangler*` outside `node_modules` and `.venv`.

**R12.4: scripts.** All 12 npm scripts are plain `vite`, `tsx`, `vitest`, `cf` and `tsc` calls. The `typecheck` script chains with `&&`, which PowerShell 7 supports. No `export`, no `VAR=value` prefix, no `rm` or `cp`.

**R12.6, R12.7: final run.**

| Command | Result |
|---|---|
| `npm test` | 111 files, 1212 tests passed |
| `npm run typecheck` | exit 0 |
| `npm run build` | exit 0 |
| `npm run check:bundle` | ok: no dev-only strings (`__GRAMOPHANTOM_DEV_ONLY__` not found in production files); Tone and the stretcher load on demand |
| `npm run check:licenses` | exit 0; lists `@fontsource-variable/fraunces` and `@fontsource/atkinson-hyperlegible` as SIL Open Font License; the two `@img/sharp-*` exceptions are the owner-accepted ones above |

P10, P12, P13, P20, P21 and P22 (`tests/app/P10-*`, `P13-*`, `P20-*`, `P21-*`, `P22-*` and `tests/catalog/P12-*`): `git diff` and `git status` show no change, and the 6 files (10 tests) pass.

**R12.8: slur, photo and logo review: PASS.** Files reviewed: all 129 added or changed text files in `git status --short` (`.ts`, `.tsx`, `.css`, `.md`, `.json`, `.sql`, `.html`; `package-lock.json` and `checks/results.json` excluded). I extracted every word of 4 or more letters from them and removed the words already in the committed tree at HEAD. That left 1,113 new words (identifiers, CSS colour names, ordinary English), and I read the list. None is a slur or offensive. No catalog data file was changed. Image files under `src/` and `.kiro/specs/shop-redesign/checks/`: only the 12 screenshots. I viewed all 12 (4 screens at 1280x800, 768x1024 and 360x780): drawn sleeves, the turntable drawing, waveforms and text. No photo of a person and no label logo.

**Observation, not fixed:** the export sheet's rights text reads "recording rule (1923 1946)" with no dash between the years, in the 3 export-sheet screenshots. That text comes from existing code outside 14.1.

## Gaps

**G-2 (implemented in task 10.3).** R5.10 gives no keyboard way to put the selection on a lane that does not hold it. `Enter` on a focused `LaneSurface` that does not hold the selection sends a `drag` event with the current selection's start and end, so `phraseReducer` moves the selection and `lane` onto that lane, clamped to that lane's duration (and refused with the `too-short` note if the clamped range is under 80 ms). No reducer change was needed.

## Browser checks

Task 13.2, final run. `npx tsx scripts/check-browser.ts` against `http://localhost:5173` (no server started, `blockedRequests` empty). Run twice before the last CSS tweak and twice after it (the second pair is the final state): **42 checks, 42 passed, 0 failed, 0 not run** on every run. 12 screenshots exist in `checks/`.

- **Preselection:** voice, 14.873 to 19.000 s. All 8 slice peaks above 0.001 (check `preselected-slices-audible`): 0.345, 0.531, 0.466, 0.434, 0.468, 0.405, 0.276, 0.203.
- **Pad hits:** 16 of 16 pass (8 clicks, 8 keys), buffer peaks 0.203 to 0.531. Note: the script passes a hit if the output peak or the buffer peak is above 0.001. On pad A the output peak read 0.000125 (sampled right at the hit) while the buffer peak was 0.345, so A passes on the buffer.
- **Scroll width = client width:** 12 of 12 (1280, 768, 360 on all four screens).
- **Step grid** (new checks `step-grid-fit@...`):

| Size | Cells | Smallest cell | Row blocks | Grid box overflow | Notes |
|---|---|---|---|---|---|
| 1280x800 | 80 | 65.5 x 44 | 1 (5 rows) | none | card 24 to 1256 px wide (1232), top 456, bottom 746 of 800; page height 800, no scroll |
| 768x1024 | 80 | 73 x 44 | 2 (10 rows) | none | cells end at 728 of 768 |
| 360x780 | 80 | 46 x 44 | 4 (20 rows) | none | cells end at 320 of 360 |

- Drag, greyed lanes, turntable fit: pass (unchanged).
- Screenshots viewed: seance-table at 1280x800 (grid fully visible; one lane's top shows above the readout), 768x1024 and 360x780 (viewport only, so the grid is below the fold; its fit is from the measurements above, not from the image).
- `npm run typecheck` clean; `npx vitest --run tests/app` 66 files, 736 tests passed.

The tables below this point are from earlier runs, before the G-1b decision. They are history.

### Browser checks (history, superseded)

Task 13.2 (earlier). `npx tsx scripts/check-browser.ts` against `http://localhost:5173` (reachable, HTTP 200). No server started, no request to another origin (`blockedRequests` empty). Record for the pad, preselection and drag checks: `columbia-14093-d-down-home-blues`. Raw output: `checks/results.json` (last run). The Dev_Server served current source; the drag fix below took effect through HMR without a restart, so the code was not stale.

**Result: task stays open.** After the G-1 fix, 12 of the 16 pad-hit checks fail (no audio above 0.001). The other 26 checks pass. The result was identical across 3 runs: 38 checks, 26 passed, 12 failed, preselection `voice` 3.054 to 11.483 s every time.

### Runs after the G-1 fix (current)

| Run | Passed | Failed | Preselection |
|---|---|---|---|
| 4 | 26 | 12 | voice, 3.054–11.483 s |
| 5 | 26 | 12 | voice, 3.054–11.483 s |
| 6 | 26 | 12 | voice, 3.054–11.483 s |

Pad hits on every run:
- Pass: click `;`, key `A`, key `S` and key `;`.
- Fail: click `A` to `L` and key `D` to `L`, with output peaks of about 0.00002 to 0.0001.

Only pad `;` (slice 8, peak 0.173) holds sound. Key `A` and key `S` pass only because they follow the loud `;` click, and its tail is still in the output. The pads are working as designed. The slices are silent because the source is silent (see "G-1: resolved" above).

### Earlier runs (history, before the G-1 fix)

1. **Run 1.** 37 passed, 1 failed: `drag-replaces-selection` (the selection stayed 1.107..9.197 s after a drag to 41.749..91.847 s). Preselection landed on `instrument-piano`, and all 16 pad hits passed.
2. **Run 2** (I added a hit test to the script, `data.dragHitTest`). The pointer lands on `.lane-surface`, so nothing covers the surface. The drag still failed. This time preselection landed on `voice` and all 16 pad hits failed.
3. **Run 3** (after the drag fix). The drag passes. The 16 pad hits fail, and preselection is on `voice` again.

### Drag fix (this spec's code)

Cause: the whole `.lane` is `draggable` (the track drag onto the step grid). A mouse drag across the waveform started a native HTML drag of the lane, which cancelled the pointer, so `LaneSurface` never sent its `drag` event. Fix in `src/app/screens/SeanceTable/Lane.tsx`: `onPointerDownCapture` notes whether the press began inside `.lane-surface`, and `onDragStart` calls `preventDefault()` in that case. A track drag from anywhere else on the lane still works. `npx tsc --noEmit` is clean, and `npx vitest --run tests/app` passes (65 files, 722 tests).

### Scroll width and client width (R11.3)

| Screen | Size | scrollWidth | clientWidth | Result |
|---|---|---|---|---|
| shop-floor | 1280x800 | 1280 | 1280 | pass |
| turntable | 1280x800 | 1280 | 1280 | pass |
| seance-table | 1280x800 | 1280 | 1280 | pass |
| export-sheet | 1280x800 | 1280 | 1280 | pass |
| shop-floor | 768x1024 | 768 | 768 | pass |
| turntable | 768x1024 | 768 | 768 | pass |
| seance-table | 768x1024 | 768 | 768 | pass |
| export-sheet | 768x1024 | 768 | 768 | pass |
| shop-floor | 360x780 | 360 | 360 | pass |
| turntable | 360x780 | 360 | 360 | pass |
| seance-table | 360x780 | 360 | 360 | pass |
| export-sheet | 360x780 | 360 | 360 | pass |

All 12 screenshots exist in `checks/` (`<screen>-<width>x<height>.png`), re-taken on run 6. All 12 width rows pass on runs 4 to 6.

Evidence after the G-1 fix: `npm run typecheck` clean; `npx vitest --run tests/app` 65 files, 730 tests passed.

### Turntable at 1280 x 800, scrolled to the top (R11.4)

- "Summon the spirits": pass (left 589, top 199, right 850, bottom 247).
- "Leave an offering": pass (874, 201, 1036, 245).
- Clean / with-dust switch: pass (605, 409, 788, 455).
- Summon and offering positions at 768x1024 and 360x780 are in `results.json` (`summonAndOfferingPositions`).

### Preselection (R11.6): pass, now stable

On a freshly opened table, a selection exists before any input. Across 3 runs it was always `voice`, 3.054 to 11.483 s. The lane choice no longer depends on which stem decodes first.

### Pad hits (R11.5, R5.19): 12 of 16 fail on audio (current)

Every hit flashed and raised the pad-play counter by 1. See "Runs after the G-1 fix" for which hits pass.

The table below is from before the fix (run 3, span 1.107 to 9.197 s), kept as history. Then, no hit produced audio with a peak above 0.001.

| Via | Key | Flash (ms) | Output peak | Buffer peak | Plays |
|---|---|---|---|---|---|
| click | A | 0.8 | 0.000039 | 0.000089 | +1 |
| click | S | 0.5 | 0.000075 | 0.000139 | +1 |
| click | D | 0.3 | 0.000095 | 0.000106 | +1 |
| click | F | 0.9 | 0.000106 | 0.000161 | +1 |
| click | J | 0.3 | 0.000090 | 0.000078 | +1 |
| click | K | 0.1 | 0.000065 | 0.000065 | +1 |
| click | L | 0.2 | 0.000054 | 0.000095 | +1 |
| click | ; | 0.2 | 0.000117 | 0.000109 | +1 |
| key | A | 0.5 | 0.000056 | 0.000089 | +1 |
| key | S | 0.4 | 0.000075 | 0.000139 | +1 |
| key | D | 0.2 | 0.000102 | 0.000106 | +1 |
| key | F | 0.1 | 0.000110 | 0.000161 | +1 |
| key | J | 0.3 | 0.000087 | 0.000078 | +1 |
| key | K | 0.2 | 0.000096 | 0.000065 | +1 |
| key | L | 0.4 | 0.000056 | 0.000095 | +1 |
| key | ; | 0.3 | 0.000102 | 0.000109 | +1 |

**Cause: this is the G-1 question above, now measured in the browser.** The pads play the slices they were given. The slices come from the preselected span, which is the voice stem's silent opening at 1.107 to 9.197 s (voice peak 0.00017). The buffer peaks of 0.00006 to 0.00016 match that span.

**History: the lane choice depended on timing (fixed in task 13.2; `startLane` now waits for the first marked lane).** `startLane` in `usePhrase.ts` picks the first lane with marks that is already `ready`. Whichever stem decodes first wins:
- In run 1, piano was ready first, so the pads were loud and all 16 hits passed.
- In runs 2 and 3, voice was ready first, so the pads were silent.

On a strict reading of R5.5 (the first lane in Lane order, waiting for it to load), the pick would always be voice, and so always silent on this record. I did not change this, because it is the owner's open G-1 decision. The choices are to skip a silent lane or loop point (I-1), to move to the next loop point (voice peaks 0.173 and 0.444), or to accept the failure. R5.19 cannot pass reliably until G-1 is decided.

### Drag (R11.7): pass, after the fix

The script dragged across `voice` from 41.749 to 91.847 s (50.1 s of audio, 405 ms wall time). The selection afterwards is `voice`, 41.749 to 91.847 s, which matches within 10 ms and differs from the preselection.

### Greyed lanes (R11.8): pass

`columbia-14093-d-down-home-blues` withholds `band`, `instrument-cornet` and `instrument-tuba`. One greyed lane appears for each, with "didn't separate cleanly yet" and no waveform.

### Screenshots reviewed

- `seance-table-1280x800.png`:
  - Only the voice lane shows in the lanes box. The piano lane and the three greyed lanes are not in view; they are presumably below the fold or scrolled within the lanes area, and the greyed-lane check found them in the DOM.
  - The phrase readout says "On piano" with purple (piano-glow) pads. That screenshot is from run 3, whose pad-check page load preselected voice. Two loads in the same run picked different lanes, which confirms the timing issue above.
  - The step grid's third bar is cut at the right edge of its panel. This is overflow inside the grid's own scroll box (`.sg-scroll`, `overflow-x: auto`); the page itself does not scroll sideways.
  - **Not fixed (task 13.2): no cheap fix exists.** The grid needs about 870 px: 88 px of labels, 16 cells of 44 px and 3 beat gaps of 16 px, plus padding. The 2fr desk column is about 590 px wide at 1280 x 800. A fit would need cells under the 44 px touch minimum, or a new desk layout (for example, the grid on its own row), which changes the fixed bottom band. That is an owner layout call.
- `turntable-360x780.png`: renders cleanly. Summon and "Leave an offering" are stacked, the waveform is drawn, and the clean / with-dust switch sits just below the fold at 360x780 (the 11.4 fit check is only for 1280x800).
