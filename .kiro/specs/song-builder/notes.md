# Song-builder notes

## Parity test scope

`tests/app/engine/bounce-parity.test.ts` runs on a stand-in Web Audio renderer (`tests/app/engine/standInAudio.ts`, 48 kHz, mono, sample-accurate gain/param automation, buffer and oscillator sources, summing). Its filters and compressor pass through. Node verifies that the real `createSynthPart`, driven live-style (real `synthPlayer` callback, tableCore's pad fade) and by the real `bounce()`, render the same synth and pad samples to within -60 dBFS RMS after one master-gain fit; that `offlineDrums` is deterministic, including inside a full bounce; that the render is audible and `peakGuard` holds it at or under -1 dBFS; and that Theremin note starts and stops have no sample jump above 0.5. Left to the browser check (task 18.x): live Tone drums versus `offlineDrums` (target -50 dBFS RMS, an `it.todo` in the test), real filter and compressor response, and real `OfflineAudioContext` suspend/resume behaviour. One observation, not changed: `releaseVoice` falls back to `cancelScheduledValues` where `cancelAndHoldAtTime` is missing (Firefox). A release scheduled ahead of time then ramps from the end of the attack, not from the note-off, so notes fade over their whole length there. The stand-in models the Chromium behaviour.

## Known gaps

- Task 9.5, R10.12 (Dance_Card playhead within 50 ms): `LiveDanceCard` reads `table.beatPosition()` on each animation frame, so the playhead moves smoothly and follows the audible position. The Bar count itself comes from the song player, which advances at the look-ahead (slightly before the Bar is heard). `fineBar` corrects this for the last 10 percent of a Bar, but the exact 50 ms bound is not measured; it needs a check in a browser.

## Checkpoint (task 11)

Commands, run from the repo root in PowerShell, in this order:

- `npm test`: pass. 172 test files passed, 1767 tests passed, 1 todo (1768 total), 105.85 s. No failures, no timeouts, no warnings. The bounce-parity `it.todo` is the one todo.
- `npm run typecheck`: pass (exit 0). `cf workers types` plus all four `tsc --noEmit` projects, no errors.
- `npm run check:bundle`: pass. Tone loads from `table-*` and the stretcher from `SignalsmithStretch-*`, both on demand. Review tool checked 22 built files for 3 markers and 194 source files for imports. Eager chunk is `index-*` only.
- `npm run check:licenses`: pass. The four typefaces are SIL OFL. Two allowed exceptions (`@img/sharp-win32-x64`, `@img/sharp-wasm32`, accepted by owner, dev-time only).
- `npm run build`: pass (exit 0), 1091 modules, built in 659 ms. Largest chunks: `index-*.js` 432 kB, `table-*.js` 358 kB.
- check:bundle ran before this build, as ordered, so it checked the build from before this checkpoint. Not re-run after.

No source code was changed.

Screenshots: Dev_Server at `http://localhost:5173/` returned 200. I ran `npx tsx scripts/look-v2-shots.ts seance-down-home-blues`. The first run's output was swallowed by the shell, so I re-ran it and it printed OK for all three sizes. I copied the images to `.kiro/specs/song-builder/checks/`, then restored the three originals from a temp folder. `git status --short .kiro/specs/shop-redesign/checks` printed nothing, so that spec's evidence is unchanged.

- `.kiro/specs/song-builder/checks/desk-down-home-blues-1280x800.png` (1280x2023)
- `.kiro/specs/song-builder/checks/desk-down-home-blues-768x1024.png` (not opened)
- `.kiro/specs/song-builder/checks/desk-down-home-blues-360x780.png` (360x1842)

What they show:

- 1280x800: transport bar, then the Scene_Strip with 8 tabs (A named "A" and selected, B to H "empty" with dashed edges) and a row of Duplicate, Rename, Clear, Delete, Undo (disabled), Bounce scene. Below are the lanes (voice, band, cornet, piano, a hatched "tuba didn't come through cleanly" lane, a muted original). Under them are the Pads panel and the Drum roll panel (16-step roll with Record and Undo take, plus the Pad_Step_Row). Then an "Add part" panel (the Synth part area, empty) and a song panel with Play song, Stop, Add section, Bounce song and "No sections yet". No overflow or broken layout. The desktop view shows all panels stacked at once, with no desk tabs.
- 360x780: compact transport (play, Loop, tempo, More), the Scene_Strip wrapped to 3 rows of tabs, action buttons wrapped, lanes with head rows, then a desk tab bar (Pads, Drum roll, Synths, Dance card). Pads is selected and its panel is shown. The "Dance card" tab label wraps to two lines. The Synths and Dance card panels are not visible, since only the Pads tab is shown. No horizontal overflow was visible.
- Neither image shows an open Synths or Dance card panel. Task 18 needs to extend the script to capture them.

### Parity test scope: the four new engines (task 12.10)

`standInAudio.ts` now sums any node connected to an AudioParam into that param's value per sample, so music-box FM (modulator → gain → carrier.frequency) and the ether-pad LFO render instead of throwing. The stand-in's filters still pass through, so the ether-pad low-pass and the upright-bass pluck low-pass are not applied. `bounce-parity.test.ts` checks all four engines for live versus bounce difference under -60 dBFS RMS, peak above 0.001, and neighbour-sample jumps. One check could not be met as specified: for the **ether-pad**, the unfiltered sum of naive sawtooths has its own wrap jumps of about 0.5 at velocity 127, so "no jump above 0.5" cannot hold with a pass-through filter. The test instead requires the pad's jump at note start to stay under 0.5 (the 400 ms attack keeps it small) and the jump across note stop to be no larger than the pad's own sustain-phase jump, so the release adds no click. The real 0.5 limit on the filtered pad is left to the browser check (task 18.x). The other three engines meet 0.5 at start and stop and over the whole bar.

## Task 18.3: browser checks

`npm run check:browser` ran against localhost:5173: all 25 song-builder checks passed at 1280x800, 768x1024 and 360x780, and no request to another host was blocked.

The first run failed three checks at 360x780 (scene-b-synth-part-factory-preset, melodic-roll-note-by-keyboard, song-three-sections-play-in-turn). The cause was in the script: on phones the synth parts and the Dance_Card sit behind the Synths and Dance card tabs, and the script never opened them. `scripts/check-browser.ts` now clicks `#st-tab-synths` and `#st-tab-dance` on phone widths. No app change.

Bounce of Scene A (same at all three widths): WAV 48000 Hz, 24 bits, mono, peak -1.62 dBFS, ICMT present in LIST/INFO.

Results are in `.kiro/specs/song-builder/checks/results.json`. The run also rewrote `.kiro/specs/shop-redesign/checks/`; that folder was restored with `git restore` and is clean.

## Task 19.1: review of added and changed files
Scope: files added or modified since 0583299 (138 files committed, plus 33 modified and the untracked files in the working tree), 185 existing files checked.
- **Slurs:** none found. The new text is code, tests and factory preset names (for example "Candle Stub", "Cold Spot"), all read through. The repo has no slur word list, so none was written for the search.
- **Artist photos and label logos:** none. The new image files are 3-width screenshots of the app in `.kiro/specs/song-builder/checks/` and `desk-down-home-blues-*.png`; they are check output, not shipped assets. The only `<img` in the changed files is a fixture string in `tests/app/a11y/scan.test.ts` that tests the alt-text rule.
- **Colour literals:** none in any changed `.css`, `.ts` or `.tsx` outside `src/app/styles/tokens.css` (hex, `rgb()`, `hsl()` and the like). The only named-colour match is `type: "white"` for white noise in `src/app/engine/drums.ts`, which is a noise type, not a colour.
- **`any`:** none. The two matches for the word are in a comment (`src/app/api/types.ts`) and a test title (`P40`).
- No fixes were needed.

### Process notes
- Task 16.2: four CSS files (`seance.css`, `lanes.css`, `pads.css`, `surface.css`) had `720px` changed to `767px` by a PowerShell read, replace and write instead of the file tools. Checked in 19.1: the diffs for `lanes.css`, `pads.css` and `surface.css` are only the one-line `@media (max-width: 720px)` to `767px` change. `seance.css` has that change plus the agent's own file-tool edits. No `720px` remains.
- Task 17.4: a PowerShell `-replace` patched two regex references in `tests/app/components/desk-tabs.test.tsx`. Checked in 19.1: the file reads correctly. Its `@media \(max-width: 767px\)` regexes and the `720px` guard are well formed.

## Final verification (task 19.2)

- `git rev-parse --short HEAD`: 37e870b. `git log --oneline -3` unchanged. No commit made.
- `git status --short -- src/rights tests/rights` and `git diff --stat -- src/rights tests/rights`: empty.
- `git status --short -- .kiro/specs/shop-redesign/checks`: empty.
- No change to the P10, P12, P13, P20, P21, P22 tests, `fileName.ts`, `runExport.ts`, `exportSheet.ts`, `ExportSheet.tsx`, `ConfirmUs.tsx` or `seance.test.tsx`.
- No wrangler.toml, wrangler.json or wrangler.jsonc outside node_modules. No deploy or `--remote` run.
- `npm test`: 184 files passed, 1926 tests passed, 1 todo, 0 failed. The first run had one timeout (5000 ms) in `tests/app/build/review-tool.test.ts` under full-suite load. The file passed alone (10/10) and the full rerun was green.
- `npm run typecheck`: exit 0.
- `npm run build`: exit 0 (index JS 449.12 kB, table chunk 358.33 kB, SignalsmithStretch 99.17 kB, waveform 53.33 kB, CSS 79.17 kB).
- `npm run check:bundle` (after build): ok.
- `npm run check:licenses`: ok, only the owner-accepted sharp exceptions.

## Task 24.4: browser checks with a starter

`npm run check:browser` ran against localhost:5173 (no server started or stopped). Before each run `git status --short --untracked-files=all -- .kiro/specs/shop-redesign/checks` was empty. Each run rewrote 13 tracked files there (12 screenshots and `results.json`) and created no new files; `git restore` put them back and the status was empty again.

**First run:** 16 starter checks failed, all old song-builder checks passed.

- `starter:patch-browser-factory-audition-focus-return` at 1280x800 and 768x1024: after Close, focus was on the whole table, not on "Patch browser". App bug: `PatchBar.closeBrowser` focused the button while the modal dialog was still open, so the page behind it was inert and the focus call did nothing. Fix in `src/app/screens/SeanceTable/PatchBrowser.tsx`: Close and Escape now call `dialog.close()` before `onClose()`.
- `starter:controls-44px` at 1280x800 and 768x1024: three synth controls measured 24x24. They are the Mutation amount radios (Small, Medium, Wild). Each sits inside a `.pb-radio` label of at least 44 x 44 px, which is the actual touch target. Script fix: for a native radio or checkbox inside a label, the check now measures the label.
- 360x780, every check from `starter:summon-announcement` on: the starter confirmation dialog ("Replace your scenes and song?") blocked every click. At 360 px Scene A was already a snapshot holding the preselected phrase (tab text "Scene A", not "Scene A empty"), so the app asked before replacing it, as Requirement 19.12 says it should. At the two wider sizes Scene A was still empty when the starter was pressed, so no dialog appeared. Script fix: if the dialog opens, the check presses Replace and records `starterConfirmAsked`. Open for the owner: whether the snapshot of the preselected phrase should count as content (it makes a first-time phone visitor see the confirmation).

`npm test` (203 files, 2075 passed, 1 todo) and `npm run typecheck` (exit 0) passed after the app fix.

**Second run:** all 114 checks passed, including all 71 song-builder checks (8 old checks at each size, 15 starter checks at 1280x800 and 768x1024 and 16 at 360x780, plus no-other-host). No request to another host was blocked.

- Announcement at all three sizes: "Starter summoned: 4 scenes, 20 bars".
- Saved version at all three sizes: "Upright bass – Cellar Floor co 1" (Patch list 19 to 20). The base name "Cellar Floor copy" was cut to keep the name at 32 characters, as Requirement 20.9 says.
- Patch browser: 20 rows, 20 Audition buttons, 18 marked Factory, focus back on "Patch browser" after Close.
- Controls under 44 x 44 px: none (258 synth controls and 50 dance-card controls measured).
- Melodic roll box: `overflow-x: auto`, inside its panel (right edge 336 against 352 at 360 px; 1480 px of content in a 312 px box). Patch select at 360 px: right edge 319 inside the part's 336. Document scroll width equals client width at every size.
- The confirmation dialog appeared only at 360x780.

## Task 24.5: screenshot script

Dev_Server reachable at http://localhost:5173. `git status --short --untracked-files=all -- .kiro/specs/shop-redesign/checks` was empty before and after both runs.

Script fixes in `scripts/look-v2-shots.ts`: (a) the starter step now waits up to 3 s for the "Replace" button of `.dc-dialog` and presses it, instead of checking after 400 ms; (b) `measureSource` measures the wrapping `label` for a radio or checkbox (the 24x24 Mutation radios sit in a 44x44 label), as in `scripts/check-browser.ts`. No app change was needed.

`npx tsx scripts/look-v2-shots.ts --only song-builder-starter`: ALL PASS. `--only song-builder`: ALL PASS.

| Run | Shots | Overflow (scrollWidth = clientWidth) | Smallest control | Result |
| --- | --- | --- | --- | --- |
| song-builder-starter | synths, dance, browser at 1280x800, 768x1024, 360x780 | none | 97x44 (Audition), 105x44 (Duplicate, Play song) | 9 of 9 pass; at 360 the Patch select and Melodic_Roll fit |
| song-builder | synths, dance, bounce at the same sizes | none | 105x44 (Duplicate, Play song), 270x44 (Not now) | 9 of 9 pass |

Paths (all in `.kiro/specs/song-builder/checks/`): `song-builder-starter-{synths,dance,browser}-{1280x800,768x1024,360x780}.png`, `song-builder-starter-summary.json` and `.md`, `song-builder-{synths,dance,bounce}-<w>x<h>.png`, `song-builder-summary.json` and `.md`.

What the starter shots show:
- 1280x800 synths: "Spirit synths" heading, one Upright bass part (Cellar Floor), Melodic roll with the Patch bar below. Scene tabs read Intro, Verse (selected), Chorus, Break, then Scene E to H "empty". A transport bar overlaps the lower part of the full-page capture (sticky bar). Nothing is clipped.
- 1280x800 dance: "The dance card" with 6 numbered sections (Intro, Verse, Chorus, Break, Verse, Chorus); Section 2's options row open (Drums, Mute part 1 Cellar Floor, Fill on last bar).
- 1280x800 browser: Patch browser dialog grouped by engine (Upright bass heading shown), every row marked Factory with Audition and Duplicate.
- 360x780: same content stacked, tabs Pads / Drum roll / Synths / Dance card. The Melodic roll scrolls sideways inside its card, the Patch select fits, the Mutation radios sit in 44 px labels. The dance card shows 6 sections, with section 2's options open. The browser dialog fits the width. In the full-page captures the sticky mini transport sits mid-page, which is a capture artifact. The first (empty-state) heading rows are not clipped.

## Final verification (task 24.6)

- `git rev-parse --short HEAD`: `19865e0` (the tasks 12-19 commit, whose parent is `37e870b`). The expected `37e870b` is the earlier commit; HEAD moved on. Not a failure of the guard rails, noted for the owner.
- `git status --short -- src/rights tests/rights`: empty.
- `git diff --stat -- src/rights tests/rights`: empty.
- `git status --short --untracked-files=all -- .kiro/specs/shop-redesign/checks`: empty.
- P10, P12, P13, P20, P21, P22 test files, `fileName.ts`, `exportSheet.ts`, `runExport.ts`, `ExportSheet.tsx`, `ConfirmUs.tsx`, `seance.test.tsx`: none in `git status`.
- wrangler.toml/json/jsonc outside node_modules: none.
- `npm test`: 203 files passed, 2075 tests passed, 1 todo, 0 failed.
- `npm run typecheck`: green (app, worker, cli, spike configs).
- `npm run build`: ok. Client entry `index-BgrKnvpj.js` 470.96 kB (gzip 147.49 kB), `table-S6Q_BVLD.js` 358.55 kB (gzip 86.05 kB), `SignalsmithStretch-DjTVxuJv.js` 99.17 kB (gzip 44.38 kB), `waveform-B44tqKFm.js` 53.33 kB (gzip 15.47 kB), CSS 83.57 kB (gzip 14.72 kB), Worker bundle 842.73 kB (gzip 199.84 kB).
- `npm run check:bundle`: ok. Tone and the stretcher load only on demand.
- `npm run check:licenses`: ok, apart from the two accepted sharp LGPL dev-tooling exceptions.
- Scan of files changed since `37e870b` (110 files): no `: any`, `as any`, `<any>` or `any[]` in code (hits were prose in requirements.md, tasks.md and one test comment); no colour literals outside tokens.css; no slurs found (the only match for the word is a comment in `tests/app/generators.ts` saying none are held).
- No commit, no deploy, no `--remote`, no `npm install` and no dev-server start was run.

- better-songs superseded P45-starter-arrangement: the starter's melody/bass/key rules were replaced by Requirements 1-8 of better-songs (passage cutting, role assignment, light drums, no synth).
