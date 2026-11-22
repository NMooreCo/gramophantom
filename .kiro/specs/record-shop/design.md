# Design Document

## Overview

This design makes the four screens of the record shop work: the shop floor, the turntable, the séance table and the export sheet. The requirements are in `requirements.md`. The Catalog_API and Audio_Route they read are built (catalog-api spec) and stay as they are, apart from one additive field.

What exists today, read from the code:

| Area | State now |
| --- | --- |
| Shop floor | `ShopFloor.tsx` lists crates, the arriving shelf and a footer credit. It has no search box, no 10 s timeout, and no "Try again" on the arrivals shelf. |
| Turntable | `Turntable.tsx`, `ToneArm.tsx`, `usePlayer.ts`, `lib/playback.ts`. wavesurfer 8.1.0 `load(url)` fetches the **whole file as a blob** before playing, so the browser never streams with Range requests. There is no loading indicator and no readout. A 404 shows a "Try again" control. |
| Séance table | `SeanceTable.tsx`, `Ribbons.tsx`, `Desk.tsx`, `lib/seance.ts`. Solo and mute are real and tested. The grid has 4 rows (not 5), the pads and the tempo dial (40 to 200) are visual only. An arriving record shows the "not separated yet" message, not "not on the table". |
| Export | `Desk.tsx` has a disabled "Leave an offering" visual. There is no export route. `RecordDetail` drops the `rights` block. |
| Client | `api/client.ts` has `crates`, `crate`, `arrivals`, `record`. No `search`, no provenance, no timeout. `parseStem` drops unknown keys. |
| Worker | `GET /api/records/:id` lists stems as `{kind, format, bytes, url}`. The `stems` table has `tempo_map_json`, `musical_key`, `loop_points_json`, all NULL until the pipeline fills them. Nothing reads `tempo_map_json`. |
| Tests | `tests/app/` has `api/`, `lib/`, `screens/` (Vitest, node project, `renderToStaticMarkup` and element-tree walking; no jsdom, no Testing Library). fast-check 4.10.2 is installed. |

Decisions that shape everything else:

1. **Pure modules decide, thin impure wrappers act.** All math sits in `src/app/audio/` (timing, tempo, slicing) and two pure shop modules in `src/app/lib/`. Web Audio, Tone.js, the stretcher and wavesurfer sit in `src/app/engine/`, which no property test imports.
2. **One native `AudioContext` for the page**, created on the first click that needs sound, at a fixed 44.1 kHz. Tone.js is pointed at it with `Tone.setContext(native, true)` (the `true` disposes the stray context Tone builds at import, see "Open Decisions and Spikes"), and the stretcher worklet is built on it. This is the only way the drum kit, the stems and the chop pads share one clock, because `AudioWorkletNode` needs a native context and Tone's default context is a `standardized-audio-context` wrapper.
3. **The turntable streams.** wavesurfer is given a media element that already has its `src`. wavesurfer then never fetches the file for playback. The waveform is drawn from peaks decoded in the background.
4. **Chop pads play pre-rendered slice buffers**, not a live stretcher, so the 50 ms key-to-sound limit does not depend on the stretcher's latency.
5. **Tone.js and the stretcher load only when the séance table has Tracks to play.** The turntable and shop floor never load them.

## Architecture

```mermaid
flowchart TB
  subgraph Worker["Worker (additive change only)"]
    API["/api/records/:id  adds tempoBpm"]
    PROV["/api/records/:id/provenance"]
    AUD["/audio/:id/:kind  Range"]
    TEMPO["routes/tempo.ts  reads tempo_map_json"]
    API --> TEMPO
  end

  subgraph Main["Main chunk (React app)"]
    APP["App.tsx  hash router"]
    SF["ShopFloor"]
    TT["Turntable + ToneArm"]
    ST["SeanceTable (UI only)"]
    EX["ExportSheet"]
    CL["api/client.ts"]
    APP --> SF & TT & ST & EX
    SF & TT & ST & EX --> CL
  end

  subgraph Pure["Pure, no I/O (tested by fast-check)"]
    A1["audio/tempo.ts"]
    A2["audio/bars.ts"]
    A3["audio/grid.ts"]
    A4["audio/chop.ts"]
    A5["audio/peaks.ts"]
    L1["lib/exportSheet.ts"]
    L2["lib/fileName.ts"]
    L3["lib/playback.ts, seance.ts, search.ts"]
  end

  subgraph Engine["engine/ (impure wrappers)"]
    E1["room.ts  one AudioContext"]
    E2["needle.ts  media element + createMediaElementSource"]
    E3["waveform.ts  peaks + wavesurfer glue"]
    subgraph Lazy["Lazy chunk: loads when the table has Tracks"]
      E4["table.ts  transport, voices, mix"]
      E5["drums.ts  Tone kit"]
      E6["stretcher.ts  Signalsmith worklet"]
      E7["stems.ts  fetch + decode"]
    end
  end

  CL --> API & PROV
  TT --> E2 & E3
  E2 --> AUD
  ST --> E4
  E4 --> E5 & E6 & E7 & E1
  E7 --> AUD
  EX --> L1 & L2
  EX -->|"us=confirmed, then stems"| PROV
  EX --> AUD
  E4 --> A1 & A2 & A3 & A4
  TT --> L3
  ST --> L3
```

### Layer rules

- `src/app/audio/*.ts` and the two shop modules `src/app/lib/exportSheet.ts` and `src/app/lib/fileName.ts` import nothing from `src/rights/`, `src/catalog/`, `src/worker/`, React, Tone, wavesurfer or the stretcher. They may use `import type` from `src/app/api/`. A unit test enforces this (Testing Strategy, "Purity check").
- `src/app/engine/` is the only place that touches `AudioContext`, Tone, wavesurfer, the stretcher, `performance.now` and timers for audio. Screens call the engine; the engine calls the pure modules.
- `src/rights/` and `tests/rights/` are not touched. `src/catalog/` gets one type-only edit (`RecordResponse.stems[].tempoBpm?`).

### Where the export-offer function and the file-name function live

Both go in `src/app/lib/`, as `exportSheet.ts` and `fileName.ts`, not in `src/app/audio/`.

- They are shop logic, not audio timing. `lib/` already holds `playback.ts`, `seance.ts` and `text.ts`, which follow the same "pure state, no DOM" pattern.
- `audio/` then keeps one meaning: the math the engine schedules.
- The purity check scans both places, so nothing is lost by not using `audio/`.

### File-by-file change list

Kept unchanged: `src/app/main.tsx`, `vite-env.d.ts`, `components/` (Candle, CrateArt, Dust, Motif, Sleeve), `lib/text.ts`, `lib/tonearm.ts`, `lib/useLoad.ts`, `ShopFloor/Crate.tsx`, `Turntable/Platter.tsx`, `Turntable/Details.tsx`, `SeanceTable/Lamp.tsx`, everything in `src/rights/` and `tests/rights/`, and all existing Worker routes except `api.ts`.

| File | Change |
| --- | --- |
| `src/app/App.tsx` | Modified. Renders `ExportSheet` for the new `export` route. |
| `src/app/lib/route.ts` | Modified. Adds `{screen:"export"; id}`, `exportHash(id)`, and `/export` to the hash pattern. Hash routing stays (no router library; the Worker already serves `index.html` for unknown paths). |
| `src/app/lib/playback.ts` | Modified. Phases follow the media element: new actions `canplay`, `playing`, `waiting`. `drop` goes straight to `playing` when the element can already play, else to `loading`. Existing actions and `announcement`, `clock`, `versionLabel`, `audioPath` stay. |
| `src/app/lib/seance.ts` | Modified. Adds `StemSource`, `Track`, `tracksOf(stems)`, `TrackStatus`, `effectiveMix(mix, unavailable)`. `ribbonsOf`, `isAudible`, `toggleSolo/Mute`, `PREVIEW_RIBBONS` stay. |
| `src/app/lib/search.ts` | New, pure. `normalizeQuery(raw): string \| null` (trim, null when empty), `MAX_QUERY_UNITS = 100`. |
| `src/app/lib/exportSheet.ts` | New, pure. `exportOffer`, `exportControl`, `exportReducer`, `ruleWords`. |
| `src/app/lib/fileName.ts` | New, pure. `exportFileName`. |
| `src/app/audio/tempo.ts` | New, pure. Stem tempo check, Fold, Stretch_Rate, session tempo parse and clamp, lock text. |
| `src/app/audio/bars.ts` | New, pure. Bar length, scheduled playback seconds. |
| `src/app/audio/grid.ts` | New, pure. Pattern, voices at a step, step timing, keyboard cursor. |
| `src/app/audio/chop.ts` | New, pure. Phrase check, 8 Slices, frame ranges, Pad_Keys, key action, text-field test. |
| `src/app/audio/peaks.ts` | New, pure. `peaksOf(samples, buckets)` for waveforms. |
| `src/app/api/types.ts` | Modified. `StemInfo.tempoBpm?: number`, `RecordDetail.rights?`, `SearchResult`. |
| `src/app/api/client.ts` | Modified. See "API gaps". |
| `src/app/api/index.ts` | Modified. Re-exports the new types. |
| `src/app/engine/room.ts` | New. The one native `AudioContext`. |
| `src/app/engine/needle.ts` | New. The turntable's media element and its routing. |
| `src/app/engine/waveform.ts` | New. Peak decoding and wavesurfer glue (also used by the chop card). |
| `src/app/engine/clickToSound.ts` | New, **development only**. Measurement and readout data. |
| `src/app/engine/stems.ts` | New, lazy chunk. Fetch and decode stems. |
| `src/app/engine/stretcher.ts` | New, lazy chunk. Signalsmith wrapper, buffer and stretch voices, offline slice renderer. |
| `src/app/engine/drums.ts` | New, lazy chunk. Tone.js kit. |
| `src/app/engine/table.ts` | New, lazy chunk. Transport, voices, mix, tempo, chop. |
| `src/app/engine/signalsmith-stretch.d.ts` | New. Type declarations for the package, which ships none. |
| `src/app/screens/ShopFloor/ShopFloor.tsx` | Modified. Search box, retry on every failed request, arrivals error. |
| `src/app/screens/ShopFloor/shop.css` | Modified. Search box styles. |
| `src/app/screens/Turntable/Turntable.tsx` | Modified. Loading indicator, no retry on 404, dev readout (gated). |
| `src/app/screens/Turntable/usePlayer.ts` | Rewritten. Drives `needle.ts`; `drop(at)` runs audio start synchronously in the click. |
| `src/app/screens/Turntable/ToneArm.tsx` | Modified. `onDrop(at: number)` passes the event's `timeStamp` (click, key, or pointer-up of a drag). |
| `src/app/screens/Turntable/DevReadout.tsx` | New, **development only**, loaded with `import()` under `import.meta.env.DEV`. |
| `src/app/screens/Turntable/turntable.css` | Modified. Loading indicator. |
| `src/app/screens/SeanceTable/SeanceTable.tsx` | Modified. Cleared-only guard, `useTable`, dev preview stays. |
| `src/app/screens/SeanceTable/Ribbons.tsx` | Modified. Track row: lock control, tempo line, status, drag source. |
| `src/app/screens/SeanceTable/Desk.tsx` | Modified. Composes the new parts; "Leave an offering" becomes a link to the export route. |
| `src/app/screens/SeanceTable/StepGrid.tsx`, `Pads.tsx`, `TempoControl.tsx`, `PhraseCard.tsx` | New. |
| `src/app/screens/SeanceTable/useTable.ts` | New. Loads the engine chunk and mirrors its state into React. |
| `src/app/screens/SeanceTable/seance.css` | Modified. |
| `src/app/screens/ExportSheet/ExportSheet.tsx`, `ConfirmUs.tsx`, `runExport.ts`, `export.css` | New. |
| `src/worker/routes/tempo.ts` | New. Pure `medianBpmOf(json)` and the one query. |
| `src/worker/routes/api.ts` | Modified. `record()` adds `tempoBpm` to each stem that has one. |
| `src/catalog/types.ts` | Modified. Type only: `tempoBpm?: number` on `RecordResponse.stems[]`. |
| `scripts/check-bundle.ts` | New. Production bundle scan (Needle drop, "Bundle checks"). |
| `package.json` | Modified. Two dependencies; scripts `build` and `check:bundle`. |

