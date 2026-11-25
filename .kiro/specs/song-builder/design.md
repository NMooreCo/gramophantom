# Design Document

## Overview

Song-builder extends the Seance_Table from a one-loop instrument into a song workshop built on top of the existing shop-redesign table: Scenes save the table's state, Spirit_Synths play melodies over the record's own key, the Dance_Card arranges Scenes into a Song, and Bounce renders a WAV with the same provenance as the stem exports. Everything new is additive to `tableCore.ts`'s transport, pad renderer and lane voices; nothing in `src/rights/` or the export/provenance path changes behaviour.

The work splits into layers that match the existing architecture:

1. **A worker/API addition** (Requirement 1): `musicalKey` flows from the catalog to `StemInfo`, read-only.
2. **Pure Audio_Modules** (`src/app/audio/`): key parsing, scale snap, quantise, roll-note edits, scene snapshot/apply maths, song timeline, synth parameter functions, patch/project validators, WAV writer, peak guard. All pass the existing purity scan unmodified in spirit — new files are added to its file list.
3. **UI-side pure logic** (`src/app/lib/`): the Store, file-name wrappers, announcement text, keyboard-to-note mapping.
4. **The Engine** (`src/app/engine/`): voices built on `BaseAudioContext` (shared by the live `AudioContext` and the offline `OfflineAudioContext`), the scene applier, the song player, the recorder, MIDI, and the bounce renderer.
5. **Screens** (`src/app/screens/SeanceTable/`): SceneStrip, PadStepRow, SynthPanel, MelodicRoll, DanceCard, BounceDialog, KeyboardPlay, MidiConnect, wired into the existing `Table` component and `deskTab`.

## Architecture

```mermaid
flowchart TD
  subgraph Worker
    API[routes/api.ts record route]
    TEMPO[routes/tempo.ts loadStemMarks]
    API --> TEMPO
  end
  subgraph AppPure["App — pure (src/app/audio/)"]
    KEY[recordKey.ts]
    SCALE[scale.ts snapToScale]
    QUANT[quantise.ts]
    ROLL[rollNotes.ts]
    SCENE[sceneModel.ts]
    SONGT[songTimeline.ts]
    SYNTH[synthParams/*.ts per Engine_Kind]
    PATCH[patchSchema.ts]
    PROJ[projectSchema.ts]
    WAV[wav.ts writer]
    PEAK[level.ts peak + gain — existing, extended]
  end
  subgraph AppLib["App — UI logic (src/app/lib/)"]
    STORE[store.ts]
    FNWRAP[bounceFileName.ts wraps fileName.ts]
    KBMAP[keyboardNotes.ts]
    ANN[announce.ts — existing]
  end
  subgraph Engine["App — engine (src/app/engine/, BaseAudioContext)"]
    VOICES[synthVoices.ts: Sampler + 5 Generated_Engines]
    LIMITER[masterChain.ts]
    APPLIER[sceneApplier.ts]
    SONGPLAYER[songPlayer.ts]
    RECORDER[recorder.ts]
    MIDI[midi.ts]
    BOUNCE[bounce.ts]
    CORE[tableCore.ts — extended]
  end
  subgraph Screens["src/app/screens/SeanceTable/"]
    SS[SceneStrip.tsx]
    PSR[PadStepRow.tsx]
    SP[SynthPanel.tsx]
    MR[MelodicRoll.tsx]
    DC[DanceCard.tsx]
    BD[BounceDialog.tsx]
    KP[KeyboardPlay.tsx]
    MC[MidiConnect.tsx]
  end
  API -->|musicalKey| CLIENT[api/client.ts]
  CLIENT --> KEY
  Screens --> AppPure
  Screens --> AppLib
  Screens --> Engine
  Engine --> AppPure
  VOICES --> LIMITER
  BOUNCE --> VOICES
  BOUNCE --> WAV
  BOUNCE --> PEAK
  BOUNCE -->|reuses| RUNEXPORT[runExport.ts, fileName.ts — unchanged]
```

### Purity boundary (unchanged rule, new files)

`src/app/audio/*` and the pure files under `src/app/lib/*` listed in `tests/app/audio/purity.test.ts` must do no I/O, hold no `AudioContext`/DOM/clock read, and import nothing from `src/rights/`, `src/catalog/`, `src/worker/` or `src/app/engine/`. Every new pure file listed below is added to that test's `files` array (the only edit to that test). `src/app/engine/*` is the only place new code touches `AudioContext`/`OfflineAudioContext`/Tone/the Stretcher, matching the existing rule for `tableCore.ts`.

## Research findings

