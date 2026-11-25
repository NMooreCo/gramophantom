# Implementation Plan: Shop Redesign

## Overview

The implementation language is TypeScript in strict mode, as set in the design. The tasks are ordered so that each one builds on the ones before it and the whole plan can run in sequence without stopping:

1. The pads probe first. It changes no behavior, finds the root cause of the silent pads on `columbia-14093-d-down-home-blues`, and records it in the design.
2. The server changes: the withheld listing, `beats` and `loopPoints`, and client parsing, with P30.
3. The pure modules with P28, P29, P31, P32 and P33, and the purity scan.
4. The pads fix (guard, not-ready reason, preselection, lane eligibility if the probe confirms it) and the `OfflineAudioContext` pad test.
5. The one install task (6.1), the visual system and tokens, the colour tests, the font license check, and the `design-language.md` update.
6. The screens: shared components and the mini player, shop floor, turntable, séance table, export sheet overlay.
7. The real-browser checks against the already-running `localhost:5173`.
8. The final guard-rail task.

Standing constraints for every task:

- Never edit anything in `src/rights/` or `tests/rights/`. If a change there would be needed, stop that task, leave it open, and record the task and the blocking criterion (R12.9).
- Never run `cf deploy` (with or without `--dry-run`) and never run any command with `--remote`. Every `cf` data command carries `--local`. Create no Cloudflare resource. No Wrangler config file.
- Make no git commit and no push. The owner commits after review.
- Make every file edit with the file tools. Run no command that writes a file as a way of editing (a redirect, a pipe to a file, or a script that rewrites files). `npm install` in task 6.1 is the one command that changes `package.json` and the lock file.
- `npm install` runs only in task 6.1. No other task installs a package.
- Start no dev server and no second server. The Dev_Server already runs on `localhost:5173`. Tasks that need it only read from it, and if it is not reachable the task states that the check did not run and why, and stays open (R11.9).
- Do not touch the P10, P12, P13, P20, P21 or P22 test files. Their properties must still pass (R12.6).
- Every command and script runs in PowerShell 7 on Windows 11, with no bash-only syntax (R12.4).
- Write no slur anywhere (code, tests, fixtures, generators, notes). Describe it instead. Add no artist photo and no label logo.
- Run tests with `vitest --run`, never in watch mode.
- Test files live under `tests/`, mirroring `src/`. Property tests are named `P<N>-<slug>.property.test.ts`, run at least 100 cases (`fc.assert(..., { numRuns: 100 })`), carry the P-ID in the file comment and the test title, and keep any failing seed as a regression example. Shared generators go in `tests/app/generators.ts`.
- Engine code under `src/app/engine/` is not imported by any automated test except through functions that take their dependencies as arguments.
- Every new pure `lib/` module (`glow.ts`, `chips.ts`, `sleeve.ts`, `countdown.ts`, `colour.ts`, `announce.ts`) is added by name to the `files` list in `tests/app/audio/purity.test.ts`. New `audio/` files are already covered by its folder scan.

## Tasks

- [x] 1. Pads probe and root cause (no behavior change)
  - [x] 1.1 Add the development-only pad meter
    - In `src/app/engine/tableCore.ts` add `padMeter(): { plays, lastIndex, lastBufferPeak, lastOutputPeak }`. At `prime()` create an `AnalyserNode` on `master`. After each `playPad`, read the analyser's time-domain data over the next 100 ms and keep the largest absolute sample
    - Expose `{ engine, padMeter }` on `window.__gpTable` only inside `if (import.meta.env.DEV)`, with the marker string `__GRAMOPHANTOM_DEV_ONLY__` that `scripts/check-bundle.ts` already treats as a leak in a production file
    - Change no playback behavior
    - _Requirements: 5.19, 5.20, 11.5_

  - [x] 1.2 Write the probe script
    - Create `scripts/probe-pads.ts`, run with `tsx`, driving installed Edge with `playwright-core` against `http://localhost:5173` only. If `playwright-core` is not yet installed (task 6.1 installs it), the script drives Edge through the DevTools protocol over `node:child_process` and `node:http` using the same helper that task 6.1 later replaces, or the task records that the probe waits for 6.1 and runs 1.3 after it
    - For `columbia-14093-d-down-home-blues` record: the record detail's stem list and each stem URL's status and byte length against the listed `bytes` (H3); each lane's status, buffer duration, whole-buffer peak and peak per second (H1); for the chosen or a typed phrase, the 8 slice peaks at rate 1 and at the lane's lock rate (H1, H2); `padsReady` before any phrase and the state of the 8 pad buttons (H4); for 8 hits, `lastBufferPeak`, `lastOutputPeak` and `ctx.state` (H5)
    - Make no request to any host other than `localhost:5173`; start no server
    - _Requirements: 5.19, 5.20, 11.1_

  - [x] 1.3 Run the probe and record the root cause
    - Run `npx tsx scripts/probe-pads.ts` from PowerShell. If the Dev_Server is not reachable, record that the probe did not run and why, leave 1.3 open, and continue with the tasks that do not depend on it (the fixes in task 4 that the design makes whatever the probe says)
    - Fill the "Root cause result" subsection of `.kiro/specs/shop-redesign/design.md` with the observed values, the decision-table row chosen, and which of H1 to H5 are confirmed (more than one can be true). Also write the same text under a "Pads root cause" heading in `.kiro/specs/shop-redesign/notes.md`
    - State plainly whether I-1 (lane eligibility, gap G-1) is to be implemented in task 4.10
    - _Requirements: 5.19, 5.20_

