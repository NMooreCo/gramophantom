# Manual checks (task 14)

Results for the browser checks of the record-shop spec. A fail is recorded as found. Nothing here
was run with `--remote`, nothing was deployed and nothing was committed.

**How the 2026-11-22 run was made.** The local `cf dev` server was already running on
`http://localhost:5173`. Real stems already existed in local D1 and R2, so the fixtures were **not**
seeded (see 14.1). An agent drove a headless Chrome 157.0.8103.79 (Windows 11, no audio device,
desktop at 1280 px and a 360 px mobile emulation) over the DevTools protocol with a throwaway script
kept outside the repo. That covers what code and the DOM can show. Everything marked **MANUAL NOTE**
needs a person, a real device or ears and is left open for the owner.

Records used: `columbia-425-d-cecilia` (voice, band, clean, dust; 95.54 BPM) and
`columbia-476-d-maple-leaf-rag` (band, clean, dust; 124.48 BPM).

## Commands

```powershell
# Owner's terminal, repo root. Local mode only; never --remote.
cf dev

# Fixtures (task 14.1): three generated WAVs in .cloudflare/fixtures/ (git-ignored)
npx tsx scripts/make-fixture-stems.ts

# Spike page (task 14.9 and the pitch panel of 14.5), http://localhost:5199/
npm run spike
```

## 14.1 Fixtures and seeding

`scripts/make-fixture-stems.ts` writes, all stereo, 16-bit, 44,100 Hz:

| File | Content | Length |
| --- | --- | --- |
| `band-click-120bpm.wav` | 120 BPM click track, bar-line click higher | 8.0 s |
| `voice-sine-440hz.wav` | 440 Hz sine with 10 ms fades | 8.0 s |
| `phrase-eight-tones.wav` | eight tones (262 to 523 Hz), 0.5 s each | 4.0 s |

Run on 2026-11-22; the files exist locally. They are generated, not real audio.

**Seeding was not done and is no longer needed**, because real stems for two cleared records are
already in local D1 and R2. If a fixture-only record is ever wanted, the steps are below. Run them
only after the owner agrees, with `--local` only.

1. Pick one record already cleared in local D1 **that has no real stems** (stems are unique per side, kind
   and format, so a fixture would collide with, or replace, real ones). Write a manifest for the three fixtures with model
   `fixture-generator`, version `0`.
2. `npm run catalog:publish` against that manifest (local only).
3. Set the tempo, after confirming the argument form with `cf d1 raw --help`:
   `cf d1 raw DB-gramophantom --local --command "UPDATE stems SET tempo_map_json = '{\"medianBpm\":120}' WHERE side_id = '<id>' AND status = 'published'"`
4. Remove afterwards, also local only: `cf d1 raw DB-gramophantom --local --command "DELETE FROM stems WHERE model = 'fixture-generator' AND side_id = '<id>'"`
   (check the column names with `cf d1 raw DB-gramophantom --local --command ".schema stems"` first),
   delete the matching local R2 objects, then delete `.cloudflare/fixtures/`.

The fixtures never go into `data/catalog/launch-catalog.json` and never into any remote store.

## 14.2 (a) Click to sound under 500 ms

| Field | Value |
| --- | --- |
| Date | 2026-11-22 |
| Browser | Headless Chrome 157, Windows 11, no audio output device (agent run) |
| Record | `columbia-425-d-cecilia`, original |
| Method | Tone arm clicked 10 times per width, 1.5 s apart, readout read after each |
| Desktop 1280 px | 30, 43, 43, 43, 45, 44, 43, 43, 43, 44 ms. Min 30, median 43, max 45 |
| Phone width 360 px | 26, 43, 43, 43, 43, 44, 44, 43, 43, 44 ms. Min 26, median 43, max 44 |
| `preload="auto"` | Honoured by Chrome: the element reports `preload = "auto"` and `readyState = 4` at the first drop |
| Result | **PASS in this environment** (first drop and median under 500 ms) |

**MANUAL NOTE.** The headless run has no real output device, so `outputLatency` adds nothing. The
real number depends on the owner's audio output (Bluetooth adds a lot) and on a real phone, where iOS
Safari does not prefetch audio. Repeat on the owner's desktop Chrome and a real phone and fill in:

| Device and output | Min | Median | Max | Pass |
| --- | --- | --- | --- | --- |
| | | | | |

## 14.3 (b) Stream and seek a real original from local R2