Tests are listed under Testing Strategy.

## Components and Interfaces

### Dependencies (stated before any install)

The install is approved (Open Decisions and Spikes) and runs in the install task only. Versions were read with `npm view` on 2026 registry data; the check is repeated when the install task runs.

| Package | Version | License | Role | Dependencies |
| --- | --- | --- | --- | --- |
| `tone` | 15.1.22 (`latest`; the `next` tag 15.5.73 is a pre-release and is not used) | MIT | Drum synthesis, Transport, Sequence | `tslib` ^2.3.1, `standardized-audio-context` ^25.3.70 |
| `signalsmith-stretch` | 1.3.2 (`latest`) | MIT (`package.json`) | Pitch-preserving time stretch, AudioWorklet | none |
| `wavesurfer.js` | 8.1.0, **already installed** (`latest`) | BSD-3-Clause | Waveform and the `plugins/regions` plugin | none |

Transitive packages added by `tone` (all permissive, none GPL, LGPL or AGPL):

| Package | Resolved range | License | Its dependencies |
| --- | --- | --- | --- |
| `tslib` | 2.9.1 | 0BSD | none |
| `standardized-audio-context` | 25.3.70 | MIT | `tslib` ^2.6.2, `@babel/runtime` ^7.24.4, `automation-events` ^7.0.4 |
| `@babel/runtime` | 7.29.x | MIT | none |
| `automation-events` | 7.1.x | MIT | `tslib` ^2.8.1, `@babel/runtime` ^7.29.2 |

Notes:

- `signalsmith-stretch` has no `LICENSE` file in its tarball (files: `SignalsmithStretch.js`, `.mjs`, `package.json`, `README.md`). The license comes from `package.json`. The upstream C++ library, which the package compiles to WASM, carries an MIT `LICENSE.txt` (Copyright 2022 Geraint Luff / Signalsmith Audio Ltd.). The install task records both.
- 0BSD (`tslib`) is a permissive, OSI-approved license with no attribution duty. It is not on the banned list.
- wavesurfer's `regions` plugin is part of the `wavesurfer.js` package (`wavesurfer.js/plugins/regions`, BSD-3-Clause). It adds no package.
- The existing convention puts bundled libraries in `devDependencies` (React, wavesurfer, Vite all are), because Vite bundles them into static assets. The two new packages follow that and are pinned exact.
- The license check runs right after the install, in the install task: `npm ls --all --json` is read by a small script and fails on any license matching GPL, LGPL, AGPL, or empty. This backs requirement 5.8.

The approved install command (PowerShell, run in the install task only):

```powershell
npm install --save-dev --save-exact tone@15.1.22 signalsmith-stretch@1.3.2
npm ls --all
```

#### Bundle size and lazy loading

- `useTable.ts` runs `import("../../engine/table.js")` on mount, only when the record is cleared and `tracksOf(stems)` is not empty. `table.ts` is the only module that statically imports `tone`, `signalsmith-stretch` and `wavesurfer.js/plugins/regions`. Nothing else in the main chunk imports them, so Rolldown puts them in separate chunks.
- wavesurfer itself is already `import()`ed by `usePlayer.ts` and has its own chunk today (`wavesurfer.esm-*.js` in `.cloudflare/output`). That stays.
- `scripts/check-bundle.ts` reads the build output and fails if (a) the entry chunk or any chunk it imports statically contains Tone or the stretcher, or (b) a development-only marker is present (see below). The task that adds `check:bundle` records the chunk sizes before and after, so the cost of Tone is a number in the pull request. If Vite's manifest is not emitted by the Cloudflare plugin, the check falls back to scanning chunk text for a marker string that each lazy module exports.
- No `build` script exists in `package.json` today. The task adds `"build": "vite build"` and confirms with `cf build` that both produce the same `.cloudflare/output/v1` tree.

#### How the stretcher worklet is served

- `signalsmith-stretch`'s `.mjs` is one 113,867-byte file with the WASM embedded as base64 (no `.wasm` request). Called as `SignalsmithStretch(audioContext)`, it first tries `new AudioWorkletNode(...)`. On the first call that fails, it builds a `Blob` of its own code, makes an object URL with type `text/javascript`, and calls `audioContext.audioWorklet.addModule(url)`.
- So Vite emits the library into the lazy JS chunk like any dependency, and the worklet code arrives as a `blob:` URL created in the page. The Worker is not involved: `runWorkerFirst` covers only `/api/*`, `/audio/*` and `/mcp`, and static assets already get the right JavaScript MIME type. There is no cross-origin load, so no CORS question arises.
- The Worker sets no `Content-Security-Policy` today, so nothing blocks this. If a policy is added later it must allow `script-src 'self' blob: 'wasm-unsafe-eval'` (worklet modules obey `script-src`; the embedded WASM needs `wasm-unsafe-eval`), plus `media-src 'self' blob:` and `connect-src 'self'`. That is recorded here so the owner is not surprised.
- If a future policy must forbid `blob:`, the fallback is to serve the same `.mjs` as a hashed static asset and pass its URL as the library's `moduleUrl` option. The package `exports` map blocks a subpath import, so that route needs `new URL("…/SignalsmithStretch.mjs", import.meta.url)`. It is not needed now and is not built.

### Needle drop (R4.2, requirement 2)

#### Why the current code cannot meet 500 ms

`WaveSurfer.load(url)` in 8.1.0 calls `Fetcher.fetchBlob(url)` for the whole file, then `player.setSrc(url, blob)` (an object URL), then decodes. Playing waits for the whole transfer. The browser's own streaming and Range requests are never used.

#### The new path

`engine/needle.ts` owns one `HTMLAudioElement` per Turntable.

1. **When the sleeve opens** (the Turntable mounts a cleared record), `needle.arm(url)` creates the element, sets `preload = "auto"`, and sets `src` to the **absolute** same-origin URL (`new URL(path, location.href).href`). The browser starts fetching with its own Range requests. No `AudioContext` exists yet. The wavesurfer module is `import()`ed now, so the click never waits for a chunk.
2. **Same-origin, no CORS.** The URL is `/audio/...` (`parseStem` already refuses anything else, and `audioPath` builds the original from the id). `createMediaElementSource` on a cross-origin element without CORS outputs silence; same-origin has no such limit. The element gets no `crossOrigin` attribute.
3. **On the click**, in the same event turn and before any `await`, `usePlayer.drop(at)` does, in this order:
   1. `dispatch({type:"drop"})`. React flushes a discrete click synchronously, so the loading indicator is on screen by the next frame (well inside 100 ms).
   2. `room.ensure()`: `new AudioContext({ sampleRate: 44100, latencyHint: "interactive" })` the first time, then `ctx.resume()`. Browsers allow this only inside a user gesture, which is why it is created here and not at sleeve open. The click that opened the sleeve already gave the page sticky activation, so a context created earlier would start **running**, which requirement 2.5 forbids. Creating it in the needle click is the only moment that satisfies both rules.
   3. `needle.connect()`: `ctx.createMediaElementSource(el).connect(ctx.destination)`. A media element can have **one** source node for its lifetime. `needle.ts` keeps a `WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>` and reuses it, so a second drop, a pause and a take switch never call `createMediaElementSource` again.
   4. `el.play()`. Once routed, the element's sound goes only through the graph, so it is silent until the context runs; `resume()` and `play()` start together.
