# Spike notes (tasks 6.1 to 6.3)

Summary (task 6.3, 2026-11-22): the owner ran all five panels in Chromium 156.0.8078.100 (visible, real click on "Run all panels", Windows 11). Four panels held and panel 1 failed for one reason only. **Held:** panels 2 (Signalsmith scheduling), 3 (offline render), 4 (pitch) and 5 (timing), and every part of panel 1 except the context count. **Failed:** `import("tone")` constructed 1 `AudioContext`, where the design expected 0. **Decision (owner, accepted):** Tone's `index.js` evaluates `getContext().transport` at import, which builds one Tone-owned `AudioContext`; `Tone.setContext(native, true)` disposes it. It makes no sound and exists only when the séance table's lazy engine chunk loads, so requirement 3.9 holds (no audio starts until play or a pad). **The design's fallbacks do not apply** (Tone on its own wrapper context with a clock offset; recorded real-time pad pre-render; pads at unlocked rates only). The native-context path stays. `design.md` now says "expect 1, closed at once", and task 10.4 requires a unit test, with a fake Tone module, that the stray context is closed after `setContext(native, true)`. Signalsmith finding: `inputTime` can step back by up to about 0.09 s right after `schedule()` (reporting quirk), and every node method returns a Promise, including `latency()`. **Firefox and Safari: not run** (not available on the owner's machine); manual task 14.9 covers them. The owner gave numbers, not raw JSON, so the JSON blocks say so.

## How to run

The page is static, so it needs no Worker. This replaces the `cf dev` wording in task 6.2: the spike has its own small Vite config (`scripts/spike/vite.config.ts`, no Cloudflare plugin, port 5199) and the root `vite build` never sees it.

1. Open PowerShell 7 in the repo root: `cd C:\Nick\Kiroween\gramophantom`.
2. Run `npm run spike`. Vite prints `Local: http://localhost:5199/`. Leave the window open. The port is fixed, so if it is busy the command fails instead of picking another port.
3. Open `http://localhost:5199/` in the browser under test (Chrome, Firefox, Safari). `localhost` counts as a secure context, which the AudioWorklet needs. Safari only runs on a Mac or iPhone, so it needs the repo and `npm run spike` on that machine. Opening this PC's address from there is not a secure context and fails panels 1 and 2. If Safari is not available, write "not run" in its rows.
4. Turn the volume down. Panels 1, 2 and 5 are audible for a second or two. Nothing plays until a button is pressed.
5. Press **Run panel 1**, wait for PASS or FAIL, then panels 2 to 5 in order (or **Run all panels**). Each panel takes 0.1 to 5 seconds.
6. Press **Show all results as JSON**. It fills the box at the bottom and tries to copy it to the clipboard.
7. Paste that JSON into the matching browser section below, add the date and the browser version, and write the verdict next to it. Do not edit a FAIL into a PASS.
8. Stop the server with Ctrl+C.

Panel 1 must run before anything else in a fresh tab, because it counts the `AudioContext` constructor calls made by `import("tone")`. If another panel ran first, the page still reports the count it recorded at the first import.

Used for the agent's own check only: `http://localhost:5199/?auto=1` runs all panels on load. It works only where the browser allows audio without a click.

## What the page checks

| Panel | Pass when |
| --- | --- |
| 1. Tone on a native context | `import("tone")` constructs 0 `AudioContext`; `Tone.setContext(native)` constructs none and is used; `Transport`, `Sequence` (4 steps, 0.25 s apart at 120 BPM), `MembraneSynth`, `NoiseSynth` and `MetalSynth` reach the output; a Signalsmith node builds on the same context and has the expected methods |
| 2. Signalsmith scheduling | `schedule({ output, rate })` without `input` continues (no restart); input time moves at 1 then √2 (±10%); `setUpdateInterval(0.05)` delivers about every 50 ms; `stop()` halts it; `latency()` is reported |
| 3. Offline render | A Signalsmith node inside an `OfflineAudioContext` renders a 1 s phrase at √2; voiced length is phrase ÷ rate (±60 ms); all 8 slices carry sound; setup plus render under 2 s |
| 4. Pitch | 440 Hz sine stretched offline at 1/√2, 1 and √2 stays within 10 cents (zero-crossing meter, checked on the unstretched sine first) |
| 5. Timing | Tone drum steps (90 BPM) and a 120 BPM click track stretched to 90 BPM, started from one context time and recorded; every onset offset within 10 ms |

## Read from the source before any run

- `node_modules/tone/build/esm/index.js` evaluates `export const Transport = getContext().transport;` at import time. `getContext()` builds a Tone-owned `Context` (a new `AudioContext`) when none exists. So `import("tone")` is expected to construct one `AudioContext`, not zero. The design's "expect 0" is therefore at risk. Panel 1 reports the count, and then calls `Tone.setContext(native, true)`, which disposes the stray context.
- signalsmith-stretch: the default export is the async factory `SignalsmithStretch(ctx, ?options)`. Every method on the node returns a Promise, including `latency()` (the README says it returns seconds; it is a Promise in the shipped code). `addBuffers(arrays, ?transferList)` takes a second argument as a transfer list. `start(when, offset, duration, rate, semitones)` is a wrapper over `schedule`. `schedule` without `input` computes `input` from the previous segment.
- The first `time` message that a `schedule()` call posts reports the position without the node's input latency, and later messages include it. So a small step backwards (under about 0.1 s) in `inputTime` right after a `schedule()` call is a reporting quirk, not a restart.