| Field | Value |
| --- | --- |
| Date | 2026-11-22 |
| Browser | Headless Chrome 157 (only browser tried) |
| File | `/audio/columbia-425-d-cecilia/original` (7,525,513 bytes, `audio/mpeg`, 188.07 s) |
| Range requests | `bytes=0-1023` gives 206 with `Content-Range: bytes 0-1023/7525513`; `bytes=4000000-4001023` gives 206; suffix `bytes=-512` gives 206 `bytes 7525001-7525512/7525513`; no Range gives 200. `Accept-Ranges: bytes` on all |
| Header | `Cache-Control: no-store` (unchanged, as the spec requires) |
| Playback and seeking | Played from the start, then seeked to 70 %, 20 % and 90 %: each landed within 1.5 s of the target, never paused, `readyState` stayed 4 |
| Network tab | **Not observed.** The element's media requests did not reach the DevTools network events in this run, so 206 re-requests from the element itself are unconfirmed. `buffered` already covered the whole 188 s after 2.5 s, which suggests the browser fetched the file in full, so seeking never needed a new request |
| Result | **PASS for the route and for seeking in Chrome**; element-level Range behaviour **not confirmed** |

**MANUAL NOTE.** Open DevTools, Network, filter "Media", play and seek in Chrome, Firefox and Safari,
and note whether 206 responses and re-requests appear and whether re-buffering is smooth under
`no-store`. If a browser cannot seek, tell the owner: the fix is a Worker header change outside this spec.

| Browser | 206 seen | Seek smooth | Notes |
| --- | --- | --- | --- |
| Chrome (headed) | | | |
| Firefox | | | |
| Safari | | | |

## 14.4 (c) Drum kit and stems stay in time, by ear

**MANUAL NOTE. Not run: needs listening.** Steps, with the fixture or a real locked stem:

1. Lock the band at session tempos 90, 120 and 160 (the 120 BPM click fixture, or Maple Leaf Rag at 124.48 BPM).
2. Kick on steps 1, 5, 9 and 13. Play 60 seconds and listen for drift or a flam.
3. Change the tempo while playing. Note whether any step is skipped.

What code could show: Play and the Lock toggle ran without any page or worklet error in headless
Chrome after the `numberOfInputs` fix (below).

| Session tempo | Kick and click together | Drift in 60 s | Step skipped on tempo change | Pass |
| --- | --- | --- | --- | --- |
| 90 | | | | |
| 120 | | | | |
| 160 | | | | |

## 14.5 (d) Stretch sounds right and pitch holds

The spike page's pitch panel (task 6.1) already ran today in Chromium 156 (see `spike-notes.md`,
panel 4): **1.73, 1.55 and 1.36 cents** at rates 1/√2, 1 and √2, against a limit of 10. Not re-run.

**MANUAL NOTE.** Still needs a person: lock `voice-sine-440hz.wav` (or a real stem) at session tempos
that give each end of the range, and listen for a steady pitch. Real-voice pitch is in `deferred-checks.md`.

| Rate | Offset (cents) | Pass |
| --- | --- | --- |
| 1/√2 | 1.73 (spike, 2026-11-22) | pass |
| 1 | 1.55 (spike, 2026-11-22) | pass |
| √2 | 1.36 (spike, 2026-11-22) | pass |
| Listening at both ends | | |

## 14.6 (e) Chop pads from the keyboard

Run on `columbia-425-d-cecilia`, voice track, 2 s to 6 s phrase. Pad playback was counted by wrapping
`AudioBufferSourceNode.start`.

| Check | Result |
| --- | --- |
| Pads disabled before a phrase is sliced | Yes |
| Slicing 1.00 s to 1.05 s (50 ms) | Refused: "The phrase must be at least 80 ms long."; pads stay disabled |
| Slicing 2 s to 6 s | Pads enabled |
| Key `A`, one press | 1 source started |
| Key `S` held with two auto-repeat events | 1 source started (no repeat) |
| Typing `d` and `k` in the Start field | 0 sources started |
| Ctrl+`J` | 0 sources started |
| After Lock on both tracks, key `F` | 1 source started, pads not busy |
| Result | **PASS** for the keyboard rules |

**MANUAL NOTE.** Not checked: playing the pads by pointer, by ear, the under-50 ms latency (needs a
screen and audio recording or a tap-to-sound comparison), and that the slices sound right.

| Latency under 50 ms, unlocked | Latency under 50 ms, locked | Pointer works |
| --- | --- | --- |
| | | |

## 14.7 (f) Keyboard, screen reader, 360 px and reduced motion

Agent run at 360 px (mobile emulation), headless Chrome 157.