- [x] 2. Worker and API changes (withheld listing, beats, loop points)
  - [x] 2.1 Add the pure withheld listing
    - In `src/catalog/listing.ts` add `withheldListing(rows: readonly StemRow[]): { kind: string }[]` as the design specifies: keep `status === "withheld"` rows with a valid kind (`voice`, `band`, `instrument-*`), drop a kind that also has a `published` row, list each kind once, order voice, band, then instruments in row order, return objects with the single field `kind`, read no other field
    - Add the type-only fields to `src/catalog/types.ts`: `beats?`, `loopPoints?` on `RecordResponse.stems[]` and `withheld?` on `RecordResponse`. Do not touch `StemRow`, `decodeStem` or the P25 test
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5_

  - [x] 2.2 Write a model-based property test for `withheldListing`
    - Create `tests/catalog/withheld-listing.property.test.ts` comparing `withheldListing` with a brute-force oracle over generated rows (kinds in both lists, several formats, invalid kinds, other statuses)
    - _Requirements: 9.1, 9.2, 9.3, 9.5_

  - [x] 2.3 Extend the tempo route with beats and loop points
    - In `src/worker/routes/tempo.ts` add `beatsOf` (2 to 20,000 finite numbers at 0 or more, strictly increasing), `loopPointsOf` (1 to 16 pairs, finite, at 0 or more, end greater than start) and `loadStemMarks(db, sideId)` that parses each column on its own so a bad `beats` never hides a good `loopPoints`, a good `bpm` or another stem. Keep `medianBpmOf` and `loadStemTempos` exported and unchanged in result
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

  - [x] 2.4 Wire the record route
    - In `src/worker/routes/api.ts`, inside the `page.value.status === "cleared"` branch only, switch to `loadStemMarks`, add `beats` and `loopPoints` to each published stem entry when present, then set `body.withheld = withheldListing(...)` only when it is non-empty
    - No other branch sets either field. Leave the audio route, crates, search, arrivals and provenance routes untouched, and make no header change
    - _Requirements: 9.6, 9.7, 9.8, 9.9, 9.10, 9.12, 10.6, 10.8_

  - [x] 2.5 Write the unit tests for the tempo parsers and the route
    - Extend `tests/worker/` tests: `beatsOf` and `loopPointsOf` at each bound (1 and 2 beats, 20,000 and 20,001, non-increasing, negative, `NaN`, 16 and 17 pairs, end equal to start); a record whose `beats` is bad still returns `loopPoints` and `tempoBpm`; arriving, locked and refused answers carry neither `withheld`, `beats` nor `loopPoints` and match their earlier answers; a record with withheld stems and no published stem returns `stems: []` and the `withheld` list; a record with no withheld stem has no `withheld` key
    - _Requirements: 9.6, 9.7, 9.8, 10.3, 10.4, 10.5, 10.6_

  - [x] 2.6 Write property test P30
    - Create `tests/worker/P30-withheld-listing-has-no-url.property.test.ts` through `tests/worker/harness.ts` and `shop.ts`, seeding rows into the local D1 and R2 test bindings
    - **Property 3: P30 - A withheld stem never carries a URL or bytes in any response field**
    - Check the `withheld` list order and single `kind` field, that no `url`, `/audio/`, `bytes`, `format`, `beats`, `loopPoints`, `tempoBpm` or checksum appears in anything that comes from a withheld row, that the field is absent when the list would be empty, and that `GET /audio/:id/:kind` for each withheld kind returns the same response as for an unknown record
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 10.6**

  - [x] 2.7 Parse the new fields in the API client
    - In `src/app/api/types.ts` add `LoopPoint`, `beats?` and `loopPoints?` on `StemInfo`, `WithheldStem` and `withheld?` on `RecordDetail`
    - In `src/app/api/client.ts`, `parseStem` reads `beats` and `loopPoints` as optional and refuses the whole record with `shape` when a present value breaks the Worker's validity rules; `parseRecordDetail` reads `withheld` as optional, each entry an object whose only own key is `kind` and whose kind passes `ribbonLabel(kind) !== null`, else `shape`. `tempoBpm` stays lenient
    - _Requirements: 9.11, 10.7_

  - [x] 2.8 Write the unit tests for client parsing
    - Extend `tests/app/api/` tests: absent fields accepted; a `withheld` entry with an extra key, a bad kind, or a non-array is a `shape` error with no part of the answer shown; a present `beats` or `loopPoints` of a wrong shape is a `shape` error
    - _Requirements: 9.11, 10.7_