4. **Why `at` is a parameter.** ToneArm passes `e.timeStamp` of the click, key press or pointer-up. That value shares `performance.now()`'s time origin and includes time the event spent queued, which a `performance.now()` call inside the handler would miss.
5. **Lift** pauses the element (stops within one audio buffer, far under 100 ms) and keeps `currentTime`. **Drop again** plays from `currentTime`, so resume is exact to the sample.
6. **End and errors.** `ended` becomes `finished`. `error` events and a rejected `play()` become `failed`, which lifts the needle, shows the message with a retry control (requirement 2.14) and keeps the Details.
7. **Unmount** pauses the element, clears `src`, calls `load()`, and destroys wavesurfer. The context stays for the page; it is `suspend()`ed when the Turntable unmounts and the séance table is not open.

**Loading indicator.** `needleIsDown` is true in `loading`, so the arm already swings down. `PlayerPanel` adds a visible "Loading the record…" line with `role="status"` while `phase === "loading"`. The existing screen-reader status already says "Needle down. Loading the record."

**Waveform.** The element streams; the waveform needs peaks, which need the decoded samples. After the first `playing` event (or `canplaythrough`, whichever comes first), `waveform.ts` fetches the file once more with `fetch(url, {priority:"low"})`, decodes it with `new OfflineAudioContext(1, 1, 44100).decodeAudioData` (an offline context is not subject to the autoplay policy and is not a running context), reduces it with `peaksOf`, and calls `ws.load(url, [peaks], duration)`. wavesurfer was created with `media: el`; `Player.setSrc` returns early when the element's `currentSrc` already equals the URL, so the stream is not restarted. The cost is a second download of the original. Peaks computed by the pipeline would remove it; that is a pipeline change and out of scope. `interact: false` stays.

**Clean / with dust.** `versionsOf` stays: the switch exists only when both `clean` and `dust` are listed, otherwise no switch and the original plays. Only the first listed take is armed at sleeve open. On a flip, `usePlayer` sets `el.src` to the other take and calls `load()`. If the needle was down it calls `play()` in the same radio `onChange` (a gesture), so the new take starts from 0:00 with the needle down. If the needle was up the new take is only armed.

#### Dev-only click-to-sound readout (requirement 2.10, 2.11)

- **Measure.** `t0 = event.timeStamp`. First sound is estimated as `max(tPlaying, tRunning) + ctx.outputLatency`, where `tPlaying` is `performance.now()` in the element's `playing` listener, `tRunning` is the moment `ctx.resume()` resolves (or `0` if it was already running), and `outputLatency` is read when supported (else `baseLatency`). The readout is `estimate − t0` in whole milliseconds.
- **Accuracy.** This is the time the media pipeline reports playback plus the reported output latency. It ignores the last stage between the output device's buffer and the speaker (a few ms, more on Bluetooth). Timer resolution is 1 ms or finer. No `AnalyserNode` is used: the original usually opens with surface noise but may open with digital silence, which would read late. Expected error is within about 20 ms. The real number on target devices is a manual check (see "Only checkable once real stems exist").
- **Exclude from production.** The measurement and the readout live in `engine/clickToSound.ts` and `screens/Turntable/DevReadout.tsx`. `Turntable.tsx` and `usePlayer.ts` reach them only as
  `const dev = import.meta.env.DEV ? await import("…/clickToSound.js") : null` (started at sleeve open, so the click never awaits it) and
  `const DevReadout = import.meta.env.DEV ? lazy(() => import("./DevReadout.js")) : null`.
  Vite replaces `import.meta.env.DEV` with `false` in a production build, the branch is dead, and neither module is emitted. Each module exports a marker string, `"__GRAMOPHANTOM_DEV_ONLY__"`, and contains the visible text "Click to sound".
- **Build check.** `scripts/check-bundle.ts` runs after `vite build` and fails if any built JS file contains `__GRAMOPHANTOM_DEV_ONLY__`, `Click to sound` or `Development preview: raise placeholder spirits` (the existing séance preview, requirement 3.11). Its pure `findLeaks(files, markers)` is unit tested with planted strings. The same scan reports Tone and stretcher chunk placement.

### Séance table (requirements 3, 4, 5, 6)

#### Summon and tracks

- Summon stays a navigation: the Turntable's Summon button sets the `#/record/:id/seance` hash. `SeanceTable` loads the record with `api.record`.
- **Guards, in this order:** a refusal (`ApiError` status 404) or `status !== "cleared"` shows "That record is not on the table." with no Track and no retry (requirement 3.12, 8.8). Other errors keep "Try again". A cleared record with `tracksOf(stems)` empty shows the existing "spirits haven't been separated yet" note, and in a development build the preview ribbons (they stay inline under `import.meta.env.DEV`).
- `tracksOf(stems)` extends `ribbonsOf`: one `Track` per kind (formats grouped), order voice, band, then instruments in listed order, each with `sources` (`{format, url, bytes}`) and `tempoBpm` (the first listed `tempoBpm` among its formats, else `null`).
- Each Track row shows its label, solo, mute, a lock control, a tempo line, and a status ("Raising…", ready, or "Unavailable"). Solo and mute reuse `toggleSolo`, `toggleMute` and `isAudible`; the rows already report `aria-pressed` and carry labels like "Solo voice".
- `effectiveMix(mix, unavailableKinds)` removes unavailable kinds from both lists before `isAudible` is applied. That makes an unavailable Track invisible to the solo rule (requirement 3.13). Its solo and mute buttons are `disabled`, with visible text "Unavailable" and an accessible name "voice, unavailable".
- The rise animation is CSS on `.st-ribbon` (stagger via `--i`). The duration goes in one custom property, `--rise: 900ms`, inside the 600 to 1200 ms window; the `prefers-reduced-motion` block replaces it with a fade of at most 200 ms.

#### Loading stems

`engine/stems.ts` runs when the table mounts, one task per Track, up to 3 at a time:

1. Pick the source: `mp3` if listed (smaller to download), else `wav`. Export always uses `wav`.
2. `fetch(url, {signal})`, `arrayBuffer()`, then `new OfflineAudioContext(2, 1, 44100).decodeAudioData(buf)`. Decoding at 44,100 Hz matters: the stretcher reads typed arrays at its context's rate, and the room context is fixed at 44,100 Hz, so a 48 kHz decode would play 8.8% fast. Decoding needs no running context and plays nothing.
3. A failed fetch or decode sets the Track `unavailable`. The others continue.
4. The decoded `AudioBuffer` is kept for chop slicing and peaks. The stretcher gets a **copy** of each channel (`Float32Array.prototype.slice`), because `addBuffers` posts the arrays to the worklet and may transfer them.

Steady memory per Track is about twice its decoded size once it has played (main thread plus worklet copy). The worklet copy is made on the Track's first play, not at load.

#### Tempo lock (requirement 5)

Pure, in `audio/tempo.ts` and `audio/bars.ts`:

```ts
export function normalizeStemTempo(x: unknown): number | null;       // finite and > 0, else null
export function lockFor(stemTempo: unknown, sessionTempo: number): Lock | null; // null = no Tempo_Map
export function describeLock(lock: Lock, sessionTempo: number): { tempo: string; rate: string };
export function parseSessionTempo(input: string): ParsedTempo;       // accepted, clamped, or rejected
export function clampSessionTempo(n: number): number;                 // round half up, then 60..180
```

**Fold algorithm.** `ratio = session / stem`. If `ratio` is not finite or not > 0, the Stem has no Tempo_Map. Otherwise `k0 = Math.round(Math.log2(ratio))`, then the candidates `k0-1, k0, k0+1` are scanned in ascending order, and the winner minimizes `m(k) = Math.abs(Math.log2(session / (stem * 2 ** k)))` with a **strict** less-than, so an exact tie keeps the lower k. The neighbors cover floating-point error at the half-octave boundary. `foldedTempo = stem * 2 ** k`, `rate = session / foldedTempo`, `fold = "none"` for k = 0, `"double time"` for k > 0, `"half time"` for k < 0. The rate is therefore in [1/√2, √2] up to rounding (P13 uses a 1e-12 tolerance on the bounds).

**Lock text** (requirement 5.12): `tempo` is `"120 BPM"` for `none`, else `"80 → 160 BPM, double time"`; BPM values print to at most one decimal; `rate` prints `Stretch 1.125` (3 decimals) beside `Session 144 BPM`.

**Session tempo.** Default 90. `parseSessionTempo` accepts only plain decimal text (`/^[+-]?(\d+(\.\d*)?|\.\d+)$/` after trim), so `""`, `"abc"`, `"1e3"`, `"0x10"`, `"Infinity"` are *rejected* (keep the previous tempo, show "That is not a tempo."). A number is rounded half up (`Math.floor(x + 0.5)`) and clamped to 60..180; `clamped` is true when the rounded value moved, and the field shows the resulting value with a note ("Set to 180, the table's top tempo").

**Lock flow.** A Track is *locked* by dragging its row onto the table (HTML5 drag and drop on `.st-table`) or by its lock button (Enter or Space; this is the keyboard and touch path, since HTML5 drag does not run on most touch screens). The lock button is a toggle labelled "Lock voice to the session tempo". An unlocked Track plays at its recorded speed. A Track with `tempoBpm === null` shows "tempo map coming" and its lock control still works but only marks it as locked at rate 1 without stretching (the requirement says play unstretched and mark the Track).

On every tempo change, `table.ts` calls `lockFor` again for each locked Track and the screen shows the new Folded_Tempo, Fold and rate in the same React render (well inside 500 ms).

**Stretch failure** (requirement 5.13): if the stretcher module fails to load, the worklet fails to start, or `addBuffers` rejects, the Track falls back to its `BufferVoice`, shows "Not locked" and the message "The stretch failed, so this one plays at its own speed."

#### Shared transport and sync