| Screen | Horizontal scroll at 360 px | Unnamed controls | Visible focus on the first 6 Tab stops |
| --- | --- | --- | --- |
| Shop floor | none (scroll width 360) | none of 18 | 3 px solid outline on every stop |
| Turntable | none | none of 7 | 3 px solid outline on every stop |
| Séance table | none (the grid scrolls inside its card) | none of 102 | 3 px solid outline on every stop |
| Export sheet | none | none of 7 | 3 px solid outline on every stop |

Reduced motion (`prefers-reduced-motion: reduce`): the ribbon animation is `ribbon-fade`, 0.2 s with no
delay (normal motion: `ribbon-rise`, 0.9 s); the tone arm transition is 0 s; no dust animation was found by
class name. Result: **PASS** for these.

Ribbon buttons: at 470 px and 360 px the Solo, Mute and Lock buttons now sit inside the ribbon (they
wrap to a second row at 360 px). Fixed on 2026-11-22.

**MANUAL NOTE.** Not run: completing each screen's main task with the keyboard alone, the NVDA pass
(needle state, step grid, solo and mute, tempo message, pads, dialog), a real phone, and a look at the
dust under reduced motion.

| Screen | Keyboard only | NVDA unlabelled or silent | Notes |
| --- | --- | --- | --- |
| Shop floor | | | |
| Turntable | | | |
| Séance table | | | |
| Export sheet | | | |

## 14.8 (g) Export flow end to end

Run on `columbia-425-d-cecilia`, voice and band selected, headless Chrome 157, downloads saved to a
temporary folder.

| Check | Result |
| --- | --- |
| US dialog before any request | Dialog open; no `/api` or `/audio` request had been made |
| Decline | Dialog closed; still no request; both Stems still selected |
| Confirm | Requests in order: provenance, voice WAV, band WAV |
| Provenance saved first and matches the route text | Yes, identical to `GET /api/records/columbia-425-d-cecilia/provenance?us=confirmed` (8,844 bytes) |
| WAVs byte for byte | voice `7ade800b…9d22` and band `f81f0964…2116`, each 27,082,692 bytes, identical SHA-256 to the files served by `/audio/…?format=wav` |
| File names | `Art Gillham - Cecilia - 1925 - voice.wav`, `… - band.wav`, `… - provenance.txt` |
| Result | **PASS** |

Full hashes: voice `7ade800b91a7b0574a3d014e1ef36ee5069c0fad1c9dedca2ac5838365869d22`, band
`f81f09642dfdecb79646533c83909b856193d2f081f2fce053f0c2e0b6b42116`.

**MANUAL NOTE.** Not run: failing one Stem on purpose (stopping `cf dev` mid-download) and the retry,
because the dev server was in use; opening and saving the names on Windows; comparing against the
originals with `Get-FileHash` on the saved files in a headed browser.

| Stem failed on purpose | Retry worked | Names open on Windows |
| --- | --- | --- |
| | | |

## 14.9 (h) Spike in Firefox and Safari

Not run. Neither browser is available to the agent. Record the verdicts and numbers per panel in the
Firefox and Safari rows of `spike-notes.md`, and a line here.

| Browser | Date | Verdict | Notes |
| --- | --- | --- | --- |
| Firefox | | | |
| Safari | | | |

## Bugs found and fixed in this run (2026-11-22)

1. **"Uncaught TypeError: Cannot read properties of undefined (reading 'length')" on Play.** Cause:
   `createStretchNode` built the Signalsmith node with `numberOfInputs: 0`. With no inputs the browser
   passes `inputs[0]` as `undefined`, and the worklet's `process()` reads `inputs.length` while the node
   is inactive, so it threw on every render quantum. It never reached `window.onerror` because it was
   thrown in the AudioWorklet. Reproduced by building the node with 0 and 1 inputs: 0 inputs raised
   `processorerror` and the error in the worklet scope; 1 input was clean. Fix: `stretchNodeOptions()`
   in `src/app/engine/stretcher.ts` keeps one (unconnected) input. After the fix, Play, with and without
   Lock, logged nothing. Tests: `tests/app/engine/stretcher.test.ts`.
2. **Lock button past the ribbon's edge at about 470 px and 360 px.** The ribbon ends in a curve and the
   buttons sat 8 px from it. Fix in `seance.css`: the button group can shrink and wrap, and at phone
   width the ribbon has 1 rem side padding and smaller buttons. Checked from 320 to 560 px.
   Tests: `tests/app/screens/ribbon-layout.test.ts`.