- [x] 3. Checkpoint - Server side is green
  - Run `npx vitest --run tests/catalog tests/worker tests/app/api` and `npm run typecheck`
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Pure modules, generators and the pads fix
  - [x] 4.1 Add the generators for this spec
    - Extend `tests/app/generators.ts` with: tempo map (0 to 200 strictly increasing beats, spacing 0.2 to 1.5 s, with and without a first marker at 0), loop points (0 to 16 pairs, on and off the markers and past the duration), track duration (0.1 to 600 s including non-integer and shorter than the last marker), drag (start and end from below 0 to above the duration, either direction), stem list with withheld, transport position (0 to 3600) with a session tempo (60 to 180), chip records
    - Do not change any generator the existing property tests use
    - _Requirements: 12.6_

  - [x] 4.2 Implement `src/app/audio/phrase.ts`, `playhead.ts`, `level.ts`, `taptempo.ts` and `loop.ts`
    - `phrase.ts`: `preselectPhrase` (beats inside the track, loop point snapped to the nearest beat with ties to the earlier one, 8-beat span, fallback `[0, min(2, duration)]`, `too-short` under 80 ms), `phraseReducer`, `dragSelection`, `isClick`, as the design lists
    - `playhead.ts`: `stepColumn` (`floor(position * tempo / 60 * 4) mod 16`, never negative zero or outside 0 to 15) and `playheadFraction` (clamped 0 to 1, 0 for a bad duration)
    - `level.ts`: `peakOf`, `sliceLevels`, `spanPeak`
    - `taptempo.ts`: `TAP_GAP_MS`, `addTap`, `tapTempo` (latest 4 taps, rounded and clamped through `parseSessionTempo`/`clampSessionTempo`, null below 4 taps)
    - `loop.ts`: `loopBars`, `loopSeconds`, `nextBoundary`
    - Import nothing outside the folder except `import type` from `src/app/api/`; no clock, DOM or Web Audio
    - _Requirements: 4.5, 4.6, 4.7, 4.8, 4.25, 5.6, 5.7, 5.8, 5.9, 5.13, 6.5, 12.5_

  - [x] 4.3 Write property tests P28, P29 and P31
    - Create `tests/app/P28-preselected-phrase-on-beats.property.test.ts`
      - **Property 1: P28 - The preselected phrase lies on beat markers and inside the track**
      - **Validates: Requirements 5.6, 5.7, 5.8, 5.9**
    - Create `tests/app/P29-pad-slices-within-selection.property.test.ts` using `phraseReducer`, `dragSelection`, `isClick` and `sliceSelection` over sequences of drags, nudges, brackets and cancels
      - **Property 2: P29 - Every pad's slice stays within the selection after any drag**
      - **Validates: Requirements 5.1, 5.3, 5.4, 5.10, 5.11, 5.12, 5.13, 5.23, 4.15**
    - Create `tests/app/P31-step-playhead-column.property.test.ts`
      - **Property 4: P31 - The step-grid playhead column is always a valid step and advances with time**
      - **Validates: Requirements 6.2, 6.5**

  - [x] 4.4 Write unit tests for the new audio modules
    - Create `tests/app/audio/phrase.test.ts`, `playhead.test.ts`, `level.test.ts`, `taptempo.test.ts`, `loop.test.ts`
    - Include: loop point snapped under 80 ms falls through to the 8-beat span; fewer than 8 beats after the first; a stem shorter than its beat map; no marks; a 50 ms track gives `too-short`; a user selection is never replaced by `preselect`; a click does not change the selection; a drag from near an edge that runs off the track and fails the 80 ms test keeps the old selection with the `too-short` note; taps more than 2 s apart start a new sequence; `loopBars` rounds up with a minimum of 1; `nextBoundary` returns null when the boundary is past the look-ahead
    - _Requirements: 4.5, 4.6, 4.8, 5.4, 5.5, 5.6, 5.7, 5.9, 5.11_

  - [x] 4.5 Implement the pure lib modules `glow.ts`, `chips.ts`, `colour.ts`, `sleeve.ts`, `countdown.ts`, `announce.ts`, `nowPlaying.ts`
    - Under `src/app/lib/`, each exactly as the design's signatures: `glowToken` (fixed 8 instruments plus `voice`, `band`, `reference`; others to `glow-fallback-(fnv1a32(name) mod 8)`; never throws, `""` or a non-string gives `glow-fallback-0`), `matchesChips`/`listRecords`/`pressChip`, `contrastRatio`/`simulate`/`deltaE76` (Machado matrices, severity 1.0, applied in linear RGB, ΔE in Lab), `sleeveSpec` (pattern `fnv1a32(id) mod 8`, `crate-<key>` for the five known crates else `crate-default`, empty id gives pattern 0), `countdown(nowMs, targetMs)` with `nextArrivalYear` target, `announce`/`shouldSpeak`, and the `nowPlaying` store with `claim`
    - Add each of `glow.ts`, `chips.ts`, `sleeve.ts`, `countdown.ts`, `colour.ts` and `announce.ts` to `tests/app/audio/purity.test.ts` by name
    - _Requirements: 1.3, 1.5, 1.9, 1.14, 2.2, 2.4, 2.6, 2.14, 8.7, 12.5_

  - [x] 4.6 Write property tests P32 and P33
    - Create `tests/app/P32-glow-colours-distinct-and-stable.property.test.ts`
      - **Property 5: P32 - A record's glow colours are distinct and stable**
      - **Validates: Requirements 1.3, 1.5**
    - Create `tests/app/P33-stem-chips-match-stems.property.test.ts`
      - **Property 6: P33 - Stem filter chips match exactly the records that have the stem**
      - **Validates: Requirements 2.4, 2.5, 2.6, 2.7, 2.8, 2.22**

  - [x] 4.7 Write unit tests for the lib modules
    - Create `tests/app/lib/glow.test.ts`, `chips.test.ts`, `colour.test.ts`, `sleeve.test.ts`, `countdown.test.ts`, `announce.test.ts`, `nowPlaying.test.ts`
    - Include: each chip and the combinations (crate exclusive, stem chips independent, "All" pressed exactly when nothing else is, pressing a pressed chip unpresses it, a record with unknown or empty kinds matches no stem chip); contrast of black on white is 21; the simulators leave a grey unchanged; the countdown at the target and after it gives zeros and `arrived: true`; the sleeve for the same id twice is equal, a missing crate gives `crate-default`; `claim` stops the previous owner; a message is spoken once per change
    - _Requirements: 1.14, 1.18, 2.2, 2.4, 2.5, 2.13, 2.14, 2.15, 2.16, 8.7_

  - [x] 4.8 Extend the lanes module and the engine core
    - `src/app/lib/seance.ts`: add `LaneModel` and `lanesOf(record)` (voice, band, instruments, published and withheld interleaved by kind, a kind both published and withheld shows only the published lane, one lane per stem offered in two formats, reference lane last; tracks carry `beats` and `loopPoints` from the first format that has them; the reference track's `sources` is `[{format: "mp3", url: "/audio/<id>/original"}]` and borrows `tempoBpm`, `beats` and `loopPoints` from the first published stem that has them); initial mix `{ solo: [], mute: ["original"] }`; `effectiveMix` and `isAudible` unchanged and counting the reference as a lane
    - `src/app/engine/tableCore.ts`: add `position()`, `seek`, `setLoop` with the 50 ms timer and 200 ms look-ahead scheduler using `nextBoundary`, `setMasterVolume` (gain stage with `setTargetAtTime`, 10 ms constant), `setLaneVolume`, `beatPosition()`, and make `BufferVoice.start` stop the old source at `at` and not at `currentTime`. The anchor lane is the first ready unlocked lane, else the first ready lane. With loop off, `stop()` at the end of the longest ready stem and `position()` returns 0. Only `stem` and `reference` lanes become engine tracks, so no audio is requested for a greyed lane
    - Make `playPad` return `{ ok: true } | { ok: false, reason: "rendering" | "unavailable" }`
    - _Requirements: 4.7, 4.8, 4.9, 4.10, 4.11, 4.13, 4.16, 4.17, 4.18, 4.19, 4.20, 4.21, 5.22, 6.9_

  - [x] 4.9 Write unit tests for lanes and the engine core with fakes
    - Extend `tests/app/lib/seance.test.ts` for `lanesOf` (order, a kind published and withheld, two formats, only withheld, the reference lane, no audio request for a greyed lane) and `tests/app/engine/table.test.ts` with a fake clock and fake voices: every loop restart is scheduled at the boundary exactly, end-of-track stops with loop off, master volume does not change a lane volume, `playPad` returns each `reason`, solo and mute count the reference lane
    - _Requirements: 4.7, 4.9, 4.10, 4.11, 4.16, 4.19, 4.20, 4.21, 5.22_

  - [x] 4.10 Fix the pads
    - Apply every fix the design makes whatever the probe says: the silent-render guard in `renderOnce` (if the source window has a peak above 0.001 but every rendered slice has a peak at or below 0.001, render again at rate 1, the path the existing `catch` takes), the not-ready reason from `playPad`, `room.resumed()` awaited before the first pad when the context is not running, the window key listener on whenever the table is ready, and preselection at open and when a lane becomes ready (never replacing a user's selection)
    - Apply the fix row(s) the probe confirmed in task 1.3. If H1 is confirmed, implement I-1 (a lane is eligible only if the span `preselectPhrase` returns has a peak above 0.001 in that lane's decoded buffer; the first eligible lane wins; if none is eligible use the first lane with marks) and write "I-1 implemented" in the notes. If the probe did not run, implement the guard, the reason, the resume and the preselection only, and note that I-1 is pending the probe
    - Append the fix made and the evidence reference to the "Pads root cause" section of `.kiro/specs/shop-redesign/notes.md`
    - _Requirements: 5.5, 5.16, 5.17, 5.19, 5.20, 5.22_

  - [x] 4.11 Write the OfflineAudioContext pad test
    - Create `tests/app/engine/pad-render.test.ts` that renders a pad's slice through the real slice renderer into an `OfflineAudioContext` (or, in the `node` project, an equivalent that runs the same renderer code) from a non-silent source such as the eight-tone fixture phrase, for all 8 slices, at rate 1 and at a lock rate, and asserts each rendered slice has a peak above 0.001 using `peakOf`. Add a case with a silent source asserting the silent-render guard falls back to rate 1 and a case asserting the test fails when the render returns zeros
    - If the real renderer needs a browser-only API, run the test in the project's browser-capable Vitest setup if one exists, otherwise structure the renderer so its sample maths takes plain `Float32Array`s and test that code, and state which in the file comment
    - _Requirements: 5.19, 5.21_

- [x] 5. Checkpoint - Pure modules and pads fix are green
  - Run `npx vitest --run tests/app tests/catalog tests/worker` and `npm run typecheck`
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Visual system and tokens
  - [x] 6.1 Install the two typefaces and the browser driver
    - Read exact versions with `npm view @fontsource-variable/fraunces version`, `npm view @fontsource/atkinson-hyperlegible version` and `npm view playwright-core version`
    - Run `npm install --save-exact @fontsource-variable/fraunces @fontsource/atkinson-hyperlegible` and `npm install --save-exact --save-dev playwright-core` in PowerShell. This is the only install task
    - Do not download any browser: checks drive the installed Edge
    - _Requirements: 1.6, 1.7, 11.1_

  - [x] 6.2 Extend the license check for the typefaces
    - In `scripts/check-licenses.ts` read each of the two packages' `LICENSE` file, because the packages are MIT wrappers around OFL fonts, and print "SIL Open Font License" for both. The check still fails on GPL, LGPL, AGPL or an empty license for every other package
    - Run `npm run check:licenses` and confirm both typefaces are listed with SIL Open Font License
    - _Requirements: 1.7, 12.7_

  - [x] 6.3 Write the token, font and base stylesheets
    - Create `src/app/styles/tokens.css` (the only file with colour literals; `color-scheme: dark`; surfaces, text, accent, warning, glow tokens for voice, band, reference, the 8 fixed instruments and 8 fallbacks; space, radius, type scale with body 1.0625rem and line height 1.55, motion tokens of 100 to 1200 ms), `fonts.css` (Latin subsets only, stacks `"Fraunces Variable", Georgia, serif` and `"Atkinson Hyperlegible", system-ui, sans-serif`, `font-display: swap`) and `base.css` (reset, body type, focus ring of at least 3 to 1, 44 px control minimum, the `prefers-reduced-motion` rules: every decorative movement becomes a fade of at most 300 ms, flicker stops, Playhead has no easing)
    - Import the three files from `src/app/main.tsx` before any other stylesheet. No `prefers-color-scheme: light` rule anywhere
    - Add `src/app/engine/tokens.ts` returning `getComputedStyle(document.documentElement).getPropertyValue("--token")`, and move the existing literals (`WAVE_COLOR`, `PROGRESS_COLOR` in `usePlayer.ts`, `REGION_COLOR` in `PhraseCard.tsx`) behind it
    - _Requirements: 1.1, 1.2, 1.3, 1.6, 1.7, 1.8, 1.10, 1.11, 1.12, 1.15, 1.17_

  - [x] 6.4 Write the colour tests
    - Create `tests/app/colour.test.ts` reading `src/app/styles/tokens.css`: contrast of every foreground and background token pair the App uses (4.5 to 1 for normal text, 3 to 1 for large text, icons, focus indicators and control boundaries); each glow at 3 to 1 or more against `--surface-1` and `--surface-2`; protanopia, deuteranopia and tritanopia simulated, and fail if any of the 45 pairs among voice, band and the 8 instruments has a ΔE76 below 10. If a pair fails, adjust the offending token value in `tokens.css` (keeping three lightness tiers and spread hues) and re-run until it passes
    - Also assert body font size, line height, every spacing and size token as a multiple of 8 px (borders and outlines exempt, 44 px minimum exempt), and every motion token between 100 and 1200 ms
    - _Requirements: 1.3, 1.4, 1.8, 1.9, 1.10, 1.11_

  - [x] 6.5 Write the colour-literal scan
    - Create `tests/app/build/colour-literals.test.ts` reading every `.css` file under `src/app/` except `tokens.css`, and every `.ts` and `.tsx` file under `src/app/`. Fail on a hex value, `rgb(`, `rgba(`, `hsl(`, `hsla(`, `oklch(`, `color-mix(`, `color(` and a CSS named colour as a whole word in a declaration value; in `.tsx` also check the `fill`, `stroke`, `stop-color`, `style` and `color` attributes. Allow `transparent`, `currentColor`, `inherit`, `none` and `url(...)`. Include planted-string cases proving each rule fires
    - The test is expected to fail until the screens in tasks 8 to 11 are rewritten. Do not skip it. Add a temporary `KNOWN_LEGACY` list inside the test holding the stylesheets not yet rewritten, and remove each entry as its stylesheet is rewritten; task 11.4 asserts the list is empty
    - _Requirements: 1.1_

  - [x] 6.6 Update the design-language steering file
    - Rewrite `.kiro/steering/design-language.md` with the tokens, Glow_Colours, typefaces, type scale, spacing grid, motion rules and sleeve rules of Requirement 1, keeping the rules of the existing file that still hold: no photos, no label logos, nothing plays until the user acts, the accessibility rules and the interface names (shop floor, crates, turntable, Summon, séance table, pads, "Leave an offering"). Keep the copy-voice rules and the "dark by design; no light theme" rule
    - The file never contains a colour value the token file does not define; it names the tokens
    - _Requirements: 1.16_

- [x] 7. Shared components
  - [x] 7.1 Sleeve, spirit badge and announcer
    - Rewrite `src/app/components/Sleeve.tsx` as a `<figure role="img" aria-label="Title, Artist, Year">` holding an inline SVG pattern from `sleeveSpec(id, crate)` in the crate's token colour and an HTML lettering block (title with a 2-line clamp, artist with a 1-line ellipsis, year); a missing artist or year omits that line; sealed sleeves keep the wax seal and tape band; no photo, logo or label artwork
    - Add `SpiritBadge` (glow colour from `glowToken`, kind name as text) and `Announcer` (one `role="status" aria-live="polite"` region at the root fed by `lib/announce.ts`), and mount the announcer in `App.tsx`
    - Write the component styles in a stylesheet that reads tokens only
    - _Requirements: 1.4, 1.13, 1.14, 1.18, 2.7, 3.4, 8.7, 8.10_

  - [x] 7.2 Write unit tests for the shared components
    - Create `tests/app/components/sleeve.test.tsx` and `badge.test.tsx` with `renderToStaticMarkup`: accessible name holds full title, artist and year; same id gives identical markup; missing artist, year and crate; no `<img>`; badge text names the kind
    - _Requirements: 1.13, 1.14, 1.18, 2.7, 8.10_

  - [x] 7.3 Mini player and now-playing wiring
    - Create `src/app/components/MiniPlayer.tsx` with title, a play and pause button and an "Open record" link, each at least 44 x 44 px with an accessible name, absent when `nowPlaying.owner` is null
    - In `App.tsx` add a root class while it shows so content gets `padding-bottom: calc(var(--miniplayer-h) + var(--space-1))`
    - Register the Turntable's `usePlayer` as owner `turntable` while its needle is down or paused, and have the Seance_Table unmount stop the needle
    - _Requirements: 2.15, 2.16, 2.17, 8.8_

  - [x] 7.4 Write unit tests for the mini player
    - Create `tests/app/components/miniplayer.test.tsx`: absent with no owner and after a preview ends; present with title, controls and names while playing and paused; the padding class is set only while it shows
    - _Requirements: 2.15, 2.16, 2.17_

- [x] 8. Shop floor
  - [x] 8.1 Preview engine
    - Create `src/app/engine/preview.ts` using `needle.ts`: on press, in the click turn, `nowPlaying.claim("preview", id)`, `room.ensure()`, `needle.arm(/audio/<id>/original)`, `needle.connect()`, `needle.play()`; stop at 15 s of played time within 250 ms (timer armed on `playing`, backed by a `timeupdate` check); pausing and resuming keeps the position; on a fetch or decode error report the failure, clear `nowPlaying`, leave other playback untouched and allow another press. No audio context exists before the first press
    - _Requirements: 2.9, 2.10, 2.11, 2.12, 2.20_

  - [x] 8.2 Spirits cache
    - Create `src/app/lib/useSpirits.ts`: module-level `Map<id, readonly string[] | "failed">`, 4 concurrent `api.record(id)` calls, an `IntersectionObserver` enqueuing sleeves within 400 px of the viewport, a stem chip press enqueuing every listed cleared record, and a `role="status"` line "Checking the spirits, N of M" while a request is outstanding and a stem chip is pressed. Arriving records never request detail; a failed request leaves no badges and no stem chip lists the record
    - _Requirements: 2.4, 2.7, 2.8, 2.12_

  - [x] 8.3 Shop floor layout, chips, grid, arrivals and countdown
    - Rewrite `src/app/screens/ShopFloor/` and `shop.css` (tokens only): compact header of at most 160 px at 1280 x 800 with the wordmark, a one-line promise of at most 100 characters, and the search box; the chip bar (`<button aria-pressed>`, All, one per crate, has voice, has band, instrumental) using `pressChip`; one grid of sleeves via `listRecords` that loads `crates()` then `crate(key)` per crate at mount; the crate motif drawn once; spirit badges; the Preview button (on hover or focus, always when `(hover: none)`, at least 44 x 44 px, named with the title, absent on sealed sleeves); the "Arriving January 1, 2027" shelf with free-on dates in words and the countdown re-read once per second; the empty-result `role="status"` message keeping every chip pressed; the content note, archive credit and link, search debounce and 100-character limit and the API failure behavior of record-shop Requirement 1 unchanged
    - Remove `Crate.tsx` once nothing imports it
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.9, 2.13, 2.14, 2.18, 2.19, 2.21, 2.22, 8.5, 8.6, 8.9_

  - [x] 8.4 Write unit and a11y tests for the shop floor
    - Create `tests/app/a11y/scan.ts` (the small tokenizer over `renderToStaticMarkup` output as the design describes: resolves `aria-label`, `aria-labelledby`, `<label for>`, wrapped labels, `alt`, `title` and text; fails on a nameless button, link, input, select or `role=slider|checkbox|switch|button`, a toggle, chip or checkbox row with no `aria-pressed` or `aria-checked`, and a nameless dialog), with planted-markup tests proving each rule fires
    - Create `tests/app/screens/shopfloor.test.tsx`: chips report `aria-pressed`; badges only for published kinds; no Preview on a sealed sleeve; the a11y scan passes
    - _Requirements: 2.2, 2.7, 2.8, 2.12, 8.11_

- [x] 9. Turntable
  - [x] 9.1 Turntable layout above the fold
    - Rewrite `src/app/screens/Turntable/Turntable.tsx` and `turntable.css` (tokens only): a two-column grid at 1024 px and wider (platter and tone arm on the left; on the right the title block with the `mild` content note, Spirit_Badges, the primary "Summon the spirits" link to `seanceHash(id)`, the secondary "Leave an offering" link to `exportHash(id)`, then the waveform with progress and the clean / with-dust switch), the details card below the waveform, the platter sized `min(100%, 40vh)`, columns shrinking at 768 px and stacked at 360 px with both buttons inside the first viewport
    - A cleared record with no Published_Stem shows "Summon the spirits" as a disabled `<button>` with `aria-describedby` pointing at the visible line "This record's spirits haven't been separated yet."; an arriving record renders neither button
    - Needle drop, error and retry states and live announcements unchanged; the "Leave an offering" link records itself in `lib/overlay.ts` as the opener
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10_

  - [x] 9.2 Write unit and a11y tests for the turntable
    - Create `tests/app/screens/turntable.test.tsx`: both buttons present for a cleared record with stems; the disabled button and its description for none; neither for an arriving record; the content note is outside the details card; badge order voice, band, instruments; the a11y scan passes
    - _Requirements: 3.3, 3.4, 3.7, 3.8, 8.11_

- [x] 10. Séance table
  - [x] 10.1 Transport bar and layout
    - Create `src/app/screens/SeanceTable/TransportBar.tsx`: play and stop, tempo number field with decrease and increase nudge buttons (1 BPM, unchanged at the range edge) and tap tempo (using `addTap` and `tapTempo`), a loop toggle, a master volume slider from 0 to 100, and the "Leave an offering" link. The tempo field rounds and clamps through `parseSessionTempo` and shows the resulting value
    - Rewrite the screen layout and `seance.css` (tokens only): at 1024 px and wider a full-height grid with rows `auto 1fr auto` and no page scroll at 1280 x 800 for four or fewer lanes (more lanes scroll inside the lanes area only); below 1024 px a single column with the Transport_Bar `position: sticky; top: 0`; `Lamp.tsx` becomes a fixed background layer drawn from tokens with no flicker under reduced motion
    - Delete `Ribbons.tsx`, `PhraseCard.tsx`, `Desk.tsx`, `TempoControl.tsx` and the `st-*` rules once nothing imports them
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.23, 4.24_

  - [x] 10.2 Lanes, greyed lanes and the reference lane
    - Create `Lanes.tsx`, `Lane.tsx` and `GreyedLane.tsx`: one row per `LaneModel` with the kind name as text, a wavesurfer waveform (`interact: false`, no cursor) in the glow colour read through `engine/tokens.ts`, solo, mute and lock toggles (`aria-pressed`, names that state the lane such as "Solo voice"), a volume slider named by lane, and the tempo and stretch readout of record-shop Requirement 5, criterion 12; the reference lane muted at the start; a greyed lane with the text "didn't separate cleanly yet", no waveform, disabled controls and an accessible name stating its kind and that it did not separate cleanly yet; the unavailable-lane marking for a stem that cannot be fetched kept
    - _Requirements: 4.11, 4.12, 4.16, 4.17, 4.18, 4.19, 4.22, 8.5_

  - [x] 10.3 Playhead overlay and lane surface
    - Create `PlayheadOverlay.tsx`: one element over the lanes' shared waveform column, a `requestAnimationFrame` loop that reads `engine.position()` and writes `transform` directly with no React re-render, using `playheadFraction`; at the start of the track when stopped, at the stop position after a mid-track stop; no easing under reduced motion
    - Create `LaneSurface.tsx`: a transparent pointer and keyboard layer (`role="group"`, focusable, named with the lane and the selection) owning drag state. It sends `phraseReducer` events: drag, with the region drawn in the lane's glow colour and start, end and length shown to 3 decimals on each pointer move; a click (under 80 ms of audio time) moves the Playhead through `engine.seek` without starting playback; Escape or `pointercancel` ends the drag and removes the region; keys Left and Right (10 ms, Shift 100 ms, Alt start, Alt and Shift end) and `[` and `]` at the Playhead; Enter on a lane without the selection moves the selection onto it, clamped to that lane's duration (gap G-2, recorded in the notes)
    - Add `data-phrase-start`, `data-phrase-end`, `data-lane` and `data-kind` attributes
    - _Requirements: 4.13, 4.14, 4.15, 5.1, 5.2, 5.3, 5.4, 5.10, 5.11, 5.23_

  - [x] 10.4 Phrase readout, pads and step grid
    - Create `PhraseReadout.tsx` (start, end and length to 3 decimals; the starting-selection note; the too-short note; the refusal and rule messages, announced through the announcer) and rewrite `Pads.tsx` as a 4 x 2 grid of enabled `<button>`s with the key letter as text and in the name ("Pad A, slice 1 of 8, voice"), a mini waveform (SVG polyline from `peaksOf`, 32 buckets) in the source lane's glow token, `data-state="loading|ready"`, a `data-flash` set in the hit's own event turn and cleared after `--dur-flash`, and a `role="status"` message within 100 ms when `playPad` returns `{ ok: false, reason }` ("That pad is not ready: still rendering." or "...: the stem is unavailable."). Keep auto-repeat ignored, text fields keeping their keys and the `A S D F J K L ;` map
    - Wire `setPhrase` so every accepted selection re-slices the pads, replaces the old slices, and renders within 250 ms; preselect through `preselectPhrase` (with lane eligibility per task 4.10) when the first ready lane with marks becomes ready, never replacing a user's selection, with the starting-selection or too-short note where the design says
    - Create `StepGrid.tsx`: 5 voices by 16 steps of `<button role="checkbox" aria-checked>` named "Kick, step 5, off", a check mark glyph for on, arrow-key roving focus that stays at the edge, beat groups of four as `<div role="group" aria-label="Beat 1">` with a gap and the beat number as text, every cell off when the table first opens, exactly one highlighted column while playing computed from `stepColumn` over the engine position minus output latency in the same animation-frame loop, none while stopped; at 360 px the grid scrolls inside its own box with each cell at least 44 x 44 px
    - _Requirements: 5.1, 5.5, 5.9, 5.12, 5.14, 5.15, 5.16, 5.17, 5.18, 5.22, 6.1, 6.2, 6.3, 6.4, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11_

  - [x] 10.5 Wire the screen to the engine
    - Rewrite `SeanceTable.tsx` to build lanes with `lanesOf`, own the `PhraseModel` through `phraseReducer`, pass `engine`, announce playback start, pause and stop, not-ready pads and refused selections through the announcer, and keep every unchanged record-shop rule (no audio before play or a pad, solo and mute, lock, the tempo message)
    - Keep the session mounted when the route becomes `export` (task 11.1)
    - _Requirements: 4.1, 4.9, 4.21, 4.22, 8.7_

  - [x] 10.6 Write unit and a11y tests for the séance table
    - Create `tests/app/screens/seance.test.tsx`: lanes in order with a greyed lane, the reference lane muted, no waveform in a greyed lane, no audio request for it; pads show their key letters in text and in names and are never disabled; every step cell names voice, step and state; 80 cells all off; the a11y scan passes with a greyed lane, the reference lane and the pads present
    - Extend `tests/app/audio/purity.test.ts` expectations only through the file lists already agreed in task 4.5
    - _Requirements: 4.12, 4.16, 4.18, 4.19, 5.14, 5.16, 6.1, 6.8, 8.11_

- [x] 11. Export sheet overlay and the remaining wiring
  - [x] 11.1 Overlay routing and dialog
    - In `src/app/App.tsx` keep a ref `base` holding the last non-export route; when the route is `export`, render the base screen with the same React key (the Seance_Table if the sheet was opened from it and the id matches, else the Turntable for that id) and render `<ExportSheet>` over it. `parseHash` is unchanged. Closing sets the hash back to the base route
    - Create `src/app/lib/overlay.ts` with the `opener` record; closing returns focus to the opener, or to the screen's `<h1>` when it is gone
    - Rewrite `ExportSheetView` as `<dialog aria-labelledby>` opened with `showModal()` on mount (a static render uses `open`); the `cancel` event dismisses only the US-use confirmation when it shows (`preventDefault()`) and otherwise closes; the slide is a transform over `--dur-sheet` and a fade of `--dur-fade` under reduced motion; width at most 560 px at 768 px and wider, full width at 360 px, controls at least 44 x 44 px. A cold open of the address shows the Turntable behind with no session; a record that is not cleared shows the same not-available message with zero rows and zero download controls
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.10, 7.12, 8.4_

  - [x] 11.2 Rows, durations and progress
    - In `src/app/lib/exportSheet.ts` add the pure `wavSeconds(bytes) = (bytes - 44) / (48000 * 3)` shown as `m:ss`, used only when no decoded buffer duration is available; leave `exportOffer` and the file-name function unchanged (P21, P22)
    - Create `src/app/lib/exportRun.ts`, a module-level controller that starts `runExport` so it survives the sheet closing; `runExport` gains `onProgress(fileId, fraction)` from a streaming read of the response body (indeterminate when `Content-Length` is unknown). The sheet shows each row as a labelled checkbox with kind name, duration and size, "n of m", a percentage per file updated at least once a second, an announcement for each file that finishes or fails, and on reopening the progress of an export still running. Downloads, file names, the provenance request, refusals and the US confirmation text are unchanged
    - _Requirements: 7.5, 7.6, 7.7, 7.8, 7.9, 7.11, 8.7_

  - [x] 11.3 Write unit and a11y tests for the export sheet
    - Extend the export tests under `tests/app/`: rows only for `wav` stems and none for a withheld stem; `wavSeconds` for the pipeline's size and for 44 bytes; the dialog has an accessible name and `aria-modal` semantics through `open`; checkable rows report `aria-checked`; Escape with the confirmation showing leaves the sheet open; progress and "2 of 5" text; a closed sheet's export keeps running in `exportRun`; the not-available message has zero rows and zero downloads; the a11y scan passes. P21 and P22 files are not edited
    - _Requirements: 7.4, 7.5, 7.7, 7.8, 7.10, 7.11, 8.11_

  - [x] 11.4 Finish the stylesheets and the legacy list
    - Make `export.css`, `shop.css`, `turntable.css`, `seance.css` and every component style read tokens only, empty the `KNOWN_LEGACY` list in `tests/app/build/colour-literals.test.ts` and assert it is empty
    - Run `npx vitest --run tests/app/build` and fix every literal the scan finds
    - _Requirements: 1.1, 1.10_

- [x] 12. Checkpoint - App and tests are green
  - Run `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`
  - Ensure all tests pass, ask the user if questions arise.

- [x] 13. Real-browser checks on the running Dev_Server
  - [x] 13.1 Write the browser check script
    - Create `scripts/check-browser.ts`, run with `tsx`, driving installed Edge through `playwright-core` against `http://localhost:5173` only. It starts no server, blocks and records any request to another origin, and writes screenshots to `.kiro/specs/shop-redesign/checks/` named `<screen>-<width>x<height>.png` (`shop-floor`, `turntable`, `seance-table`, `export-sheet`) and a machine-readable `.kiro/specs/shop-redesign/checks/results.json`
    - For each of the 12 combinations (four screens at 1280 x 800, 768 x 1024 and 360 x 780) record `scrollWidth`, `clientWidth` and pass or fail; at 1280 x 800 on the Turntable record whether "Summon the spirits", "Leave an offering" and the clean / with-dust switch each lie fully inside the viewport at scroll top; at each size record the Summon and Leave an offering positions
    - On `columbia-14093-d-down-home-blues` Seance_Table: confirm a Phrase_Selection exists before any user action and all 8 pads are `data-state="ready"`, record its start and end; hit each of the 8 pads once by click and once by key (16 hits) and record per hit whether `data-flash` appeared within 50 ms and whether the pad meter or an analyser shows a peak above 0.001; drag across a lane for at least 80 ms and confirm the selection equals the dragged range within 10 ms and differs from the preselection; confirm one greyed lane per listed `withheld` kind with the text "didn't separate cleanly yet" and no waveform
    - Use only the Dev_Server's existing catalog. If no Cleared_Record with a `withheld` list exists, record that check as not run with the reason
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 12.2_

  - [x] 13.2 Run the checks and record the results
    - Run `npx tsx scripts/check-browser.ts` from PowerShell. If `localhost:5173` is not reachable, write in `.kiro/specs/shop-redesign/notes.md` that the check did not run and why, start no server, and leave this task open
    - Write the results into `.kiro/specs/shop-redesign/notes.md` under "Browser checks": the 12 scroll-width and client-width pairs with pass or fail, the three Turntable controls, the 16 pad hits, the preselection, the drag, and the greyed lanes. Confirm the 12 screenshots exist in `checks/`
    - Any failing or impossible check is named in the notes with its reason or measurement, and the task stays open. Fix a failure that comes from this spec's own code (return to the matching task), re-run, and record the re-run
    - _Requirements: 3.1, 3.10, 5.19, 8.1, 8.2, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10_

- [x] 14. Final guard rails
  - [x] 14.1 Guard-rail review and final run
    - Run `git status --short src/rights tests/rights` and `git diff --stat -- src/rights tests/rights` and confirm both print nothing: no added, modified, renamed or deleted file under those two folders. Paste the empty output into `.kiro/specs/shop-redesign/notes.md` under "Guard rails"
    - Confirm no commit was made (`git log -1 --format=%H` equals the hash recorded at the start in the notes, or `git status` shows the changes uncommitted), no `cf deploy` and no `--remote` was run, no Wrangler file exists (`Get-ChildItem -Recurse -Filter "wrangler*" -Exclude node_modules`), and no package.json script uses bash-only syntax
    - Run `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle` and `npm run check:licenses`; confirm the bundle check finds no `__GRAMOPHANTOM_DEV_ONLY__` string, and the license check lists both typefaces with SIL Open Font License; confirm the P10, P12, P13, P20, P21 and P22 test files are unchanged in `git diff` and pass
    - Review every file added or changed by this spec (`git status --short` list) for a slur, an artist photo or a label logo: search the changed text for offensive strings by reading the files, list `src/` and `.kiro/specs/shop-redesign/checks/` for image files that are not the 12 screenshots, and look at the screenshots for a photo or logo. Record the result as pass or fail with the files reviewed
    - The owner reviews and commits.
    - _Requirements: 8.10, 12.1, 12.2, 12.3, 12.4, 12.6, 12.7, 12.8, 12.9_

## Notes

- No task carries the `*` optional marker: every test in the design is a required task, as in the record-shop plan. Property tests for the pure modules are required.
- Each task references specific requirement criteria. Each property task carries its design property number, P-ID and the criteria it validates. P28 to P33 are the numbers the requirements fix; check `tests/` for `^P<N>-` before adding any property.
- Pure module tests run in the `node` Vitest project; `tests/worker/**` runs in workerd.
- Task 1.3 and task 13.2 depend on the Dev_Server at `localhost:5173`. They do not start it. If it is down they record why and stay open, and later tasks continue.
- Task 1.2 may be written before `playwright-core` exists; task 6.1 is the only install task.
- Gaps recorded in the design to be written into `notes.md` when implemented: G-1 (lane eligibility I-1, only if H1 is confirmed), G-2 (Enter moves the selection to another lane), G-3 (beats outside the track are dropped before preselection).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1", "2.3"] },
    { "id": 4, "tasks": ["2.2", "2.4", "2.7"] },
    { "id": 5, "tasks": ["2.5", "2.6", "2.8"] },
    { "id": 6, "tasks": ["4.1", "4.2"] },
    { "id": 7, "tasks": ["4.3", "4.4", "4.5"] },
    { "id": 8, "tasks": ["4.6", "4.7", "4.8"] },
    { "id": 9, "tasks": ["4.9", "4.10"] },
    { "id": 10, "tasks": ["4.11"] },
    { "id": 11, "tasks": ["6.1"] },
    { "id": 12, "tasks": ["6.2", "6.3"] },
    { "id": 13, "tasks": ["6.4", "6.5", "6.6"] },
    { "id": 14, "tasks": ["7.1", "7.3"] },
    { "id": 15, "tasks": ["7.2", "7.4", "8.1", "8.2"] },
    { "id": 16, "tasks": ["8.3"] },
    { "id": 17, "tasks": ["8.4", "9.1"] },
    { "id": 18, "tasks": ["9.2", "10.1"] },
    { "id": 19, "tasks": ["10.2"] },
    { "id": 20, "tasks": ["10.3"] },
    { "id": 21, "tasks": ["10.4"] },
    { "id": 22, "tasks": ["10.5"] },
    { "id": 23, "tasks": ["10.6", "11.1"] },
    { "id": 24, "tasks": ["11.2"] },
    { "id": 25, "tasks": ["11.3", "11.4"] },
    { "id": 26, "tasks": ["13.1"] },
    { "id": 27, "tasks": ["13.2"] },
    { "id": 28, "tasks": ["14.1"] }
  ]
}
```


## Look v2 tasks

Standing constraints are the ones above, plus: `src/rights/` and `tests/rights/` are not touched; no deploy; every `cf` data command carries `--local`; no downloads except npm packages; no commit.

- [x] 20. Look v2: spec and steering
  - [x] 20.1 Rewrite `.kiro/steering/design-language.md` with the new tokens, type and motifs
  - [x] 20.2 Add the "Look v2" section to `design.md`
  - [x] 20.3 Record the four typefaces in `.kiro/specs/record-shop/license-notes.md` and run `npm run check:licenses`

- [x] 21. Look v2: tokens, fonts, shared pieces
  - [x] 21.1 Install the Fontsource packages for Bodoni Moda, Big Shoulders Display and IBM Plex Mono; remove Fraunces; update `scripts/check-licenses.ts`
  - [x] 21.2 New `tokens.css` and `fonts.css`; base rules for the new motion; contrast tests for the new token pairs in `tests/app/colour.test.ts`
  - [x] 21.3 `RecordLabel`, `RecordMark`, the new `Sleeve`, brass buttons and the mini player in the new look

- [x] 22. Look v2: shop floor
  - [x] 22.1 `lib/featured.ts` (curated list, then the first cleared record with a voice stem)
  - [x] 22.2 Live countdown from the arriving records' free-on dates (`nextUnlockMs`)
  - [x] 22.3 Header, hero with Tonight card and big 78, countdown band with sealed sleeves and "and N more", crate tabs, spirit filters, shelf, "Why it's free" strip
  - [x] 22.4 Catalogue number without the label company on drawn labels (`catalogNumberOnly`)

- [x] 23. Look v2: record page
  - [x] 23.1 Plinth, spinning record, brass tone arm, play and pause button, the cleaned / with the crackle switch
  - [x] 23.2 Spirits waiting row with dashed withheld pills (kinds only)
  - [x] 23.3 Read `evidence` in the client; `lib/whyFree.ts` and the "Why it's free" card from stored evidence and the gate's rule text; test that the rule text matches `src/catalog/provenance.ts`

- [x] 24. Look v2: séance table
  - [x] 24.1 Brass plate transport (sticky), back-to-start button, phone transport with More
  - [x] 24.2 Glowing lanes, phrase highlight with tag, greyed hatched withheld lanes ("didn't come through cleanly"), phone lane head rows
  - [x] 24.3 Bakelite pads with the lit state
  - [x] 24.4 Drum roll on cream paper with punched holes, beats of four, moving column; "Clear the roll"
  - [x] 24.5 Pads / Drum roll switch on phones

- [x] 25. Look v2: export sheet and everything else restyled; tests updated for the new markup and text

- [x] 26. Look v2: checks
  - [x] 26.1 `scripts/look-v2-shots.ts` and screenshots `checks/look-v2-<screen>-<size>.png` for Down Home Blues, Cecilia and Silver Threads at 1280 x 800, 768 x 1024 and 360 x 780
  - [x] 26.2 `npm test`, `npm run typecheck`, `npm run check:bundle`, `npm run check:browser`, `npm run check:licenses`