## Agent's check (not the owner's run)

Run by the agent in headless Microsoft Edge 157 (Chromium) on Windows through the Chrome DevTools protocol, with `--autoplay-policy=no-user-gesture-required`, using `?auto=1`. It confirms the page loads and the panels run. It does not replace the owner's runs in a real, visible Chrome, Firefox and Safari.

| Panel | Result | Notes |
| --- | --- | --- |
| 1 | **FAIL** | `import("tone")` constructed 1 `AudioContext` (as predicted from the source). Everything else passed: `setContext(native)` constructed 0 more, Transport and Sequence stepped 0.25 s apart, all three synths reached the output, the Signalsmith node built on the same context, `latency()` 0.12 s |
| 2 | PASS | Slope 1.003 at rate 1 and 1.414 at rate √2; no restart; updates every 0.056 s; `stop()` held; largest step back 0.07 to 0.09 s (the reporting quirk above) |
| 3 | PASS | Voiced 0.706 s against 0.707 s expected; 8 slices all voiced; setup 13 ms plus render 21 ms |
| 4 | PASS | 1.73, 1.55 and 1.36 cents at rates 1/√2, 1 and √2 (the meter reads the plain sine at 0.0 cents) |
| 5 | PASS | Offsets between click and drum onsets −0.34, −0.34, 0.20, 1.52 and 0.05 ms; the click was a 6 ms burst |

Date: 2026-11-22.

## Panel 1: Tone on a native context

| Browser | Version | Date | Verdict | Notes |
| --- | --- | --- | --- | --- |
| Chrome | Chromium 156.0.8078.100 (Claude desktop browser pane, Windows 11) | 2026-11-22 | **FAIL (one reason)** | `import("tone")` constructed 1 `AudioContext` (accepted; closed at once by `setContext(native, true)`). Passed: `setContext(native)` constructed 0 more, `rawContext` is the native one, 4 steps 0.25 s apart, all three synths reached the output, Signalsmith built on the same context, latency 0.12 s |
| Firefox | | | not run | Not available on the owner's machine; see task 14.9 |
| Safari | | | not run | Not available on the owner's machine; see task 14.9 |

JSON:

```text
Chrome: the owner reported the numbers above, not raw JSON. Firefox, Safari: not run.
```

## Panel 2: Signalsmith scheduling

| Browser | Version | Date | Verdict | Notes |
| --- | --- | --- | --- | --- |
| Chrome | Chromium 156.0.8078.100 (Claude desktop browser pane, Windows 11) | 2026-11-22 | **PASS** | Slopes 1.000 and 1.414, largest step back 0.068 s, updates every 0.056 s, `stop()` held |
| Firefox | | | not run | Not available on the owner's machine; see task 14.9 |
| Safari | | | not run | Not available on the owner's machine; see task 14.9 |

JSON:

```text
Chrome: the owner reported the numbers above, not raw JSON. Firefox, Safari: not run.
```

## Panel 3: Signalsmith in an OfflineAudioContext

| Browser | Version | Date | Verdict | Notes |
| --- | --- | --- | --- | --- |
| Chrome | Chromium 156.0.8078.100 (Claude desktop browser pane, Windows 11) | 2026-11-22 | **PASS** | Voiced 0.7063 s against 0.7071 s, 8 slices voiced, setup 13 ms plus render 25 ms |
| Firefox | | | not run | Not available on the owner's machine; see task 14.9 |
| Safari | | | not run | Not available on the owner's machine; see task 14.9 |

JSON:

```text
Chrome: the owner reported the numbers above, not raw JSON. Firefox, Safari: not run.
```

## Panel 4: Pitch holds under stretch

| Browser | Version | Date | Verdict | Notes |
| --- | --- | --- | --- | --- |
| Chrome | Chromium 156.0.8078.100 (Claude desktop browser pane, Windows 11) | 2026-11-22 | **PASS** | 1.73, 1.55 and 1.36 cents |
| Firefox | | | not run | Not available on the owner's machine; see task 14.9 |
| Safari | | | not run | Not available on the owner's machine; see task 14.9 |

JSON:

```text
Chrome: the owner reported the numbers above, not raw JSON. Firefox, Safari: not run.
```

## Panel 5: Drum steps against a stretched click track

| Browser | Version | Date | Verdict | Notes |
| --- | --- | --- | --- | --- |
| Chrome | Chromium 156.0.8078.100 (Claude desktop browser pane, Windows 11) | 2026-11-22 | **PASS** | Offsets -0.36, -0.48, 0.54, -0.98 and 0.07 ms; max 0.98 ms |
| Firefox | | | not run | Not available on the owner's machine; see task 14.9 |
| Safari | | | not run | Not available on the owner's machine; see task 14.9 |

JSON:

```text
Chrome: the owner reported the numbers above, not raw JSON. Firefox, Safari: not run.
```

## Not covered by the five panels

- `ws.load("", [peaks], duration)` is checked only at the type level (`scripts/spike/regions-import.ts`). Whether it draws without a source, and whether `load(url, peaks, duration)` on the same `currentSrc` keeps the stream, are runtime questions (design item 3) that no panel runs yet.
