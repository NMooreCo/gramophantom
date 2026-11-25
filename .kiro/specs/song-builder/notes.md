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