- **Transport and look-ahead are reused as-is.** `tableCore.ts` already runs one Tone `Transport`, a `setInterval` scheduler at `SCHEDULER_INTERVAL_MS` (50 ms) with `LOOK_AHEAD` 0.2 s (`tick()`/`nextBoundary()` in `audio/loop.ts`), and `drums.ts` already schedules a `Tone.Sequence` at `"16n"`. Synth notes, the Pad_Step_Row and Section changes hook into the same `tick()`/Sequence path — no second clock.
- **Voices must share one code path live and offline.** `stretcher.ts`'s `BufferVoice`/`StretchVoice`/`createStretchNode`/`renderSlices` already take a `BaseAudioContext` (real or offline) and are the existing precedent for the "build on `BaseAudioContext`" rule this spec extends to synths and drums.
- **`DynamicsCompressorNode` is not a brickwall limiter.** It is a soft-knee gain-reduction node with attack/release times; a transient inside its attack window can still exceed its threshold at the output. The design therefore keeps the existing master `DynamicsCompressorNode` for glue/loudness control, and additionally applies an **attenuate-only final peak scan** (a pure function, extending `audio/level.ts`) over the fully rendered offline buffer before writing the WAV, which is what actually guarantees the -1 dBFS ceiling (Requirement 9.4, 11.7, 11.15).
- **`musicalKey` already round-trips through the catalog.** `pipeline/tempo.py` writes `format_key()` output matching `KEY_PATTERN`; `migrations/0001_catalog.sql` has `stems.musical_key`; `src/catalog/manifest.ts`/`publisher.ts`/`policy.ts` already carry `musicalKey` end to end into the `stems` table. Only the read side (`routes/tempo.ts` → `routes/api.ts` → `api/types.ts` → `api/client.ts`) is missing. The pipeline always writes sharps and a signed cents value (confirmed by `format_key`'s `'-' if c < 0 else '+'` and `TONICS`), so assumption 2 in requirements.md is resolved: **sharps only, always signed cents, no flats** — no requirements change needed.
- **`exportFileName` cannot take `song`/`scene-<letter>` kinds without lying about `StemChoice`.** Its signature (`FileNameParts` with a free-text `kind: string`) already accepts any string for `kind` — `"song"` and `"scene-<letter>"` pass through unchanged, since the function only cleans and caps text, it does not validate the kind against a fixed list. So **no wrapper is even needed for the kind field**; the thin wrapper (`bounceFileName.ts`) exists only to supply `artist`/`title`/`year` from the record and compute the kind string, keeping `fileName.ts` itself untouched (Requirement 11.12, 11.17).
- **No existing catalog-API shape test breaks.** `tests/worker/api.test.ts`, `tests/worker/marks.test.ts` and `tests/worker/P30-withheld-listing-has-no-url.property.test.ts` assert `stems[i]` with `toEqual`/`toMatchObject` on specific keys (`tempoBpm`, `beats`, `loopPoints`, `kind`, `format`, `bytes`, `url`); none asserts the **absence** of other optional keys on a stem that would newly gain `musicalKey`, and none seeds a `musical_key` column today, so none of those assertions change behaviour. The one row to add: a new worker test in `tests/worker/marks.test.ts` style for `musicalKey` valid/missing/invalid/not-cleared (Requirement 1.7).

## Components and interfaces

### 1. `musicalKey` read path (Requirement 1)

| File | Change |
|---|---|
| `src/worker/routes/tempo.ts` | Add `isValidMusicalKey(text)` and extend `StemMarks` with `musicalKey?: string`; `loadStemMarks` reads `musical_key` column, validates, sets `entry.musicalKey` only when valid. |
| `src/worker/routes/api.ts` | In the stems map, `if (mark?.musicalKey !== undefined) out.musicalKey = mark.musicalKey;` — same pattern as `tempoBpm`/`beats`/`loopPoints`. Only for cleared records' published stems; withheld listing and arriving records are untouched (they already carry no stem detail). |
| `src/app/api/types.ts` | `StemInfo.musicalKey?: string`. |
| `src/app/api/client.ts` | `const mk = x["musicalKey"]; if (mk !== undefined) { if (typeof mk !== "string" || !KEY_RE.test(mk)) return shape(...); stem.musicalKey = mk; }` — malformed answer is refused per Requirement 1.6. |

Validator regex (both Worker and client, duplicated as two tiny pure checks — no shared runtime module across the Worker/App boundary, matching how `tempoBpm` etc. are each independently validated today):

```
^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (major|minor) ([+-]\d{1,2})c$
```
with an added range check `-50 <= cents <= 50` (the regex caps digits at 2 but `99` must still be rejected in code, not just by the regex).

### 2. `audio/recordKey.ts` (pure)

```ts
export type Tonic = 0|1|2|3|4|5|6|7|8|9|10|11; // C=0 .. B=11, sharps only
export interface RecordKey { tonic: Tonic; mode: "major" | "minor"; cents: number } // -50..50

export function parseRecordKey(text: string): RecordKey | null;
export function formatRecordKey(key: RecordKey): string; // round-trip partner of parseRecordKey
```
Requirement 1.9's round-trip property (P35, see Correctness Properties) is `parseRecordKey(formatRecordKey(k)) ≈ k` for every valid `RecordKey`.

### 3. Scenes (Requirement 2) — `audio/sceneModel.ts` (pure) + `engine/sceneApplier.ts` (impure)

```ts
// audio/sceneModel.ts
export interface LaneSceneState { mute: boolean; solo: boolean; locked: boolean }
export interface Scene {
  name: string; // trimmed, <=24 chars
  lanes: Record<string, LaneSceneState>; // only kinds the record has, by sceneApplier at apply time
  phrase: { kind: string; start: number; end: number } | null;
  pattern: Pattern;            // reuse audio/grid.ts
  padSteps: PadStepRow;        // new: (number|null)[16]
  parts: SynthPart[];          // up to 4, see §6
}
export type SceneSlot = Scene | null; // 8 slots, A..H

export function emptyScene(name: string): Scene;
export function snapshotScene(name: string, lanes, phrase, pattern, padSteps, parts): Scene; // pure copy
export function duplicateScene(scene: Scene): Scene; // deep copy, same name
export function clearScene(scene: Scene): Scene; // keeps name, empties everything else
export function renameScene(scene: Scene, name: string): { ok: true; scene: Scene } | { ok: false; reason: "too-long" };
```

`engine/sceneApplier.ts` owns *when* a Scene reaches the Table_API:

- Stopped: call `table.setMix/setPhrase/setPattern/...` immediately (criterion 2.3, within 100 ms — these are synchronous state writes, pad re-render is already debounced in `tableCore.ts`).
- Playing: register `nextBoundary(lastBoundary, period, tone.now(), LOOK_AHEAD)` (reusing `audio/loop.ts`, same function `tableCore.ts` already uses internally) via a small public hook, `TableEngine.onNextBoundary(cb)`, added to `tableCore.ts`'s `TableEngine` interface — the scheduler's existing `tick()` loop calls registered callbacks when a boundary fires, so scene switches ride the same 50 ms poll instead of adding a timer.
- Applying a Scene only ever touches lanes the record has (`lanes[kind]` skipped for lanes not in `rts`); a `Greyed_Lane`'s stored state is ignored by construction, since `sceneApplier` iterates the record's own track list, not the Scene's stored keys.
- Phrase validity (criterion 2.7: inside the track, ≥80 ms) is checked with the existing `validatePhrase` from `audio/chop.ts` before calling `setPhrase`; an invalid stored phrase is dropped and `say("Scene's phrase was out of range")` fires instead of a Table_API call.

**Pad buffers across a Scene switch.** `setPhrase` already triggers `tableCore.ts`'s existing debounced `renderPads()` (250 ms). A Scene switch therefore does not pre-render; it calls `setPhrase` and lets the existing debounce/`padsBusy` flag do its job — `Pads.tsx` already disables hits while `padsBusy`. This reuses the existing mechanism rather than adding pre-render/caching machinery (see Risks for the one gap this leaves: a Scene applied at a bar boundary during playback may have a ~250 ms window with stale pads).

Undo (2.11–2.12): one `{ sceneIndex, before: Scene | null }` slot in `sceneModel`'s owning React state (UI-level, not engine); a new destructive action overwrites it.

### 4. Pad-step row and recording (Requirement 3)

- `audio/quantise.ts`: `export function quantiseToStep(positionSteps: number): number` — `Math.round` with ties-up (`Math.floor(x + 0.5)` clamped to [0,15]), matching 3.12's "tie goes up".
- `audio/padStepRow.ts`: `type PadStepRow = ReadonlyArray<number | null>` (length 16) + `setStep`, `clearStep`.
- Playback: `tableCore.ts`'s existing `tick()` already walks step boundaries for the drum `Sequence`; the Pad_Step_Row reuses the **same** `Tone.Sequence` callback shape — `engine/padStepPlayer.ts` builds one more `Tone.Sequence` at `"16n"` (same pattern as `drums.ts`) that calls `table.playPad(index)` for the step's stored pad, inside the existing look-ahead, meeting the 10 ms criterion (3.3) the same way drum hits do today.
- Recording: `engine/recorder.ts` is a thin impure wrapper: on each Pad hit (click/touch/key) while armed and playing, it reads `table.beatPosition()` (existing API), converts to steps (`beats * 4`), calls `quantiseToStep`, and writes via `setStep`. Each Take is `{ before: PadStepRow, after: PadStepRow }`; "Undo take" restores `before`. A ring buffer caps at 20 (3.10).
- Wrap-around (3.7): if the raw step position modulo 16 falls in `[15.5, 16)`, write to step 0 of the pattern instead (pure helper in `audio/padStepRow.ts`: `wrapStep(stepFloat): number`).

### 5. Spirit synths (Requirements 4–5, 9)

All synths are built on `BaseAudioContext` so one code path serves live playback and the offline bounce, mirroring `stretcher.ts`'s existing precedent.

```ts
// src/app/audio/synthParams/types.ts (pure)
export type EngineKind = "sampler" | "theremin" | "music-box" | "parlour-organ" | "ether-pad" | "upright-bass";
export interface VoiceParams {
  // every field is a finite number or a short array of finite numbers — no Web Audio types
  freqs: number[]; gains: number[]; times: { attack: number; decay: number; sustain: number; release: number };
  extra: Record<string, number>; // engine-specific (ratio, drawbars, subLevel, ...)
}
export function paramsFor(kind: EngineKind, patch: Patch, note: number, keyCents: number): VoiceParams;
```

`src/app/engine/synthVoices.ts` (impure, `BaseAudioContext`) reads a `VoiceParams` and builds the actual node graph (`OscillatorNode`/`BiquadFilterNode`/`GainNode`/`AudioBufferSourceNode` for the Sampler) — never computing a frequency or gain itself, so live and offline hear the same numbers (Requirement 5.9, 9.8).

| Engine_Kind | Params (pure fn module) | Nodes built |
|---|---|---|
| `sampler` | `synthParams/sampler.ts`: pitch ratio `2^((note-root)/12)`, envelope, warble curve (wow ≤1 Hz, flutter ≤8 Hz, ≤40 cents @ 100%) | `AudioBufferSourceNode` (looping or one-shot) → filter → envelope gain |
| `theremin` | `synthParams/theremin.ts` | `OscillatorNode` (sine) + vibrato LFO + glide via `setTargetAtTime` |
| `music-box` | `synthParams/musicBox.ts` | FM pair (`OscillatorNode` → `GainNode` → carrier frequency) |
| `parlour-organ` | `synthParams/parlourOrgan.ts` | 9 additive `OscillatorNode`s summed, drawbar gains |
| `ether-pad` | `synthParams/etherPad.ts` | 2–3 detuned saws → `BiquadFilterNode` with slow LFO sweep |
| `upright-bass` | `synthParams/uprightBass.ts` | sub sine + plucked `BiquadFilterNode`-shaped noise burst |

Tune-to-record (4.9): `keyCents` is passed into `paramsFor`, which detunes the computed frequency by `freq * 2^(cents/1200)` — one line, shared by every engine, in a small pure helper `synthParams/detune.ts`.

Voice management (Requirement 9.1–9.3) lives in `synthVoices.ts`: a per-Synth_Part `Map<noteId, ActiveVoice>` capped at 8; a 9th note calls `.release(now, 0.01)` on the oldest before starting the new one; `table.stop()`/part mute ramps every active voice's gain to 0 over ≤100 ms then disconnects after a `setTimeout` (same retire pattern `tableCore.ts` already uses for stretch voices).

### 6. Synth parts and melodic roll (Requirement 6)

```ts
// audio/rollNotes.ts (pure)
export interface RollNote { pitch: number; step: number; length: number; velocity: number } // 1..127
export interface SynthPart {
  patchId: string; volume: number; mute: boolean; snapMode: "scale" | "chromatic";
  bars: 1 | 2 | 3 | 4; notes: readonly RollNote[];
}
export function placeNote(part: SynthPart, note: RollNote): SynthPart;
export function removeNote(part: SynthPart, step: number, pitch: number): SynthPart;
export function resizeRoll(part: SynthPart, bars: 1|2|3|4): SynthPart; // drops/cuts per 6.13
export function cutAtEnd(note: RollNote, endStep: number): RollNote | null;

// audio/scale.ts (pure)
export function snapToScale(note: number, key: RecordKey): number; // tie-down, clamps 0..127
```

`screens/SeanceTable/MelodicRoll.tsx` is presentational: cream-paper grid, roving-tabindex (Requirement 14.2), one octave window moved by "Octave up/down" within MIDI 24–108, scale-mode row filtering computed from `snapToScale`'s scale membership (a small pure helper `scaleRows(key): number[]` in `audio/scale.ts`). Velocity editing is a labelled number field with ±1/±10 nudge buttons for the focused cell.

Chromatic-off re-snap (6.11), simplified per owner guidance: turning Chromatic off **immediately and irreversibly** snaps every note of that part via `snapToScale` and announces the count moved; this is a normal Scene-content edit, **not** tracked by the single-level Scene Undo (which only covers Clear/Duplicate-over/Delete of a whole Scene). Turning Chromatic back on does not restore pre-snap pitches — there is no separate per-edit undo stack for roll edits. This drops the narrow "only if no edit happened in between" clause from the requirement as unnecessary complexity; see Decisions and risks.

Scene length (6.15) and per-Step playback (6.16) are computed by `audio/songTimeline.ts`'s `sceneLengthBars(scene)` and scheduled the same way as the Pad_Step_Row: one `Tone.Sequence` per active Synth_Part (or one shared sequence iterating all 4 parts per step — chosen to keep Sequence count bounded; see Decisions) calling into `synthVoices.ts`.

### 7. Patches (Requirement 7) — `audio/patchSchema.ts` (pure)

```ts
export interface Patch { name: string; engine: EngineKind; params: Record<string, number>; schemaVersion: 1 }
export type PatchRefusal =
  | "not-json" | "not-object" | "bad-engine" | "bad-name" | "bad-schema-version"
  | "missing-param" | "param-out-of-range" | "extra-param";
export function validatePatch(value: unknown): { ok: true; patch: Patch } | { ok: false; reason: PatchRefusal };
export function duplicatePatchName(name: string): string; // "<name> copy", cut to 32
```
Per-engine param ranges live in each `synthParams/*.ts` module as an exported `const RANGES` object; `validatePatch` looks up ranges by `engine` and checks every required field is present, finite, in range, with no foreign field — satisfying 7.7 without a schema library (no zod; hand-written checks, consistent with the rest of the codebase, e.g. `catalog/manifest.ts`'s hand-written validators).

`PatchFile` export/import (7.8–7.10): `{ format: "gramophantom-patches", schemaVersion: 1, patches: Patch[] }`, validated by iterating `validatePatch` over each entry; a clash on import is renamed by appending ` 2`, ` 3`, ….

### 8. The Dance Card and song timeline (Requirement 10) — `audio/songTimeline.ts` (pure)

```ts
export interface Section { sceneIndex: number; bars: number } // 1..64
export type Song = readonly Section[]; // <=64 sections, <=256 bars total

export function addSection(song: Song, sceneIndex: number, bars: number): { ok: true; song: Song } | { ok: false; reason: "too-many-sections" | "too-many-bars" };
export function removeSection(song: Song, index: number): Song;
export function moveSection(song: Song, from: number, to: number): Song;
export function resizeSection(song: Song, index: number, bars: number): { ok: true; song: Song } | { ok: false; reason: "bad-length" | "too-many-bars" };
export interface Timeline { sections: { start: number; end: number }[]; totalBars: number }
export function timelineOf(song: Song): Timeline;
export function positionToSection(song: Song, positionBars: number): { index: number; offsetBars: number } | null;
```

`engine/songPlayer.ts` drives playback: on "Play song"/"Play from here", it computes the timeline, applies `Section[0].scene` via `sceneApplier` immediately, then registers upcoming Section boundaries the same way `sceneApplier` registers Scene-boundary callbacks — through `TableEngine.onNextBoundary`. **Within a Section, stems loop the Scene's own Phrase_Selection by the existing loop rule** (owner decision): `songPlayer` does not touch `table.setLoop`/anchor logic beyond what `sceneApplier` already sets via `setPhrase`; it only decides *when* to swap to the next Section's Scene. No continuous-stem-across-sections mode is built (out of scope confirmed).

A live Scene-tab override during Song playback (10.16) is tracked as a `liveOverrideSceneIndex` that `songPlayer` consults at the next Section boundary instead of the Song's own scene for that one Section, then clears itself.

### 9. Bounce (Requirement 11)

```mermaid
flowchart LR
  A[User presses Bounce] --> B[ConfirmUs: US-use]
  B -->|confirm| C[fetchProvenance first]
  C -->|404| R[Refuse: ship nothing]
  C -->|ok text| D[Render OfflineAudioContext 48kHz mono]
  D --> E[Build voices: synths, drums, pads, lanes — same param fns as live]
  E --> F[Render in chunks via suspend; progress % + Cancel]
  F --> G[Peak guard: attenuate only, <= -1 dBFS]
  G --> H[wav.ts writer: 24-bit PCM + LIST INFO: INAM/IART/ICRD/ICMT]
  H --> I[save() via runExport's save path + provenance text, same file flow]
```

`engine/bounce.ts`:

- **Context**: `new OfflineAudioContext(1, Math.ceil(seconds * 48000), 48000)` — mono per Requirement 11.5 and assumption 5.
- **Lanes**: reuse `createBufferVoice`/`createStretchNode` from `stretcher.ts` unchanged — they already accept any `BaseAudioContext`. A locked lane that fails to stretch offline falls back to the buffer voice, exactly mirroring `tableCore.ts::syncVoice`'s live fallback (same `try { createStretchNode } catch { buffer }` shape, extracted into a tiny shared helper `engine/voiceFallback.ts` used by both `tableCore.ts` and `bounce.ts` so the fallback logic is written once).
- **Drums**: a plain Web Audio drum renderer (`engine/offlineDrums.ts`), **not** `Tone.Offline`, because `drums.ts`'s synths are built from raw `MembraneSynth`/`NoiseSynth`/`MetalSynth` Tone objects bound to Tone's *global* context via `Tone.setContext` — rebinding Tone's global context mid-bounce would also rebind (and risk breaking) the live table if a user bounces while the table exists. A parallel plain-Web-Audio drum kit (`OscillatorNode`+`BiquadFilterNode` for the kick's pitch sweep, filtered noise for snare/hat/clap) reads the **same pattern data** and is driven by the same bounce scheduler loop as the synths, trading a small amount of sonic fidelity between live (Tone synths) and bounced (plain Web Audio) drums for isolation safety and avoiding a second Tone context lifecycle. This is flagged as a risk below (drum parity) with its own test tolerance.
- **Pads**: `renderSlices` (already `BaseAudioContext`-generic) renders the Scene's 8 pad buffers once per Scene used in the Song/bounce target; `padStepPlayer`'s pattern is replayed by scheduling `AudioBufferSourceNode.start()` calls directly against the offline context's absolute time (no Tone.Sequence offline — the bounce scheduler is a single pure "compute every event's absolute start time" step, see below).
- **Parts**: synth notes for every Section are flattened ahead of time into a single pure function:

```ts
// audio/bounceSchedule.ts (pure)
export interface ScheduledEvent { atSeconds: number; kind: "synth" | "pad" | "drum"; /* + payload */ }
export function scheduleSong(song: Song, scenes: readonly Scene[], tempo: number): ScheduledEvent[];
export function scheduleScene(scene: Scene, bars: number, tempo: number): ScheduledEvent[];
```
  `bounce.ts` then just iterates `ScheduledEvent[]` and calls the matching node-builder at each `atSeconds`. This keeps all the "what plays when" logic pure and testable without a context at all, and is the one piece offline needs that live playback doesn't (live uses the running transport instead).

- **Progress and cancel (11.8)**: render in 1-second chunks using `OfflineAudioContext.suspend(t)` / `.resume()` in a loop (`for (let t = 1; t < totalSeconds; t++) { await ctx.suspend(t); progress(t/totalSeconds); if (cancelled) { ctx.resume(); return null; } ctx.resume(); }` then a final `startRendering()`), reporting whole percent at least once per second and honoring Cancel within ~1 s by resolving before the final render.
- **10-minute cap and memory (11.9)**: `totalSeconds > 600` is refused before any context is built. Memory estimate: 1 channel × 48000 Hz × 4 bytes (`Float32Array` internal to `OfflineAudioContext`) × 600 s ≈ **115 MB** peak for the render buffer, plus the 24-bit WAV output (3 bytes × 48000 × 600 ≈ 86 MB) held briefly before `save()` — both comfortably within a modern browser tab's budget; this bound is documented here rather than enforced by a second limit.
- **WAV writer** `audio/wav.ts` (pure): `writeWav(samples: Float32Array, sampleRate: 48000, info: { INAM, IART, ICRD, ICMT }): Uint8Array`. 24-bit PCM data chunk, `LIST`/`INFO` sub-chunks for title/artist/date/comment. Players (11.11) go in **`ICMT`** (owner decision), appended after the DAHR credit line: `"Transfer: UCSB DAHR, https://adp.library.ucsb.edu/. Players: <names>."`
- **Peak guard**: `audio/level.ts` gains a pure `peakGuard(samples: Float32Array, ceilingDb = -1): { samples: Float32Array; gainDb: number }` that only ever multiplies by `≤1` (never boosts) — this is the "final attenuation" the requirement calls for, applied once to the full offline render before `writeWav`.
- **Delivery (11.13)**: `bounce.ts` does not reimplement export delivery. It builds a `Blob` from `writeWav(...)` and calls the **same** `fetchProvenance` → `save` sequence `runExport.ts` already encodes, via a tiny adapter `screens/SeanceTable/bounceDeliver.ts` that constructs an `ExportDeps`-shaped call using `deliverProvenance`-equivalent logic already exported from `runExport.ts` (`runExport`, not duplicated — see Decisions for why a one-line wrapper is acceptable without touching `runExport.ts`, P21 or P22).
- **File naming (11.12)**: `screens/SeanceTable/bounceFileName.ts`:
  ```ts
  export function bounceFileName(record: {artist,title,year}, target: "song" | {scene: string}): string {
    const kind = target === "song" ? "song" : `scene-${target.scene}`;
    return exportFileName({ artist: record.artist, title: record.title, year: String(record.year), kind }, ".wav");
  }
  ```
  — `exportFileName` itself is untouched, confirming assumption 17's "no change needed" resolution from Research findings.

### 10. Save and load (Requirement 12)

```ts
// src/app/lib/store.ts — impure (localStorage), but tiny and isolated; NOT in the purity scan
export interface Store {
  loadProject(recordId: string): ProjectFile | null; // null on missing/corrupt; corrupt is also set aside
  saveProject(recordId: string, file: ProjectFile): "ok" | "failed";
  setAside(recordId: string, raw: string): void; // gramophantom.setaside.<id>
  loadPatchLibrary(): Patch[];
  savePatchLibrary(patches: Patch[]): "ok" | "failed";
}
export function createLocalStore(storage: Storage = window.localStorage): Store;
```

```ts
// audio/projectSchema.ts (pure)
export interface ProjectFile {
  format: "gramophantom-project"; schemaVersion: 1; recordId: string; tempo: number;
  scenes: (Scene | null)[]; song: Song; patches: Patch[]; // embedded copies, Requirement 12.6
}
export type ProjectRefusal =
  | "not-json" | "not-object" | "bad-format" | "bad-schema-version"
  | "record-id-mismatch" | "too-large" | "field-out-of-range";
export function validateProject(value: unknown, expectedRecordId?: string): { ok: true; project: ProjectFile } | { ok: false; reason: ProjectRefusal; message: string };
export function serializeProject(project: ProjectFile): string;
```

Autosave: a `useEffect`-driven debounce (500 ms, `setTimeout` in the **screen**, not in `store.ts`, keeping `store.ts` a dumb read/write and the pure debounce timing out of the purity-scanned files entirely since `setTimeout` is forbidden there) calls `store.saveProject`; also fires on unmount (leaving the table).

**Largest valid Project size** (Requirement 12, assumption 8), computed from the real caps in the requirements:

| Field | Cap | Count |
|---|---|---|
| Scenes | 8 slots | 8 |
| Synth_Parts per Scene | 4 | 32 total |
| Bars per part | 4 | — |
| Steps per bar | 16 | 64 steps per part |
| Notes per part | one per step, worst case | 64 `RollNote`s per part → 2048 `RollNote`s total |
| Bytes per `RollNote` JSON | `{"pitch":108,"step":63,"length":4,"velocity":127}` ≈ 48 bytes | 2048 × 48 ≈ **98 KB** |
| Pad_Step_Row | 16 entries × 8 scenes | negligible (<1 KB) |
| Drum pattern | 5×16 booleans × 8 scenes | negligible |
| Song | 64 Sections × `{sceneIndex, bars}` ≈ 40 bytes | ≈ 2.6 KB |
| Patches embedded | up to 32 parts × 1 patch each, dedup by id, worst case ~32 unique patches × ~400 bytes (9 drawbars + metadata, the largest param set) | ≈ 13 KB |

**Total ≈ 115 KB**, even before accounting for JSON key repetition overhead (roughly doubling to ~230 KB is still generous). This sits well under the 1 MB cap with more than 4× headroom, confirming assumption 8 — no requirements change needed.

Import conflict handling (12.7, 12.12): embedded Patches not already in the library are added (clash renamed with ` 2`, ` 3`...); replacing an open Project with any non-empty Scene requires confirmation first.

### 11. Live play and MIDI (Requirement 8)

`src/app/lib/keyboardNotes.ts` (pure): maps `"z x c v b n m , . /"` (lower row) and `"q w e r t y u i o p"` (upper row, one octave above) to scale-degree or chromatic offsets from the Synth_Part's current octave window, per 8.3. Pad_Keys (`A S D F J K L ;`) are excluded by construction — they are not in either row's key set.

`src/app/screens/SeanceTable/KeyboardPlay.tsx` attaches `keydown`/`keyup` listeners only while the toggle is on, ignores `repeat`, ignores events when `document.activeElement` is an `<input>`/`<textarea>`/`<select>`, and ignores Ctrl/Alt/Meta — all DOM-level checks living in the component, not in `keyboardNotes.ts` (which stays a pure key→note mapper).

`src/app/engine/midi.ts` (impure): wraps `navigator.requestMIDIAccess({ sysex: false })`, only called from the "Connect MIDI" handler (never on mount), surfaces `onNoteOn`/`onNoteOff`/`onDisconnect` to `MidiConnect.tsx`. Scale-mode snapping for MIDI notes reuses `snapToScale` (8.9).

## Data models

| Type | Module | Notes |
|---|---|---|
| `RecordKey` | `audio/recordKey.ts` | tonic 0–11, mode, cents -50..50 |
| `Scene`, `SceneSlot` | `audio/sceneModel.ts` | 8 slots A–H |
| `PadStepRow` | `audio/padStepRow.ts` | `(number\|null)[16]` |
| `SynthPart`, `RollNote` | `audio/rollNotes.ts` | up to 4 parts/scene, up to 4 bars |
| `Patch`, `EngineKind`, `VoiceParams` | `audio/patchSchema.ts`, `audio/synthParams/*.ts` | per-engine `RANGES` |
| `Song`, `Section`, `Timeline` | `audio/songTimeline.ts` | ≤64 sections, ≤256 bars |
| `ProjectFile` | `audio/projectSchema.ts` | embeds `Patch[]` |
| `PatchFile` | `audio/patchSchema.ts` | `{format:"gramophantom-patches", schemaVersion:1, patches}` |
| Store keys | `lib/store.ts` | `gramophantom.project.<recordId>`, `gramophantom.setaside.<recordId>`, `gramophantom.patches` |

Refusal reason codes are plain string unions (shown above per schema) rather than exceptions, each paired with a plain-language message built in the owning screen component (e.g. `"That project was saved for a different record (abc ≠ xyz)."`), keeping the pure validators free of user-facing copy.

## Correctness properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do.*

Existing highest property number in `tests/app/` is **P34**; this spec's properties are numbered from **P35**.

| # | Title | Statement | Validates |
|---|---|---|---|
| P35 | Record key round-trip | For any valid `RecordKey`, `parseRecordKey(formatRecordKey(k))` equals `k`. | 1.9 |
| P36 | Quantise is total and idempotent | For any finite position from 0 up to 16, `quantiseToStep` returns a whole step 0–15; a position within a quarter-step of a whole step returns it; quantising an already-quantised value is unchanged. | 3.12 |
| P37 | Scene duplicate-then-clear preserves the original | For any Scene and any set of 8 slots with one empty, duplicating into the empty slot and then clearing the copy leaves the original Scene deep-equal to its value before duplication. | 2.14 |
| P38 | Scale snap stays on-scale, closest, idempotent, tie-down, total | For any MIDI note 0–127, any tonic and mode, `snapToScale` returns a note on that scale, no farther from the input than any other scale note, unchanged if already on-scale, rounding a tie downward, and always within 0–127. | 6.9 |
| P39 | Roll-note edits keep every note in range | For any sequence of place/remove/resize/cut edits, every surviving `RollNote` starts at step ≥0, ends at or before the roll's last step, has length ≥1 step and velocity 1–127. | 6.14 |
| P40 | Patch validator never throws and patches round-trip | For any JSON value, `validatePatch` returns either a valid `Patch` or a refusal, never throwing; for any valid `Patch`, exporting then importing returns an equivalent `Patch`. | 7.7, 7.10 |
| P41 | Song timeline stays ordered and within limits | For any sequence of add/remove/move/resize operations, Sections keep the given order, each Section's start equals the previous one's end, the total equals the sum of lengths, and the 64-section/256-bar limits always hold. | 10.8 |
| P42 | Every song position maps to exactly one section | For any position in bars from 0 up to the Song's total (excluded), `positionToSection` returns exactly one Section index and offset; moving a Section changes no Section's length. | 10.9 |
| P43 | Project round-trips and the validator never throws | For any valid `ProjectFile`, `validateProject(JSON.parse(serializeProject(p)))` is deep-equal to `p`; for any JSON value (valid or not), `validateProject` returns a valid Project or a refusal and never throws. | 12.13 |
| P44 | WAV writer round-trips and reports its true format | For any mono `Float32Array` of samples, the written WAV's header sizes match the actual byte lengths, the data length is 3 bytes per sample, the header reports 48000 Hz and 24-bit, and reading each sample back is within 1/2²³ of the input. | 11.14 |

### Property reflection

- A separate "pad slices within selection" property is not added: Requirement 4's Sampler slicing reuses `audio/chop.ts`'s existing `sliceSelection`, already covered by P20/P29.
- `snapToScale`'s "on-scale", "closest", "idempotent", "tie-down" and "total" clauses are combined into one property (P38) rather than five, since they are jointly exercised by one generator over `(note, tonic, mode)` — splitting them would re-run the same generator for no extra coverage (mirrors the "mute prevents/rejects" consolidation pattern from the workflow guidance).
- Scene-apply-to-existing-lanes-only (2.6) and phrase-validity-on-apply (2.7) are not modeled as standalone properties: they are UI/engine-level behaviours gated on live `Track` state from `tableCore.ts`, not pure-function invariants, and are instead covered by unit/integration tests against `sceneApplier.ts` with fake tracks.
- Synth parameter functions (`paramsFor`) are checked by unit tests per engine (one example test per engine's finite-output guarantee across notes 24–108, per Requirement 5.10) rather than a single cross-engine property, because each engine's `extra` params have a different shape and a shared generator would need per-engine branches anyway — the unit-test-per-engine approach is simpler and just as thorough for a bounded, enumerable `EngineKind` set.

Non-PBT areas (UI rendering, a11y markup, accessibility names, look-v2 token checks, worker route wiring, browser checks) use unit/component/integration tests and the existing scanners instead, per Testing Strategy below.

## Error handling

| Situation | Behaviour |
|---|---|
| Invalid/missing `musicalKey` from the API | Client refuses only if the field is *present but malformed*; absent is fine. Table falls back to chromatic/C4/0 cents, shows "No key known for this record" (1.10). |
| Scene's stored phrase out of range on apply | Keep current phrase, `say(...)` announcement (2.7). |
| Record button pressed while stopped | No-op, shown + announced message (3.8). |
| Sampler with no phrase selected | No audio, Synth_Part shows "Pick a phrase first" (4.2). |
| Patch value out of range on load | Refused via `validatePatch`, never silently clamped (4.10, 7.7). |
| 4 Synth_Parts already present | "Add part" no-ops, shows "A scene holds 4 parts" (6.2). |
| Melodic_Roll length reduced | Notes past the new end dropped/cut via `resizeRoll`/`cutAtEnd` (6.13). |
| Patch name clash on save | Confirm-to-replace dialog; nothing changes until confirmed (7.3). |
| Patch deleted while in use | Warn which Scenes use it; deleting still leaves each `SynthPart.patchId` resolvable because the Project keeps an **embedded copy** of the Patch's settings at the time of use (Requirement 12.6) — so deletion from the shared library never orphans a part; confirmed by a unit test. |
| Patch import fails validation | Whole file refused, message in plain words, nothing changes (7.9). |
| Web MIDI unavailable/refused | "MIDI isn't available in this browser", control disabled (8.8). |
| MIDI device disconnects | Release its held notes, announce "MIDI device disconnected" (8.10). |
| Audio context suspended/fails | "...audio could not start...", Project unchanged (9.10). |
| Song/Dance_Card limits hit (64 sections / 256 bars / bad length) | No-op, reason shown (10.3, 10.4). |
| Deleted Scene still referenced by a Section | Section marked "empty scene", kept in the Song (2.15). |
| Bounce: provenance 404 | Ship nothing, same refusal message as Export_Sheet (11.3). |
| Bounce: audio >10 min | Refused before starting, states length and limit (11.9). |
| Bounce: empty Song/Scene | Refused, nothing rendered (11.10). |
| Bounce: render failure | "...bounce failed...", nothing shipped, Project unchanged (11.16). |
| Save fails / storage full | "...could not be saved... Export project still works", table keeps working in memory (12.3). |
| Saved Project unreadable/invalid | Set aside under `gramophantom.setaside.<id>`, table starts fresh, notice shown (12.5). |
| Project import: wrong record id, bad schema, oversized, bad field | Refused, named reason, nothing changes, table not left half-loaded (12.10, 12.11). |

## Testing strategy

**Dual approach.** Unit tests cover examples/edge cases/error paths per module (table above); property tests (P35–P44) cover the universal invariants, each ≥100 iterations via `fast-check`, in `tests/app/P<N>-<slug>.property.test.ts`, with new shared generators (`scene()`, `rollNote()`, `patch()`, `song()`, `projectFile()`, `recordKey()`) added to `tests/app/generators.ts`.

| Area | Test type | Location |
|---|---|---|
| `recordKey`, `quantise`, `scale`, `rollNotes`, `sceneModel`, `songTimeline`, `patchSchema`, `projectSchema`, per-engine `synthParams`, `level.peakGuard`, `wav` | Unit (Vitest) | `tests/app/audio/*.test.ts` |
| P35–P44 | Property (fast-check) | `tests/app/P35-...` .. `P44-...` |
| `musicalKey` worker route | Unit, valid/missing/invalid/not-cleared | `tests/worker/marks.test.ts` (extended) |
| Offline vs live parity (9.8) | Node test with a fake `OfflineAudioContext`, same technique as `tests/app/engine/pad-render.test.ts` (a `StandInOfflineContext` + stand-in stretch node); render a fixed Scene through `bounce.ts`'s event-scheduling path and through a fake live `tick()` loop, compare sample-by-sample after aligning master gain | `tests/app/engine/bounce-parity.test.ts` |
| Offline peak + click guard (9.3, 17.3) | Node test asserting post-bounce peak > 0.001 and ≤ -1 dBFS, and no inter-sample jump > 0.5 at any Generated_Engine note edge | `tests/app/engine/bounce-parity.test.ts` |
| Store with full `localStorage` | Unit, a `Storage` fake whose `setItem` throws | `tests/app/lib/store.test.ts` |
| Scene_Strip, Pad_Step_Row, SynthPanel, MelodicRoll, DanceCard, BounceDialog | Component tests + `tests/app/a11y/scan.ts` (rules only ever added, no axe) | `tests/app/components/*.test.tsx` |
| `scripts/check-browser.ts` | Extended: Scene_Strip 8 tabs; Scene B + Factory_Preset part; keyboard note placement on the roll; Pad 1 recorded onto a step; 3-Section Song plays with Section highlight; Bounce of Scene A reaches 100%, WAV header 48000 Hz/24-bit, peak ≤ -1 dBFS, `ICMT` present; scroll-width-equals-client-width | `.kiro/specs/song-builder/checks/` |
| `scripts/look-v2-shots.ts` | Extended: Scene_Strip+Synths, Melodic_Roll, Dance_Card, Bounce dialog at each Viewport_Size | `.kiro/specs/song-builder/checks/` |

**Parity threshold (owner's call, tuned here).** Starting value: **-50 dBFS RMS difference** after aligning master gain (tighter than the requirement's -60 dBFS placeholder would be ideal, but the drum-engine split between Tone synths live and plain-Web-Audio drums offline — see Risks — makes -60 dBFS unrealistic for the drum component specifically). The test therefore measures **synth and pad channels separately from the drum channel**: synths/pads must clear -60 dBFS RMS difference (same code path exactly, so this should be nearly exact — floating-point-level difference only), while the combined full mix (including drums) is checked against the looser -50 dBFS RMS bound. Both numbers are measured in the same Node-with-fake-`OfflineAudioContext` harness as `pad-render.test.ts`, feeding identical input (a fixed Scene: one Sampler note, one Theremin note, one pad hit, one drum pattern bar) through both the live `tick()`-driven path and `bounce.ts`'s scheduled-event path, then computing RMS of the sample-wise difference after matching the two paths' master gain by a one-shot linear fit.

**Bundle/licence checks.** No new runtime dependency is added (every new module is first-party TypeScript or reuses `tone`/`signalsmith-stretch` already present). `npm run check:licenses` and `npm run check:bundle` continue to pass unmodified; `check:bundle`'s `FORBIDDEN_MARKERS` list (including `__GRAMOPHANTOM_DEV_ONLY__`) is not touched, and no new dev-only probe reuses that marker string outside the existing dev-only blocks (`table.ts`, `clickToSound.ts`, `DevReadout.tsx`).

## Build order

Per owner instruction, delivered in this sequence (each step shippable and tested on its own):

1. **Core**: Scenes (Requirement 2) + autosave (Requirement 12's autosave half) + Pad_Step_Row with record/undo (Requirement 3).
2. **Sampler + Theremin** (Requirement 4 + one Generated_Engine from Requirement 5) — proves the `BaseAudioContext`-shared voice path end to end before building the rest.
3. **Melodic_Roll** (Requirement 6).
4. **Patches** (Requirement 7, against the Sampler/Theremin engines already built).
5. **Dance_Card** (Requirement 10).
6. **Song Bounce** (Requirement 11) — the core deliverable; single-Scene bounce ships as part of this step, not deferred.
7. **Remaining four engines**: Music box, Parlour organ, Ether pad, Upright bass (rest of Requirement 5), each a straightforward repeat of step 2's pattern.
8. **MIDI** (Requirement 8's MIDI half; keyboard play ships with step 2/3 since it's needed to audition patches early).
9. **Project/patch file import** (Requirement 12's import half, Requirement 7's export/import half) — last, since it's additive to an already-working Store.

**Scope-cut order if the schedule slips** (owner-specified, most expendable first): Sampler glide + loop start/end points → Parlour organ + Ether pad engines → Project file import → single-Scene bounce (never cut the whole-Song bounce or Scenes themselves).

## Look v2, tokens and accessibility

| New component | Motif / tokens | A11y |
|---|---|---|
| `SceneStrip.tsx` | tablist, brass tab underline, `--amber`/`--amber-hi` | `role="tablist"`, arrow-key nav, `aria-selected` |
| `PadStepRow.tsx` | continues the roll-paper style of `StepGrid.tsx`, `--roll-*` tokens | roving tabindex, cell name "Pad 3, step 5, on" / "step 5, off" |
| `SynthPanel.tsx` | bakelite knobs/sliders, per-engine `--glow-instrument-*` or fallback | every control labelled, 44×44 px targets |
| `MelodicRoll.tsx` | `--roll-paper`, `--roll-ink`, `--roll-hole`, `--roll-playhead`, `--roll-rule*` | grid, roving tabindex, name "C4, step 3, on, velocity 96" |
| `DanceCard.tsx` | brass-plate row list, `--surface-2` cards | Move up/down/Remove buttons named with position+scene, `aria-current` on playing Section |
| `BounceDialog.tsx` | wax-seal-style modal header | labelled dialog, progress `role="status"`, Cancel reachable |
| `KeyboardPlay.tsx` / `MidiConnect.tsx` | brass toggle switches | pressed-state reported, no visible "keyboard" graphic required beyond the existing Pad key labels |

Any new colour/texture need is added to `src/app/styles/tokens.css` first (Requirement 15.2); this design introduces no new named token beyond what's already defined (Sampler/engine accents reuse existing `--glow-instrument-*` and the `--glow-fallback-*` set via `glowToken`). `deskTab` extends from `"pads" | "roll"` to `"pads" | "roll" | "synths" | "dance"`, four tabs below 768 px (Requirement 13.3), with Synths and Dance_Card shown as side-by-side panels at ≥768 px (Requirement 13.2). The Melodic_Roll scrolls inside its own container at 360 px with ≥44×44 px cells (13.4); reduced motion replaces the pending-Scene pulse, Section-highlight slide, record light pulse and roll-playhead glow with a ≤300 ms fade or no movement (14.7).

## Song builder additions (Requirements 18–22)

All additions follow the existing split: pure logic in `src/app/audio/`, Web Audio only in `src/app/engine/`, UI in `src/app/screens/SeanceTable/`. No new runtime dependency, no rights code, no token outside `tokens.css` (a new token is added there first).

### Shared: seeded PRNG

`src/app/audio/prng.ts` (pure) exports `mulberry32(seed: number): () => number`, a copy of the generator in `synthVoices.ts` (which stays as it is, so no engine file changes). Every new pure function takes its Seed as an argument. None reads a clock or `Math.random`. The UI makes Seeds from counters or from hashes of the inputs (`hashSeed(...parts): number` in the same file, FNV-1a over a string).

### R18 Headings and empty states

- Touch points: `SeanceTable.tsx` (the two headings, in the same `h3` style class as "Pads" and "Drum roll"), `SynthPanel.tsx` (empty-state line), `DanceCard.tsx` (empty-state line, "Bounce song" disabled with `aria-describedby` pointing at a visible hint element), `SceneStrip.tsx`.
- `sceneLabel(scene, letter)` in `src/app/lib/sceneLabel.ts` (pure) returns `{ text, accessibleName }`: "Scene A" and "Scene A" for a default name, and `<name>` and "Scene B, <name>" for a renamed one. `SceneStrip` and `DanceCard` both use it, so the tab no longer prints "A / A". The stored name is unchanged.
- No engine change.

### R19 Starter arrangement

- Pure: `src/app/audio/starter.ts`.

```ts
export interface StarterInput {
  recordKey: RecordKey | null;
  tempo: number;                       // 60..180
  phrase: PhraseSelection | null;
  stems: readonly { kind: StemKind; greyed: boolean }[];
}
export interface Starter {
  scenes: readonly Scene[];            // 4: Intro, Verse, Chorus, Break (slots A to D)
  song: Song;                          // 6 Sections, 20 Bars
  patches: readonly Patch[];           // the Factory_Presets the parts use
  noKey: boolean;
}
export function buildStarter(input: StarterInput): Starter;
```

`buildStarter` computes `seed = hashSeed(key text, tempo, phrase start and end, stem kinds and greyed flags)`, then uses `mulberry32(seed)` for every choice (bass engine by seed parity, melody engine, which scale degrees). Drum patterns are fixed tables by Scene (Intro is a subset of Verse, Chorus a superset). Bass notes come from the Record_Key scale in MIDI 28 to 55 through `scaleRows`/`snapToScale`, the melody in 60 to 84. With no key, notes come from a fixed C major pitch set and Snap_Mode is chromatic. The lead Lane is the first of voice, band, reference that exists and is not greyed. No phrase means no Pad_Step_Row content and no Sampler.
- UI: `DanceCard.tsx` shows "Summon a starter" in the empty state and in a new "More" menu (`DanceCardMenu` inside the same file). `SeanceTable.tsx` owns the handler.
- Undo: today the single Undo slot holds `{ sceneIndex, before }`. It becomes a tagged union `{ kind: "scene", sceneIndex, before } | { kind: "project", scenes, song }` in the same React state. Building a starter first writes `{ kind: "project", scenes, song }` of the current state, then applies the starter. A confirm dialog is shown first when any Scene or Section has content, and nothing changes until "Replace". A newer destructive action overwrites the slot, as before. Undo of the `project` kind restores all Scenes and the Song in one state update.
- Announce: the Live_Region line is "Starter summoned: <scenes> scenes, <bars> bars", with ", no key known, chromatic notes" appended for `noKey`. Both numbers are computed from the result. Focus moves to "Play song". No audio context is created.

### R20 Many synth versions

- Pure: `src/app/audio/mutatePatch.ts`.

```ts
export type MutationAmount = "small" | "medium" | "wild";
export function mutatePatch(patch: Patch, seed: number, amount: MutationAmount): Patch;
export function versionName(engine: EngineKind, baseName: string, existing: readonly string[]): string;
```

`mutatePatch` walks `RANGES[patch.engine]` in key order, draws one `mulberry32` value per setting (so adding no setting shifts others), and moves each by `(r * 2 - 1) * fraction * (max - min)` with `fraction` 0.10 (small) or 0.30 (medium), or draws uniformly in `[min, max]` (wild). It rounds integer settings, clamps to the range, never touches `tuneToRecord`, and handles `startSec`/`endSec` as a pair: the fraction applies to the current span, and the pair is repaired to a gap of at least 0.010 (or left alone when the base gap is under 0.010). Because it clamps and rounds from valid inputs, the result passes `validatePatch`.
- `versionName` strips a leading `<Engine name> – ` and a trailing ` <n>` from the base, finds the smallest unused `n`, and cuts the base (not the suffix) to fit 32 characters.
- `src/app/audio/auditionPhrase.ts` (pure): `auditionPhrase(key: RecordKey | null): { note: number; startStep: number; steps: number; velocity: number }[]`, 8 notes from the scale at octave 4 (C major with no key).
- `patchLibrary.ts` gains `renamePatch(library, id, name)` (refuses a clash within the Engine_Kind) beside the existing save, duplicate and delete.
- UI: `PatchBar.tsx` gets "Mutate", the Mutation_Amount radio group, "Save as new version" and "Patch browser". New `PatchBrowser.tsx` (a labelled dialog) lists the library grouped by Engine_Kind. "Audition" calls a new `engine/audition.ts` function, `playAudition(table, patch, notes, keyCents)`, that schedules the phrase on the existing voices through the Table_API (`playSynthNote`/`releaseSynthNote`) and stops the previous audition first. The mutation Seed is a counter in `PatchBar` state started from `hashSeed(patch.name, patch.engine)`.

### R21 Section variety

- `songTimeline.ts` gains the override type and per-Bar plan:

```ts
export interface SectionOverrides {
  drumsOff?: true;
  mutedParts?: readonly number[];   // 0..3, unique, sorted
  fill?: number;                    // Seed 0..4294967295; present means "fill on last bar"
}
export interface Section { sceneIndex: number; bars: number; overrides?: SectionOverrides }
export function setSectionOverrides(song: Song, index: number, o: SectionOverrides): Song; // drops an all-default object
export function sectionBarPlan(section: Section, scene: Scene, bar: number): { drums: DrumPattern | null; mutedParts: ReadonlySet<number> };
```

`sectionBarPlan` returns `null` drums when `drumsOff`, `makeFill(scene.drums, fill)` on the last Bar when `fill` is set, and the Scene's Drum_Roll otherwise. `addSection`, `moveSection`, `resizeSection` and `removeSection` keep a Section's `overrides` by spreading the Section.
- Pure: `src/app/audio/drumFill.ts` exports `makeFill(pattern: DrumPattern, seed: number): DrumPattern`. It keeps the kick on Step 0 of the pattern if present, draws snare and tom-like hits from `mulberry32(seed)` in Steps 8 to 15, and always sets one hit in Steps 12 to 15. It uses only the voices of `grid.ts`.
- Engine: `songPlayer.ts` reads `sectionBarPlan` at the Section's first Bar (through `onNextBoundary`, where it applies the Scene) and again at the last Bar's boundary for the fill. It sends the result through new Table_API calls `setDrumsOverride(pattern | null)` and `setPartMutes(set)` in `tableCore.ts`, and clears them at the next Section. A live Scene override skips the overrides for that Section.
- `bounceSchedule.ts`: `scheduleSong` calls `sectionBarPlan` for each Bar to choose drum Steps and which Synth_Parts to schedule. A Section without `overrides` takes the old path, so its events are identical.
- `projectSchema.ts`: `validateSection` accepts an optional `overrides` (`drumsOff` literal `true`, `mutedParts` unique integers 0 to 3, `fill` an integer 0 to 4294967295) and refuses any wrong type or range. `schemaVersion` stays 1, and old files pass because the field is optional. `serializeProject` writes `overrides` only when present.
- UI: `DanceCard.tsx` gets a per-Section "Options for section n, X" disclosure with the three controls. Edits are plain state edits and are not in the Scene Undo.

### R22 Browser checks with a starter

- `scripts/check-browser.ts` gets a `starter` block: a fresh browser context (empty storage), pre-starter checks, press "Summon a starter", then the Section, Mutate and Patch_Browser checks, at each Viewport_Size, into `.kiro/specs/song-builder/checks/`. `scripts/look-v2-shots.ts` loads the same starter and saves the four shots per size.
- Phone fix: in `SeanceTable.css` (and the roll's stylesheet) the Melodic_Roll gets a scroll box (`overflow-x: auto; max-width: 100%`, row labels outside the scrolling part) and the Patch select gets `max-width: 100%; min-width: 0` inside a flex or grid cell that can shrink. A stylesheet test reads these rules.
- The shop-redesign checks and their output are not edited. The scripts restore any file they overwrite, as in the earlier runs.

### Correctness properties for Requirements 18–22

| # | Title | Statement | Validates |
|---|---|---|---|
| P45 | Starter arrangement is deterministic, in key, within limits | For any record input (key or none, tempo 60–180, phrase or none, any stem subset with some greyed), `buildStarter` returns the same result on a second call; its Song is 6 Sections and 20 Bars with every Section's Scene present and non-empty; every Roll_Note lies on the Record_Key's scale (or the part is chromatic with the fixed C major set when there is no key); no Lane appears that the record lacks and no greyed Lane is unmuted or used as a source; the Pad_Step_Row is empty and no Sampler part exists without a phrase; the audio length is under 600 s; and every part, note and Patch passes its validator. | 19.4, 19.7, 19.8, 19.9, 19.10, 19.11 |
| P46 | Patch mutation is valid, deterministic and bounded | For any valid Patch, Seed and Mutation_Amount, `mutatePatch` passes `validatePatch`; returns the same result on a second call; keeps integer settings whole; leaves `tuneToRecord`, `name`, `engine` and `schemaVersion` unchanged; keeps `endSec - startSec` at least 0.010 when the base had it; changes each setting (other than `startSec`/`endSec`) by at most 10 percent (small) or 30 percent (medium) of its range; and stays inside the range for wild. `versionName` always returns at most 32 characters, ends in ` <n>`, and is not in `existing`. | 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.18 |
| P47 | Drum fill is 16 known steps and leaves earlier bars alone | For any Drum_Roll and Seed, `makeFill` returns exactly 16 Steps with only known voices, at least one hit in Steps 12–15, and the same result on a second call; and for any Scene, Section length and fill Seed, `sectionBarPlan` gives the Scene's Drum_Roll unchanged for every Bar before the last and `makeFill`'s result for the last. | 21.5, 21.6, 21.8, 21.16 |
| P48 | Section overrides round-trip and old files still load | For any valid Project whose Sections hold any valid `overrides`, `validateProject(JSON.parse(serializeProject(p)))` is deep-equal to `p`; the same Project with every `overrides` field removed is valid; and the validator never throws for any JSON value. | 21.11, 21.12, 21.16 |
| P49 | Bounce schedule honours Section overrides | For any Song with overrides, the drum events of each Bar in `scheduleSong` equal those of `sectionBarPlan`, no event comes from a part that the Section mutes, no drum event appears in a drums-off Section, and a Song with its `overrides` fields removed gives the same events as the same Song scheduled by the pre-override rules. | 21.10, 21.14, 21.16 |

Property reflection: the audition phrase and `sceneLabel` are small total functions covered by unit tests. The override toggles, the Undo of a starter, the menu and the Patch_Browser are UI behaviour and use component tests.

## Guard rails

| Rule | How this design respects it |
|---|---|
| `src/rights/`, `tests/rights/` untouched | No file under either path is read or written by any module above. |
| No `cf deploy`, no `--remote`, no other-origin network | All new fetches (`fetchProvenance`, stem URLs, MIDI) are same-origin or browser APIs (`navigator.requestMIDIAccess`); `scripts/check-browser.ts`/`look-v2-shots.ts` extensions only hit `localhost:5173`. |
| No git commit from this work | Task execution leaves commits to the user. |
| P10, P12, P13, P20, P21, P22 unchanged and passing | None of their files (`audio/tempo.ts`, `audio/chop.ts`, `lib/exportSheet.ts`, `lib/fileName.ts`) is edited; `bounce.ts` only *calls* `exportFileName`/`runExport`'s exported functions. |
| What's cleared/refused/exported unchanged | Bounce reuses `exportOffer`/`runExport`/`fetchProvenance` as-is; no new rights decision is made anywhere in this spec. |
| PowerShell 7 only | No new npm script uses bash-only syntax; `check-browser.ts`/`look-v2-shots.ts` extensions are plain Node/Playwright code, OS-agnostic. |
| Strict TypeScript, no `any` | Every new interface above is fully typed; refusal unions replace `any`/`unknown` leakage at module boundaries. |

## Decisions and risks

### Decisions

1. **Scene pad pre-render**: no new caching layer is added beyond the existing `tableCore.ts` debounce — a Scene switch simply calls `setPhrase`, accepting the existing 250 ms re-render debounce window. Building a true pre-render-ahead cache (rendering all 8 Scenes' pads speculatively) was rejected as disproportionate: it would need to track which Scenes are "likely next" and multiply memory by up to 8×, for a UX gap that's at most a quarter-second of stale pads right after a Scene switch.
2. **Drum engine split (live = Tone synths, offline = plain Web Audio)**: accepted rather than rebinding Tone's global context inside an offline render, because `Tone.setContext` is explicitly a single global rebind (per `tableCore.ts`'s own `boundContexts` WeakMap comment) and doing it twice (once for live, again for bounce) risks silently breaking the live table's Tone binding if a bounce runs while the table is mounted. The cost is a parity test with a loosened threshold for the drum channel (see Testing Strategy).
3. **Chromatic-off re-snap simplified** (Requirement 6.11): dropped the "only if no edit happened in between" undo nuance. Turning Chromatic off snaps and announces; there's no reversal path back to pre-snap pitches via the single Scene Undo. This is simpler to build and explain, and matches the single-level-undo spirit set for the rest of the spec; the owner can request a dedicated roll-undo stack later if this proves surprising in use.
4. **`exportFileName` needs no wrapper for the `kind` field**: confirmed by reading its signature — `kind` is untyped free text, cleaned and capped like any other field, so `"song"` and `"scene-<letter>"` pass straight through. The "thin wrapper" (`bounceFileName.ts`) exists purely to assemble the `FileNameParts` from a record and a bounce target, not to patch around a limitation.
5. **One shared `Tone.Sequence` per Scene for Synth_Parts**, rather than one per part, to keep the number of concurrently running Sequences bounded at (drums + pad-step-row + 1) regardless of how many of the 4 parts are active, reducing scheduler overhead.
6. **`musicalKey` format is fixed as sharps-only, always-signed-cents**, resolving requirements.md's open assumption 2 without needing a requirements change — confirmed directly from `pipeline/tempo.py`'s `format_key`.

### Risks

| Risk | Mitigation |
|---|---|
| Drum parity (live Tone synths vs. offline plain Web Audio) falls outside even the loosened -50 dBFS bound | Parity test isolates the drum channel; if it fails, the fallback is to accept a documented, visible "drums sound slightly different in a bounce" note rather than blocking ship — never silently accepted without the test surfacing it. |
| Async pad re-render racing a Scene switch during playback (the ~250 ms debounce window) | `padsBusy` already disables pad hits during this window (existing `tableCore.ts` behaviour); Pad_Step_Row playback during that window plays the *previous* Scene's pads for up to 250 ms — flagged as a known, bounded (not unbounded) UX gap, not a correctness bug. |
| `localStorage` quota exceeded mid-session (large Project after many Scenes/parts) | Even the worst-case Project (~115 KB, see §12 sizing) is far under typical ~5–10 MB `localStorage` quotas; the real risk is a *shared-across-records* Patch_Library plus many per-record Projects filling the quota over long-term use — `store.ts`'s `saveProject`/`savePatchLibrary` both report `"failed"` on a thrown `setItem`, triggering the existing message path (12.3) rather than crashing. |
| WAV memory for a near-10-minute bounce (~115 MB render + ~86 MB WAV bytes transiently) | Documented in §9; acceptable for a desktop-class feature, no streaming writer is built since `runExport`'s delivery path expects a single `Blob`. |
| Tone's global-context binding (`bindTone`/`boundContexts`) interacting badly with a concurrent offline bounce | Addressed by Decision 2: offline drums never touch Tone at all, so a bounce never calls `Tone.setContext`. Synths and pads use `stretcher.ts`-style `BaseAudioContext`-generic code already proven not to touch Tone. |
| Offline stretch (`createStretchNode` on an `OfflineAudioContext`) behaving differently than live (different worklet lifecycle inside `startRendering()`) | Reuses the exact same `createStretchNode`/fallback code `stretcher.ts` already exercises for live playback; the shared `voiceFallback.ts` helper (Decision/Component §9) ensures the catch-and-fall-back-to-buffer logic is identical in both contexts, so any divergence is Web Audio's own offline-rendering behaviour, not a design gap. |

## Requirements not buildable as written

None found. Requirement 1's open question (key string format, assumption 2) is resolved by this design from the pipeline's actual output (sharps only, always-signed cents) without needing a requirements.md edit. Assumption 8 (largest Project size) is confirmed to fit comfortably under 1 MB, also without a requirements.md edit.