`table.ts` owns one `Tone.Transport` as the clock for everything. `Tone.setContext(room.ctx, true)` is called once, before any Tone node is built. Importing `tone` constructs one stray `AudioContext` (Tone's `index.js` evaluates `getContext().transport` at import); the `true` disposes it at once. It makes no sound and exists only once the lazy engine chunk has loaded, so requirement 3.9 holds: no audio starts until play or a pad.

- **Play** (first press, any time later): `at = Tone.now() + LEAD`, where `LEAD = max(0.1, longest stretcher latency())` seconds. Then `Transport.start(at)`, and each voice `start(at)`. All starts use the same context time, so Tracks and drums align to within the audio clock's resolution, well under 10 ms. Tracks play once from the start of the file; the grid loops each bar.
- **Stop** stops the Transport and every voice and resets positions.
- **Tempo change while playing.** `Transport.bpm.value = tempo` (Tone converts ticks to time continuously, so the pass is not restarted and no step is skipped). Each locked stretch voice gets `schedule({ output: now + 0.02, rate })` with no `input`, so it continues from its current position at the new rate. Because the drums move by `session` and the stems by `session / folded`, they stay in step.
- **Lock or unlock while playing.** The voice is swapped at its current source position (`voice.position()`): a `StretchVoice` reads the node's `inputTime`; a `BufferVoice` computes `offset + (ctx.currentTime - startedAt)`.
- **Voices.** `BufferVoice` is an `AudioBufferSourceNode` for unlocked, no-map and failed-stretch Tracks. `StretchVoice` is a Signalsmith node (`rate` from `lockFor`, `input` position, `active`). Each voice feeds a per-Track `GainNode`; `isAudible(effectiveMix(...))` sets its target with `setTargetAtTime(v, now, 0.01)` to avoid clicks. All gains feed one master gain into `ctx.destination`. Tone's synths also reach `ctx.destination`.
- **No beat phase.** The Tempo_Map holds only a median tempo, so a Track's first downbeat is not known and Tracks start at the file start, on the grid's first step, as requirement 4.9 says. Whether a real Stem's beats land on the grid steps cannot be known until real stems exist.

#### Step grid and drum kit (requirement 4)

- `audio/grid.ts`: `DRUM_VOICES = ["kick","snare","closed-hat","open-hat","clap"]`, `STEPS = 16`, `Pattern = boolean[][]` (voice by step, 80 cells), `togglePattern` (returns a new pattern; a tempo change never touches it), `voicesAt(pattern, step)`, `stepSeconds(t) = 60 / (t * 4)`, `passSeconds(t) = 16 * stepSeconds(t) = 240 / t`, and `moveCursor(cursor, key)` for arrow, Home and End keys.
- `drums.ts` builds `new Tone.Sequence((time, step) => voicesAt(pattern, step).forEach(v => kit.hit(v, time)), [0..15], "16n").start(0)`, reading the pattern from a ref, so a toggle takes effect on the next pass of that step.
- **Synth recipes** (starting values; levels are set by ear in the implementation task and listed under real-device checks). Every voice is synthesized; no sample file ships.

| Voice | Recipe |
| --- | --- |
| Kick | `Tone.MembraneSynth` `{ pitchDecay: 0.05, octaves: 6, oscillator: { type: "sine" }, envelope: { attack: 0.001, decay: 0.32, sustain: 0.01, release: 0.6 } }`, note `C1`, 8n |
| Snare | `Tone.NoiseSynth` (white, `attack 0.001, decay 0.18, sustain 0`) through a high-pass at 1800 Hz, plus a `MembraneSynth` body at `D3` (`pitchDecay 0.01, octaves 2, decay 0.1`) at −12 dB |
| Closed hat | `Tone.MetalSynth` `{ harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5, envelope: { attack: 0.001, decay: 0.05, release: 0.01 } }` at about −22 dB; also releases the open hat (a choke) |
| Open hat | The same `MetalSynth` with `decay: 0.35, release: 0.2` |
| Clap | `Tone.NoiseSynth` through a band-pass at 1500 Hz, three bursts at 0, 12 and 24 ms (`decay 0.12`) |

  Method signatures differ slightly between Tone synth classes; the implementation task takes them from the installed typings and `tsc` confirms them.
- **Grid UI** is a `role="group"` of 80 `<button aria-pressed>` cells labelled "Kick, step 3", with a roving tab stop and `moveCursor` on arrow keys; Space or Enter toggles (native button behaviour). The aria state updates in the same render as the toggle. The playing step shows a static outline (no moving highlight), updated through `Tone.Draw`, so reduced motion needs no special case.

#### Chop pads (requirement 6)

- **Phrase card** (`PhraseCard.tsx`): the user picks a Track, its waveform appears (from `peaksOf` on the decoded buffer, loaded with `ws.load("", [peaks], duration)`; wavesurfer 8.1.0 handles an empty URL in `load`), and the `regions` plugin (`wavesurfer.js/plugins/regions`, BSD-3-Clause, same package) offers `enableDragSelection`. The card keeps **one** region; creating another removes the old. Two numeric fields, "Start (s)" and "End (s)", mirror the region and are the keyboard-and-screen-reader path. A "Slice into pads" button calls `validatePhrase`; a selection under 80 ms (with a 1e-9 s tolerance for floating-point sums) shows "The phrase must be at least 80 ms long." and changes nothing.
- **Slicing** (`audio/chop.ts`): `sliceSelection({start, end})` returns 8 Slices; boundary `i` is `start + (end - start) * i / 8` for i = 0 to 7 and exactly `end` for i = 8, and Slice i ends where Slice i+1 starts by construction. `PAD_KEYS = ["A","S","D","F","J","K","L",";"]`.
- **Pre-rendering.** When slices are made, and whenever the Track's lock or the session tempo changes (debounced 250 ms, one render in flight, stale ones dropped), `stretcher.ts` builds 8 `AudioBuffer`s:
  - Rate 1 (unlocked, or no map): the slices are copied straight from the decoded buffer using `frameRanges(slices, 0, 1, 44100)`.
  - Otherwise: only the phrase window is given to a Signalsmith node inside an `OfflineAudioContext`, rendered at `rate`, then cut at `frameRanges(slices, phraseStart, rate, 44100)` (boundary frames are `Math.round` of the same expression, so neighbours share a boundary). This satisfies requirement 6.11 and keeps pitch. A render of a few seconds of audio is a fraction of a second; while it runs the pads show `aria-busy` and keep playing the previous buffers.
  - Each slice gets a 3 ms fade in and out at play time to avoid clicks.
- **Playing a pad**: an `AudioBufferSourceNode` on the shared context with the pad's buffer. This is a plain buffer start, so it meets the 50 ms limit without depending on the stretcher's block latency. Pads are polyphonic. Replacing the phrase stops every pad source still sounding (requirement 6.10).
- **Keys** (`padKeyAction`, pure): input `{ key, repeat, typing, ctrl, alt, meta }`; output `{ type: "play", pad } | { type: "ignore" }`. It ignores repeats, any modifier chord, and `typing === true`; it matches `key` case-insensitively against `PAD_KEYS`. The component computes `typing` from the event target with the pure `isTextEntry({ tagName, type, isContentEditable })`: true for `TEXTAREA`, `SELECT`, contenteditable, and `INPUT` of a text-like type (not checkbox, radio, button, range). The component also keeps a set of held keys, cleared on `keyup` and `blur`, as a second guard for browsers that do not set `repeat`. The listener is on `window` while the pads are mapped.
- **Pad buttons** show the key as text and as the accessible name ("A"); they are native buttons, so Tab, Enter and Space work. Pointer down plays (so the hit is on press, not release). On a 360 px screen the 8 pads sit in a 4 by 2 grid.
- **Priming.** The first pointer or key event inside the table calls `engine.prime()` (create and resume the context, set Tone's context, build the kit). By the time a pad is pressed the context is running, so the first pad is not slower than the rest.

### API gaps and Worker changes

**Stem tempo (additive).** `GET /api/records/:id` already maps published `StemRow`s to `{kind, format, bytes, url}`. The new field is `tempoBpm`, the median tempo in BPM, present only when the stem has a usable map.

- Column: `stems.tempo_map_json` (TEXT, nullable, in `migrations/0001_catalog.sql`). Nothing else changes in the schema, so there is no migration.
- **The JSON shape is not defined anywhere yet** (catalog-api says only "empty until the pipeline fills them", and `pipeline/` has no tempo code). This design sets the minimum contract: `tempo_map_json` is a JSON object with a number `medianBpm`; other keys are ignored. The pipeline spec must write that key. If the pipeline chooses another shape, only `medianBpmOf` changes. This is settled (Open Decisions and Spikes).
- `src/worker/routes/tempo.ts`: `medianBpmOf(json: string | null): number | null` (parse in try/catch; `null` unless the value is a finite number > 0) and `loadStemTempos(db, sideId): Promise<Map<string, number>>`, one query: `SELECT kind, format, tempo_map_json FROM stems WHERE side_id = ? AND status = 'published'`, keyed `kind/format`. A separate query keeps `StemRow`, `decodeStem` and the P25 round-trip property untouched (`decodeStem` ignores the tempo columns today).
- `api.ts` `record()`: after the existing stem mapping, `tempoBpm` is added to each stem found in the map. Only the cleared branch runs this, so arriving, locked and refused records are unchanged, and the Refusal path is not touched.
- `src/catalog/types.ts`: `tempoBpm?: number` on `RecordResponse.stems[]`.

**Client (`api/client.ts`).**

| Addition | Behaviour |
| --- | --- |
| `parseStem` | Reads optional `tempoBpm`; accepts only a finite number > 0; anything else leaves it absent (never an error, so a bad map degrades to "tempo map coming"). |
| `parseRecordDetail` | Reads `rights` (`rule.recording`, `rule.song`, `freeOn`, `reason`, `evaluatedOn`) when present. |
| `search(q, signal)` | `GET /api/search?q=<encoded>` returns `{ query, records }`. |
| `provenance(id, signal)` | `GET /api/records/:id/provenance?us=confirmed` with `accept: text/plain`; returns `res.text()` **unchanged**. Not 2xx raises `ApiError("status", …, status)`. The caller must have the confirmation; the function takes no default. |
| `file(url, signal)` | Fetches a `/audio/` path (same guard as `parseStem`) and returns a `Blob`. |
| Timeout | `createApi({ timeoutMs = 10_000 })`. A timer aborts with a reason of `"timeout"`, mapped to `ApiError("network")`. A caller's abort still rethrows as an abort. |

**Why `accept: text/plain`.** The Provenance_Route returns JSON when `accept` contains `application/json` and text otherwise. `getJson` sends `application/json`, so provenance cannot use it.

**Export route.** `#/record/:id/export`, parsed by the same `RECORD` pattern with a second optional suffix. `exportHash(id)` is added. `Desk.tsx`'s "Leave an offering" becomes `<a href={exportHash(id)}>` for a cleared record; arriving records never reach it (requirement 8.4).

### Export sheet (requirements 7, 8)

**Offer** (`lib/exportSheet.ts`, pure):

```ts
export type RecordAnswer =
  | { kind: "record"; record: { status: string; stems?: readonly StemInfo[] } }
  | { kind: "refused" };
export interface StemChoice { kind: string; label: string; url: string; bytes: number }
export interface ExportOffer { choices: readonly StemChoice[] }
export function exportOffer(answer: RecordAnswer): ExportOffer;
export function exportControl(offer: ExportOffer, selected: readonly string[]): { enabled: boolean; hint: string | null };
```

`exportOffer` returns choices only when `record.status === "cleared"`, and then only entries with `format === "wav"` and `ribbonLabel(kind) !== null` (so `original`, `clean` and `dust` are never choices), in voice, band, instruments order, one per kind. Everything else, including an unknown status string, returns no choices, whatever `stems` holds. `exportControl` is enabled only when at least one *offered* kind is selected; a selection of kinds that are not offered counts as nothing. `ExportSheet` turns `ApiError` status 404 into `{kind:"refused"}`; a network error is a separate "Try again" state.

**Flow** (`runExport.ts`, impure with injected `fetchProvenance`, `fetchStem`, `save`; state in the pure `exportReducer`):

1. The "Leave an offering" control opens `ConfirmUs`, a native `<dialog>` opened with `showModal()` (focus trap, Esc, backdrop for free). It says that outside the US the song can still be protected, and offers "Yes, I'll use these in the US" and "Not now". Initial focus is on "Not now". Esc, "Not now" and a backdrop click are all a decline: nothing is requested and the selection is kept.
2. After confirmation: **provenance first**. `GET …/provenance?us=confirmed`. A 404 means refused: nothing is delivered, the sheet shows "That record is not on the table.", and no retry is offered (requirement 8.13, 8.8). Success keeps the text in memory.
3. The provenance file is saved, then each chosen Stem is fetched and saved **one at a time**.
4. `save(blob, name)` makes an object URL, clicks an `<a download=name>`, and revokes the URL after a short delay. Bytes come straight from `res.blob()`; no stretch, mix or processing.
5. A failure marks that file `failed`. A 404 on a Stem is final (no retry). Any other failure gets a **Retry** button that runs that one file only. Delivered files stay delivered, and the selection and confirmation stay.
6. The browser may ask the user to allow multiple downloads. The sheet says so in one plain line.

**File names.** `exportFileName({ artist, title, year, kind }, ext)` with `ext` of `".wav"` or `".txt"` (provenance uses `kind: "provenance"` and `.txt`).

1. Coerce each part to a string, then `normalize("NFC")` (so macOS and Windows agree).
2. Replace with a space: each of `< > : " / \ | ? *`, each control character (U+0000 to U+001F, U+007F to U+009F, U+2028, U+2029), each lone surrogate, and each bidirectional or zero-width control (U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069, U+FEFF). The last group is removed so a right-to-left override cannot disguise the extension.
3. Collapse whitespace runs to one space; strip leading and trailing spaces **and dots** from each part.
4. Empty parts use fixed fallbacks: `Unknown artist`, `Untitled`, `undated`, `stem`.
5. Cap `year` at 16 and `kind` at 48 UTF-16 code units, by whole code points. Real values are 4 and under 30, so this never shortens a real name.
6. Compose `artist - title - year - kind` + `ext`, with the literal separator ` - `.
7. **Length rule.** The limit is **120 UTF-16 code units** (JavaScript `string.length`), which is what P22 asserts, **and** 240 UTF-8 bytes, so a name also fits ext4's 255-byte limit (a long CJK title is 3 bytes a character, and 120 of them would not). While either is exceeded, remove the last **code point** (never half of a surrogate pair) from the longer of `artist` and `title` (`title` on a tie); once both are one code point, from `kind`, then `year`. After each removal, strip the trailing spaces and dots of that part again. The extension and separators are never cut.
8. **Device names.** If the first dot-separated piece of the finished name, with trailing spaces removed and upper-cased, is `CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9` or `LPT1` to `LPT9`, put `_` at the start of the artist part and run step 7 again. (`CON.x - …` is the real case: Windows treats text before the first dot as the device name.)
9. The result is deterministic and never empty; the shortest possible name is about 20 units.

The year and kind are kept whole, and the artist and title give way first, as requirement 7.4 asks.

### Error handling, accessibility, motion, phone width, security

These are in their own sections below.

## Data Models

```ts
// api/types.ts (additions)
export interface StemInfo { kind: string; format: string; bytes: number; url: string; tempoBpm?: number }
export interface RightsBlock { rule: { recording: string | null; song: string | null }; freeOn: string | null; reason: string; evaluatedOn: string }
export interface RecordDetail /* extends ListItem */ { rights?: RightsBlock /* …existing fields */ }
export interface SearchResult { query: string; records: ListItem[] }

// lib/seance.ts
export interface StemSource { format: "wav" | "mp3"; url: string; bytes: number }
export interface Track extends Ribbon { sources: readonly StemSource[]; tempoBpm: number | null }
export type TrackStatus = "loading" | "ready" | "unavailable";

// audio/tempo.ts
export type FoldName = "none" | "half time" | "double time";
export interface Lock { k: number; fold: FoldName; stemTempo: number; foldedTempo: number; rate: number }
export type ParsedTempo =
  | { ok: true; value: number; clamped: boolean }
  | { ok: false };
export const SESSION_MIN = 60, SESSION_MAX = 180, DEFAULT_SESSION_TEMPO = 90;

// audio/bars.ts
export function barSeconds(tempo: number): number;                                   // 240 / tempo
export function stretchedSeconds(sourceSeconds: number, rate: number): number;       // sourceSeconds / rate
export function scheduledPlaybackSeconds(bars: number, foldedTempo: number, rate: number): number;

// audio/grid.ts
export type DrumVoice = "kick" | "snare" | "closed-hat" | "open-hat" | "clap";
export type Pattern = readonly (readonly boolean[])[];   // [voice][step], 5 x 16

// audio/chop.ts
export interface PhraseSelection { start: number; end: number }                       // seconds
export interface Slice { index: number; key: PadKey; start: number; end: number }
export const PAD_KEYS = ["A", "S", "D", "F", "J", "K", "L", ";"] as const;
export type PadKey = (typeof PAD_KEYS)[number];
export const MIN_PHRASE_SECONDS = 0.08;
export function validatePhrase(sel: PhraseSelection): { ok: true } | { ok: false; reason: "too-short" | "invalid" };
export function sliceSelection(sel: PhraseSelection): Slice[];                        // 8 slices
export function frameRanges(slices: readonly Slice[], phraseStart: number, rate: number, sampleRate: number): { startFrame: number; endFrame: number }[];
export type KeyAction = { type: "play"; pad: number } | { type: "ignore" };
export function padKeyAction(e: { key: string; repeat: boolean; typing: boolean; ctrl: boolean; alt: boolean; meta: boolean }): KeyAction;
export function isTextEntry(t: { tagName: string; type?: string; isContentEditable?: boolean }): boolean;

// lib/exportSheet.ts
export interface ExportState {
  phase: "choosing" | "confirming" | "running" | "finished" | "refused";
  selected: readonly string[];
  confirmed: boolean;
  files: Readonly<Record<string, FileStatus>>;       // "provenance" or a stem kind
}
export type FileStatus = { state: "queued" | "working" | "done" } | { state: "failed"; retry: boolean };
```

The reducer actions are `toggle(kind)`, `start`, `decline`, `confirm`, `fileStarted(id)`, `fileDone(id)`, `fileFailed(id, retry)`, `retry(id)` and `refused`. `start` with nothing selected does nothing. `confirm` is the only action that sets `confirmed` and the only way to reach `running`.

No data is stored: the app persists nothing, and the Session_Tempo, grid pattern, mix and phrase live in component state for the visit.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Five properties apply, one for each pure function with a large input space: the tempo fold, the scheduled length, the slice tiling, the export offer and the file name. Everything else in the requirements is covered by example tests, edge-case tests, a scan, or manual checks on real devices, because it is UI wiring, Web Audio behavior or timing on real hardware. Prework found no redundancy among the five; P10 uses the fold that P13 pins down, but it checks a different outcome (a duration) and would catch a different bug.

**P-ID numbering.** The ids P10, P13, P20, P21 and P22 come from the requirements. Ids in use elsewhere: rights-gate P1 to P5, P14, P16, P17, P24; catalog-api P6, P7, P11, P12, P15, P18, P19, P25. P11 is catalog-api's, which is why the fold is P13. Unused: P8, P9, P23 and anything from P28 (the pipeline spec uses P26 and P27). A new record-shop property takes the next free id from P28 up, after a search of `tests/` for `^P<N>-`. Each test file name is `P<N>-<slug>.property.test.ts` under `tests/app/`, and each test title starts with its P-ID.

### Property 1: P10 - n Bars of scheduled playback last n × 4 × 60 ÷ Session_Tempo seconds (R4.4)

*For any* Stem_Tempo from 40 to 240 BPM (non-integers included), *any* whole Session_Tempo from 60 to 180 and *any* whole number of Bars n from 1 to 64, with `lock = lockFor(stemTempo, session)`, `scheduledPlaybackSeconds(n, lock.foldedTempo, lock.rate)` equals `n * 4 * 60 / session` within 0.001 seconds.

**Validates: Requirements 5.4**

Module API tested: `lockFor` (`audio/tempo.ts`), `scheduledPlaybackSeconds` (`audio/bars.ts`). File: `tests/app/P10-tempo-lock-bar-duration.property.test.ts`.

### Property 2: P13 - The folded rate is within [1/√2, √2] and no other Fold is closer to 1 (R4.4)

*For any* Stem_Tempo from 40 to 240 BPM and *any* whole Session_Tempo from 60 to 180 (including the boundary pairs), `lockFor` returns a lock where: `foldedTempo === stemTempo * 2 ** k` for a whole `k`; `rate === session / foldedTempo`; `rate` lies in [1/√2 − 1e-12, √2 + 1e-12]; and for every whole `k'` from −12 to 12, `m(k') >= m(k)` where `m(j) = Math.abs(Math.log2(session / (stemTempo * 2 ** j)))`, with `k' < k` strictly greater, so an exact tie keeps the lower k. `fold` is `"none"` exactly when k is 0, `"double time"` when k > 0, `"half time"` when k < 0.

**Validates: Requirements 5.2**

Module API tested: `lockFor`. File: `tests/app/P13-tempo-fold-rate-range.property.test.ts`. The oracle is a brute-force scan of k from −12 to 12 using the same `m` as the implementation, so floating-point ties resolve the same way in both.

### Property 3: P20 - The 8 Slices tile the selection, in order, each on its own key (R4.5)

*For any* Phrase_Selection with end at least 80 ms after start, `sliceSelection` returns exactly 8 Slices where: `slices[0].start === selection.start`; `slices[7].end === selection.end`; `slices[i].end === slices[i + 1].start` for i from 0 to 6; every Slice has `start < end`; `slices[i].index === i`; and the `key` values are `A S D F J K L ;` in that order with no key used twice. `padKeyAction` maps each of those keys (either case) to its Slice's index.

**Validates: Requirements 6.1, 6.2, 6.5**

Module API tested: `sliceSelection`, `PAD_KEYS`, `padKeyAction` (`audio/chop.ts`). File: `tests/app/P20-chop-slices-tile-selection.property.test.ts`.

### Property 4: P21 - A locked or arriving record offers no download on the Export_Sheet (R5.2)

*For any* Catalog_API answer that is a refusal, or a record with status `arriving` or any status other than `cleared`, with a Stem list present or absent (and, when present, holding `wav` stems of any kind), `exportOffer(answer).choices` is empty, and `exportControl(offer, selected).enabled` is `false` for *any* `selected` list.

**Validates: Requirements 8.1, 8.2, 8.3, 8.5, 8.6**

Module API tested: `exportOffer`, `exportControl` (`lib/exportSheet.ts`). File: `tests/app/P21-export-offers-nothing-when-locked.property.test.ts`. An example test beside it shows a cleared record with `wav` stems does offer choices, so the property cannot pass on a function that always returns nothing.

### Property 5: P22 - Export file names are safe on Windows, macOS and Linux (R5.1)

*For any* artist, title, year and kind (arbitrary unicode, reserved characters, control characters, device names, empty, whitespace-only, dots-only, up to 1000 characters) and either extension, `exportFileName` returns a name that: is non-empty; has `name.length <= 120` (UTF-16 code units) and at most 240 UTF-8 bytes; contains none of `< > : " / \ | ? *` and no control character (U+0000 to U+001F, U+007F to U+009F); has no trailing dot or space and no leading dot or space; has no lone surrogate; is not a Windows reserved device name (the text before the first dot, trailing spaces removed, upper-cased, is not `CON PRN AUX NUL COM1-9 LPT1-9`); ends with the requested extension; and is identical when called again with the same input.

**Validates: Requirements 7.4**

Module API tested: `exportFileName` (`lib/fileName.ts`). File: `tests/app/P22-export-file-name-safe.property.test.ts`. Example tests (not properties) cover the "keeps year, kind and extension while artist and title shrink" rule on named long inputs.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Shop floor request fails or exceeds 10 s | In-voice message, **Try again** repeats only the failed request, listed records stay, no status code shown. Applies to crates, a crate, arrivals and search separately. |
| Record request, 404 (refusal) | "That record is not on the table." No retry control, no automatic retry. The message is identical for locked, hidden and unknown records. |
| Record request, network, 5xx or shape error | "Try again" control. |
| Original cannot load or decode | `failed` lifts the needle, "The needle skipped…" message with retry, Details stay (existing behaviour kept). |
| `play()` rejected by the browser | The needle lifts and the next press tries again (existing behaviour kept). |
| Stem fetch or decode fails | That Track is "Unavailable", solo and mute disabled, others keep playing. |
| Stretcher module or worklet fails | That Track plays unstretched, "Not locked", with the stretch-failed message. |
| Tone chunk fails to load | The table shows "The room would not light. Try again." and the Tracks stay listed with no playback; no drum grid actions. |
| Session tempo not a number | Previous tempo kept, "That is not a tempo." |
| Phrase under 80 ms | Slices and pads unchanged, "The phrase must be at least 80 ms long." |
| Provenance request: 404 | Nothing delivered, "That record is not on the table.", no retry. |
| Provenance or a Stem: network or 5xx | That file marked failed with its name, **Retry** for it alone, other files unaffected. |
| A Stem returns 404 | Marked failed with no retry (refusal is final). |
| Decline or Esc on the US dialog | No request, selection kept. |

The refusal check is by `ApiError.status === 404`, never by message text, so no screen can learn why a record was refused. Messages never include a status code, a stack, an id or a URL.

## Accessibility, motion, phone width

- **Needle.** The tone arm stays one real button with `aria-pressed`. A `role="status"` region announces needle state within the same render (well under 1 s). The loading line is also `role="status"`.
- **Séance table.** Solo, mute, lock and step cells are native buttons with `aria-pressed` and labels that name the Track or the voice and step. The grid is one Tab stop with arrow keys. Pad keys are visible text and the accessible name. The tempo field has a visible label, `aria-invalid` and an `aria-live="polite"` message for rejects and clamps. The phrase card's number fields give a non-pointer way to select a phrase.
- **Export sheet.** Native `<dialog>` for the confirmation. Every control is a button, link or checkbox with text. File status lines are in an `aria-live="polite"` list. Focus returns to "Leave an offering" when the dialog closes.
- **Contrast and focus.** Existing tokens are kept. Every new interactive element gets `:focus-visible` with the existing ring colour; new text colours are checked against WCAG 2.2 AA at implementation.
- **Reduced motion.** The Summon rise becomes a fade of at most 200 ms, the tone arm swing keeps its existing reduced-motion rule, the step playhead is a static outline, and the dust layer keeps its existing rule.
- **Phone width (360 px).** Shop floor, turntable and export sheet have no horizontal scroll. The séance table is desktop-first: pads wrap to 4 by 2 with no scroll (requirement 6.12); the 16-step grid scrolls horizontally inside its own card below 640 px, and keeps its focus ring visible; the lock button is the touch path because HTML5 drag does not run on most touch screens.
- **Sound.** Nothing plays until the needle drops, Play is pressed or a pad is played. Interface sounds: none are added.

## Security

- No new secrets, tokens or keys. No remote resource: no CDN, no external fonts, no analytics. The only network calls are same-origin `/api/*` and `/audio/*`.
- API-supplied audio paths are accepted only under `/audio/` (existing `parseStem` check, reused by `file()`). API-supplied links go through `webUrl` before becoming an `href` (existing).
- File names are built from catalog text, so `exportFileName` is the only way a name reaches `download`. Blob URLs are revoked after use.
- The provenance request is a function that requires an explicit confirmed flag from the reducer state; no code path builds the URL with `us=confirmed` before the dialog's confirm action.
- No `dangerouslySetInnerHTML`. The provenance text is saved, never rendered as HTML.
- Worker change is read-only: one extra `SELECT` on published stems in the cleared branch, parameterized, and a parse that cannot throw out of the route (the outer `dispatch` still turns any throw into the Refusal).
- Development-only code (readout, preview ribbons) is checked out of the production bundle by `check:bundle`.
- `src/rights/` and `tests/rights/` stay byte-for-byte unchanged. The Python pipeline is untouched and cannot import any of this.

## Testing Strategy

**Frameworks.** Vitest 5.1.0 and fast-check 4.10.2, already installed. `tests/app/**/*.test.ts` runs in the `node` project, so the five property files and all pure unit tests run in plain Node. `tests/worker/**` runs in workerd. No Testing Library or jsdom is added: the existing screen tests use `renderToStaticMarkup` and element-tree walking, and everything with behavior is in a pure module, so the same style covers it. Engine code (`src/app/engine/`) is not imported by any automated test; it is covered by the manual checks below and by fakes where a function takes its dependencies as arguments.

Each property runs at least 100 cases (`fc.assert(..., { numRuns: 100 })`; 200 for P22). Each carries a comment `Feature: record-shop, Property <n>: <text>` and its P-ID in the test title. A failing seed is kept in the test as a regression example.

### Shared generators (`tests/app/generators.ts`)

```ts
import fc from "fast-check";

export const stemTempo = fc.double({ min: 40, max: 240, noNaN: true, noDefaultInfinity: true });
export const sessionTempo = fc.integer({ min: 60, max: 180 });
export const bars = fc.integer({ min: 1, max: 64 });

// Ratio exactly sqrt(2) or 1/sqrt(2) times a power of two (up to floating-point error), plus
// exact ratios 1, 2 and 1/2, to exercise the Fold tie-break. Kept inside 40..240.
export const boundaryPair = fc.oneof(
  fc.tuple(sessionTempo, fc.constantFrom(Math.SQRT2, Math.SQRT1_2), fc.integer({ min: -3, max: 3 }))
    .map(([s, half, j]) => ({ stem: s * 2 ** j * half, session: s })),
  fc.tuple(sessionTempo, fc.constantFrom(1, 2, 0.5))
    .map(([s, r]) => ({ stem: s * r, session: s })),
).filter(({ stem }) => stem >= 40 && stem <= 240);

// Start >= 0, end later by >= 80 ms, end <= 600 s, non-integers included.
export const phrase = fc.double({ min: 0, max: 599.92, noNaN: true, noDefaultInfinity: true }).chain((start) =>
  fc.double({ min: Math.min(600, start + 0.08), max: 600, noNaN: true, noDefaultInfinity: true })
    .map((end) => ({ start, end })),
);

// Export name parts
const RESERVED = [..."<>:\"/\\|?*"];
const reserved = fc.array(fc.constantFrom(...RESERVED), { minLength: 1, maxLength: 50 }).map((a) => a.join(""));
const controls = fc.array(fc.integer({ min: 0, max: 0x1f }).map((n) => String.fromCharCode(n)), { minLength: 1, maxLength: 20 }).map((a) => a.join(""));
const DEVICES = ["CON", "PRN", "AUX", "NUL", ...[1,2,3,4,5,6,7,8,9].flatMap((n) => [`COM${n}`, `LPT${n}`])];
const device = fc.tuple(fc.constantFrom(...DEVICES), fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }), fc.constantFrom("", ".", " ", ". ", ".txt", ".wav ", " .x"))
  .map(([d, flips, tail]) => [...d].map((c, i) => (flips[i % 5] ? c.toLowerCase() : c.toUpperCase())).join("") + tail);
const lone = fc.constantFrom("\ud800", "\udc00", "a\ud83d", "\ude00b");
const blank = fc.constantFrom("", " ", "   ", "\t\n", ".", "...", ". .", " . ");
const long = fc.oneof(fc.string({ minLength: 200, maxLength: 1000 }), fc.constant("あ".repeat(500)), fc.constant("😀".repeat(400)));
export const namePart = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 100 }),
  fc.string({ unit: "binary", maxLength: 1000 }),
  fc.string({ unit: "grapheme-composite", maxLength: 60 }), // emoji, combining marks
  fc.constant("שלום עולם\u202Eexe"),                         // right-to-left text and an override
  reserved, controls, device, lone, blank, long,
);
export const yearPart = fc.oneof(fc.integer({ min: 1800, max: 2100 }), fc.integer(), fc.double(), namePart);
export const kindPart = fc.oneof(
  fc.constantFrom("voice", "band"),
  namePart.map((n) => `instrument-${n}`),
  namePart,
);
export const nameParts = fc.record({ artist: namePart, title: namePart, year: yearPart, kind: kindPart });
export const extension = fc.constantFrom(".wav", ".txt");

// Catalog_API answers for the export offer
const stem = fc.record({ kind: kindPart, format: fc.constantFrom("wav", "mp3"), bytes: fc.nat(), url: fc.constant("/audio/x/voice?format=wav") });
const stems = fc.array(stem, { maxLength: 6 });
const wavVoiceAndBand = fc.constant([
  { kind: "voice", format: "wav", bytes: 1, url: "/audio/x/voice?format=wav" },
  { kind: "band", format: "wav", bytes: 1, url: "/audio/x/band?format=wav" },
]);
const maybeStems = fc.oneof(fc.constant(undefined), stems, wavVoiceAndBand);
export const clearedAnswer = fc.record({ kind: fc.constant("record" as const), record: fc.record({ status: fc.constant("cleared"), stems: maybeStems }, { requiredKeys: ["status"] }) });
export const arrivingAnswer = fc.record({ kind: fc.constant("record" as const), record: fc.record({ status: fc.constantFrom("arriving", "locked", "hidden", ""), stems: maybeStems }, { requiredKeys: ["status"] }) });
export const refusedAnswer = fc.constant({ kind: "refused" as const });
export const lockedAnswer = fc.oneof(arrivingAnswer, refusedAnswer);
export const selection = fc.array(kindPart, { maxLength: 8 });
```

The generators hold no slur and no offensive string. Lone surrogates in the `lone` set and the `binary` unit cover the "never split a surrogate pair" rule. fast-check's `unit` option names are checked against the installed typings at implementation.

### Property tests

| Test | Generators | Assertion |
| --- | --- | --- |
| `P10-tempo-lock-bar-duration` | `stemTempo`, `sessionTempo`, `bars`, plus `boundaryPair` | `Math.abs(scheduledPlaybackSeconds(n, lock.foldedTempo, lock.rate) - n * 240 / session) <= 0.001` |
| `P13-tempo-fold-rate-range` | `fc.tuple(stemTempo, sessionTempo)` and `boundaryPair` | The assertions in Property 2, against a brute-force scan of k from −12 to 12 |
| `P20-chop-slices-tile-selection` | `phrase` | The assertions in Property 3; `validatePhrase(phrase).ok` is true for every generated value |
| `P21-export-offers-nothing-when-locked` | `lockedAnswer`, `selection` | `choices.length === 0` and `enabled === false` |
| `P22-export-file-name-safe` | `nameParts`, `extension` | Each clause in Property 5, written as a separate `expect`, plus a second call for determinism |

### Unit and example tests

Pure modules (`tests/app/audio/`, `tests/app/lib/`):

- `tempo.test.ts`: `normalizeStemTempo` for missing, 0, negative, `NaN`, `Infinity`, a string, and `5e-324` (ratio overflows, so `lockFor` returns `null`); `lockFor` at the named examples (120 BPM at session 120 is `none`, rate 1; 80 at 160 is `double time`; 240 at 90 is `half time`); recompute from the Stem's own tempo after a session change (requirement 5.5); `describeLock` text for each fold; `parseSessionTempo` at `"59.5"` (clamped to 60), `"100.5"` (101), `"180.4"`, `"180.5"` (clamped to 180), `"-5"`, `""`, `"abc"`, `"1e3"`, `"0x10"`, `" 75 "`.
- `bars.test.ts`: `barSeconds(120) === 2`; a 16-step pass equals one bar.
- `grid.test.ts`: `emptyPattern` is 5 by 16 (80 cells); toggle twice restores; `voicesAt` for several steps; a tempo change leaves the pattern value unchanged; `moveCursor` for arrows, Home, End and clamping at the edges.
- `chop.test.ts`: `validatePhrase` at 0.079, 0.08, 0.0800000001, and start 599.92 / end 600; `padKeyAction` ignores repeats, `typing`, ctrl, alt and meta, accepts lower and upper case, ignores `Q`; `isTextEntry` for `input[type=text]`, `textarea`, `select`, a checkbox (false) and contenteditable; `frameRanges` boundaries are contiguous at several rates; slice length in frames equals `round(length / rate * sampleRate)` within one frame.
- `peaks.test.ts`: bucket count, values in [0, 1], silence gives zeros.
- `fileName.test.ts`: the long-name rule keeps year, kind and extension while artist and title shrink; a name that needs truncation does not split `😀`; `CON.x` as an artist gets an underscore; `.txt` for provenance; fallbacks for empty parts.
- `exportSheet.test.ts`: a cleared record with `wav` and `mp3` stems offers only `wav`, in voice, band, instrument order; `original`, `clean` and `dust` are never offered; a cleared record with no stems offers nothing; the reducer: `start` with no selection does nothing, `decline` keeps the selection and `confirmed` false, only `confirm` reaches `running`, `fileFailed` keeps earlier `done` files, `refused` ends in `refused`.
- `seance.test.ts` (extend): `tracksOf` groups formats, orders voice, band, instruments, carries `tempoBpm`; `effectiveMix` drops unavailable kinds so a muted-out soloed Track cannot silence the rest; the existing cases stay.
- `playback.test.ts` (extend): `drop` with an element already playable goes to `playing`; `drop` otherwise goes to `loading`; `waiting` returns to `loading`; `lift` keeps `progress`; `version` while down returns to `loading`.
- `route.test.ts` (extend): `#/record/x/export` parses to `export`; malformed ids fall back to the floor; `exportHash` round-trips.
- `search.test.ts`: trim, null on empty and spaces, length cap constant.

API client (`tests/app/api/client.test.ts`, extend) with an injected fetcher: `search` builds `?q=` with the encoded trimmed query; `provenance` sends `us=confirmed` and `accept: text/plain` and returns the body byte for byte; `parseStem` reads a valid `tempoBpm` and drops `0`, `-1`, `"x"` and `Infinity`; `rights` parses; the timeout aborts a never-resolving fetcher with `timeoutMs: 10` and raises `network`; a caller abort is not turned into a network error; `file()` refuses a path outside `/audio/`.

Screens (`tests/app/screens/`, `renderToStaticMarkup` and tree walking, as now):

- Shop floor: sealed sleeve shows "January 1, 2027" and no play control; search input has `maxLength=100`; empty query sends no request (fake `api`); zero results shows the query text; failure shows "Try again" and no status code.
- Turntable: `phase: "loading"` renders the loading status; a sealed record renders no arm; a 404 renders no "Try again"; both `clean` and `dust` render the switch, otherwise none.
- Séance: a cleared record with voice and band renders exactly two Track rows each with solo, mute and lock; an `arriving` record renders "not on the table", no Track and no Summon; a Track marked unavailable renders disabled buttons and the text "Unavailable"; no preview ribbons are offered when real stems exist (existing tests kept).
- Export sheet: locked, arriving and refused render zero download controls and the same message text; the exact phrase "our reading of US law, not legal advice" is present; the dialog text names that the song can still be protected outside the US.
- `runExport` with fake `fetchProvenance`, `fetchStem` and `save`: no call is made before `confirm`; after a decline, zero calls; provenance is requested first and a 404 on it means zero `save` calls and zero stem requests; the saved provenance bytes equal the response text; a failure on one Stem leaves earlier saves, and `retry` calls `fetchStem` for that Stem only; a 404 on a Stem offers no retry.

Worker (`tests/worker/`, extend `api.test.ts`, add `tempo.test.ts`): `medianBpmOf` returns the number for `{"medianBpm":88.2}`, and `null` for `null`, `""`, `"not json"`, `"[]"`, `{"medianBpm":0}`, `{"medianBpm":-1}`, `{"medianBpm":"x"}`; a cleared record with a seeded `tempo_map_json` lists `tempoBpm` on that stem and none on the others; an arriving record and a refusal are byte-identical to before; a record with a corrupt map still returns 200 with no `tempoBpm`. The seeding uses the existing `tests/worker/shop.ts` harness.

### Purity check (requirement 9.10)

`tests/app/audio/purity.test.ts` reads every `.ts` under `src/app/audio/` plus `src/app/lib/exportSheet.ts` and `src/app/lib/fileName.ts` and runs the exported `findViolations(fileName, source)` from a small helper in the same test directory. The helper first strips comments and string and template literals, then looks for:

- **Imports** (`import … from`, `import("…")`, `require`): any specifier that resolves into `src/rights`, `src/catalog` or `src/worker`; any bare package import (the pure modules import no package); a value import from outside the checked set. `import type` from `src/app/api/` is allowed.
- **APIs**, as whole words: `Date.now`, `new Date()` with no argument, `performance`, `setTimeout`, `setInterval`, `requestAnimationFrame`, `queueMicrotask`, `Math.random`, `crypto`, `document`, `window`, `navigator`, `localStorage`, `sessionStorage`, `fetch`, `XMLHttpRequest`, `WebSocket`, `AudioContext`, `OfflineAudioContext`, `BaseAudioContext`, `AudioWorkletNode`, `AudioBuffer`, and `fs`, `node:` imports.

A violation is reported as `src/app/audio/chop.ts: forbidden API "Math.random"` or `…: forbidden import "../../rights/index.js"`. The test has two parts: the real files must report none, and planted source strings (one per rule) must each report the expected message. Planted files are strings, so no violating file is ever written to the repo.

### Bundle checks

`scripts/check-bundle.ts` (run with `tsx`) exports `findLeaks(files, markers)` and, when run directly, scans the built assets after `vite build`. `tests/app/build/bundle-scan.test.ts` unit-tests `findLeaks` with planted strings. The build run itself is a command, not a test, because the Cloudflare plugin build is slow.

### Commands (PowerShell 7, from the repo root)

```powershell
npm install --save-dev --save-exact tone@15.1.22 signalsmith-stretch@1.3.2   # only after the owner approves the dependency list
npm run typecheck
npx vitest --run tests/app
npx vitest --run tests/app/P22-export-file-name-safe.property.test.ts
npx vitest --run tests/worker/api.test.ts tests/worker/tempo.test.ts
npm test
npm run build
npm run check:bundle
```

Local data, always `--local`, never `--remote`. The local D1 and R2 identities are those in the catalog-api tooling notes (`DB-gramophantom`, bucket `gramophantom-audio`):

```powershell
cf d1 raw DB-gramophantom --local --command "SELECT side_id, kind, format, tempo_map_json FROM stems LIMIT 5"
cf r2 objects list --bucket-name gramophantom-audio --local
```

The owner runs the dev server (`cf dev`) in their own terminal for the manual checks. No `cf deploy` is run, nothing is committed, and the exact `cf d1 raw` argument form is confirmed with `cf d1 raw --help` before use.

## Only checkable once real stems exist

Fixtures and generated buffers (at most 10 s each, requirement 9.4) check the math and the wiring. These behaviors need real stems or real devices, each for the reason given.

| Behavior | Why a fixture cannot cover it |
| --- | --- |
| Tempo-map accuracy (is the median tempo right for the record) | The map comes from the pipeline's beat tracking on real, noisy 78s. A fixture only returns what we wrote into it. |
| Fold musically right (a slow blues folded to double time) | The fold picks the closest rate, not the right feel. Whether it sounds right is a listening judgement on real tempos. |
| Stretch artifacts on real vocals at 0.71 and 1.41 | Smearing and phasiness depend on real voices and surface noise; a sine or click track does not show them. |
| Pitch within 10 cents on real material | A generated 440 Hz tone can be measured, but pitch tracking on real voices is ambiguous. The tone check is run by hand in a browser (the worklet cannot run in Node); the voice check is by ear and a tuner. |
| Stem decode time and memory for full-length stems | Fixtures are 10 s. A 3-minute stereo stem is about 63 MB decoded, and the worklet holds a second copy. Phones and many tabs may fail. The stem channel count is the pipeline's choice. |
| Real click-to-sound latency on target devices | Depends on the device's audio output latency, Bluetooth, and whether the browser honours `preload="auto"` (iOS Safari does not prefetch audio). The dev readout measures it on the owner's devices only. |
| Streaming a real 16 MB original with `Cache-Control: no-store` | The Audio_Route sends `no-store`. Whether each browser still streams and seeks smoothly with Range requests under that header, and how fast R2 answers cold, shows only against real files. The local R2 already holds 46 real originals, so this can be tried locally. |
| Waveform appearance | Quiet, noisy or clipped real audio changes how `peaksOf` and `normalize` look. |
| Chop feel | Whether 80 ms to a few seconds of real vocal sliced into eighths plays musically, and whether the 3 ms fades click. |
| Pad latency under 50 ms with a stretched phrase | Pads play pre-rendered buffers, so this should hold, but it needs measuring on a device. The render time of a long phrase at 0.71 also needs a real phrase. |
| Beat alignment to the grid | The tempo map has no downbeat offset. Whether a real stem's beats fall on the steps needs real stems. If they do not, a downbeat or loop-point field in the pipeline output is needed. |
| Drum kit level against real stems | Levels are set by ear against real material. |
| Long-run sync and drift (5 minutes) | Tone's Transport and the worklet share one audio clock, so drift should be nil; only a long listen with real stems confirms it. |
| Export of full-length WAVs in sequence | Browser prompts for multiple downloads, memory for a 30 MB blob, and mobile behaviour. |
| Real artist and title strings in file names | The catalog's real performers can be long or odd; the generator is broad but the real list is the final test. |

## Open Decisions and Spikes

The owner has approved the decisions under "Settled". The spikes under "Still to confirm" run as tasks and report results.

### Settled

1. **Tempo-map JSON shape.** `tempo_map_json` is `{"medianBpm": number}`. The pipeline spec writes that key. No further confirmation is needed before the Worker task.
2. **Install.** Approved: `npm install --save-dev --save-exact tone@15.1.22 signalsmith-stretch@1.3.2`. It runs in the install task only, and the license-check script runs right after it. The spike task comes next.
3. **`Cache-Control: no-store` on `/audio/*` stays.** This spec makes no Worker header change. A late task checks streaming and seeking by hand (see "Still to confirm", item 4).
4. **New directories.** `scripts/` and `src/app/engine/` are approved. The tasks that create them also add them to `structure.md`.
5. **Second download of the original for waveform peaks is accepted for now.** Follow-up for the pipeline spec: compute the peaks overnight and publish them, so the browser need not download and decode the original a second time.

### Confirmed by the spike, and still to confirm

1. **Tone on a native context: confirmed in Chromium 156 (2026-11-22); Firefox and Safari pending manual check (task 14.9).** `Sequence`, `Transport`, `MembraneSynth`, `NoiseSynth` and `MetalSynth` run on `Tone.setContext(native, true)`, it constructs no further `AudioContext`, `rawContext` is the native one, and the stretcher node builds on the same context. One expectation changed: `import("tone")` constructs **1** `AudioContext`, not 0, and the spike panel reports it as expected, closed at once. Mechanism: Tone's `index.js` evaluates `getContext().transport` at import, which builds one Tone-owned `AudioContext`. `Tone.setContext(native, true)` disposes it. It makes no sound and exists only from when the lazy engine chunk loads (the séance table, never the shop floor or turntable). Requirement 3.9 still holds, because no audio starts until play or a pad is pressed. The owner accepted this on 2026-11-22. The fallback (Tone on its own wrapper context with a clock offset) does not apply.
2. **Signalsmith scheduling and offline render: confirmed in Chromium 156 (2026-11-22); Firefox and Safari pending manual check (task 14.9).** `schedule({ output, rate })` without `input` continues from the current position (slopes 1.000 and 1.414), `inputTime` updates every 0.056 s with `setUpdateInterval`, `stop()` holds, and the node renders pad slices inside an `OfflineAudioContext` (voiced 0.7063 s against 0.7071 s, 8 slices voiced, setup 13 ms plus render 25 ms). Findings for the engine: `inputTime` can step back by up to about 0.09 s right after `schedule()` (largest seen 0.068 s; a reporting quirk, not a restart, so do not treat a small step back as a restart); and every node method returns a Promise, including `latency()` (0.12 s), so the code must `await` it. The pre-render fallbacks (recorded real-time pre-render, pads at unlocked rates only) do not apply.
3. **wavesurfer details.** Confirm `ws.load("", [peaks], duration)` draws without a source, and that `load(url, peaks, duration)` on an element that already has that `currentSrc` does not restart the stream. Both are read from the 8.1.0 source (`setSrc` returns early on an equal URL, and the empty-URL branch exists), but they have not been run.
4. **Streaming and seeking under `no-store` (late manual check).** A late task tries streaming and seeking a real original from local R2 under `cf dev` (`--local` only) and reports the result. If a browser cannot seek or re-buffer under `no-store`, the report goes to the owner, because the fix (for example `private, max-age=0`) is a Worker header change outside this spec.

No other open questions remain. The requirements cover the behavior; this design chose one way to build each part and gave the reason.
