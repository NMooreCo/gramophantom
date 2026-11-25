# Design Document: Mixing Desk

## Overview

The Mixing_Desk puts a level, a pan and a Room_Send on every Track of the Active_Song, plus Strip_Mute, Strip_Solo, one Room for the whole song and a Master_Level. The same stored Mix drives the live graph and every Bounce through two pure functions, `resolveMix` and `stripNodePlan`, so the WAV holds what the producer heard.

What the code looks like today, read before designing:

- `renderSamples` in `src/app/engine/bounce.ts` builds one mono `OfflineAudioContext(1, …)` (`realBounceDeps` in `bounceRun.ts`). Every source (lane gain, synth part, drum kit, pad voice, riser) connects to one node, `dest`: the tape stage input when the Song has tape stops, else the master chain input. `wavOf` then runs `peakGuard` over `getChannelData(0)` and `writeWav` writes a mono 24-bit file.
- `stemBounce` calls `renderTrack(…, { only, chain: false })` once per Bounce_Track. `RenderOptions.only` already limits which sources get built.
- The live graph in `tableCore.ts` `prime()` has one `master` GainNode. Lanes connect `r.gain → r.vol → master`. Pads connect through `soundPad` and `startPadVoice(c, master, …)`. Synth parts are built with `master` as destination. The drum kit is built with `tapeStage.input`, `chain.input` or `destination` and never touches `master`. `master` feeds the tape stage, then the master chain, then `out` (the Transport_Bar volume), then `destination`.
- Published stems are 48 kHz mono WAV (`pipeline/mixes.py` writes `channels=1`), so every source is mono.
- `Mix` already names the lane solo/mute type in `src/app/lib/seance.ts`, and `setMix` already names the lane setter on the table. This spec uses **`DeskMix`** and **`setDesk`** so nothing collides.

Design decisions, each with its reason:

| Decision | Reason |
|---|---|
| The Default_Mix takes the exact code path of today. `BounceInput.desk` is absent (or every sounding strip is neutral), and `renderBuffer` runs the same statements in the same order. | Byte-identical default output (R6) is only believable if the default path has no new node and no new branch that runs. |
| A strip builds a node only for what differs from neutral: a level gain only when gain is not 1, a pan pair only when Pan is not 0, a send gain only when the send is above 0. | A mix that changes one fader adds one node. The offline graph for a flat strip equals today's. |
| Silent_Strips build no source offline. Live they ramp their level gain to 0. | Exact zero in the Bounce, no click when solo is toggled live. |
| Stems are mixed by default, with a "Dry stems" option. | See "Stems choice" below. |
| Level is stored in dB with `"-inf"` for silence. | See "Stored Level form". |
| The pan is two gains and a channel merger, using our own law, never `StereoPannerNode`. | The built-in node gives 0.707 at the centre and would change today's centred sound (R5.2, R5.4). |
| Live strip heads (one unity `GainNode` per Mix_Track_Id) always exist. Tails (pan pair, send gain, analyser) and the Room are created lazily. | The kit and each synth part get their destination once at creation, so they need a stable node to connect to. A unity gain multiplies each sample by 1, exact in Float32, so no sample changes (R6.5). |

## Architecture

```mermaid
flowchart LR
  subgraph Stored["Project_File v4"]
    MIX["mix: strips, master, room"]
  end
  subgraph Pure["src/app/audio (pure)"]
    RM["resolveMix(mix, ids)"]
    NP["stripNodePlan(strip)"]
    PL["panGains(pan)"]
    LV["levelToGain / gainToLevel"]
    RI["roomImpulse(room, rate)"]
    OP["outputPlan(params, sounding)"]
    RM --> PL
    RM --> LV
    RM --> NP
    RM --> OP
  end
  MIX --> RM
  subgraph Live["src/app/engine (live)"]
    DG["deskGraph.ts: heads, tails, room, ramps"]
    MC["meterClock.ts: one frame loop"]
  end
  subgraph Off["src/app/engine (offline)"]
    DO["deskOffline.ts: nodes for non-neutral strips"]
    BN["bounce.ts renderBuffer / stemBounce.ts"]
  end
  NP --> DG
  NP --> DO
  RI --> DG
  RI --> DO
  OP --> BN
  DG --> MC
  DO --> BN
  UI["MixPanel.tsx + useDesk.ts"] --> RM
  UI --> DG
```

Layers follow the existing rule. `src/app/audio/` holds everything that is arithmetic or data (no `AudioContext`, no DOM, no I/O, no clock). `src/app/engine/` holds the only code that touches nodes. Screens call the engine and the pure modules. Nothing under `src/rights/` or `src/worker/` is imported or edited.

### Graph topology

Live (nodes added by this spec are marked +):

```mermaid
flowchart LR
  L["lane: r.gain → r.vol"] --> H1["+ head lane:voice (level gain)"]
  K["drum kit"] --> H2["+ head drums"]
  S["synth part"] --> H3["+ head part:0"]
  P["pad voice"] --> H4["+ head bank:b1 / guest:rec"]
  H1 --> T1["+ pan pair + merger (lazy)"]
  H1 -.-> SD["+ send gain (lazy)"]
  T1 --> OUT
  H2 --> OUT
  H3 --> OUT
  H4 --> OUT
  SD --> RB["+ room bus (lazy)"]
  RB --> CV["+ convolver per Room (lazy) → return gain"]
  CV --> OUT
  R["riser (transition)"] --> OUT
  OUT["+ deskOut: Master_Level gain (the sum)"] --> TS["tape stage / master chain"]
  TS --> V["out: Transport_Bar volume"] --> D["destination"]
  T1 -.-> AN["+ analyser tap (lazy)"]
  OUT -.-> AM["+ master analyser tap (lazy)"]
```

`deskOut` takes the place of `master` as the join in front of the tape stage. The kit is built with `deskOut` as its destination, so the kit joins the same sum as everything else, in the same place it joined the tape stage or chain before. The Transport_Bar volume `out` is untouched and independent of Master_Level (R3.6).

Offline, a source connects to `route(id)`, where `route` returns `dest` itself on the default path:

```
default path:  source ───────────────────────────────▶ dest
desk path:     source ▶ [level gain] ▶ [pan pair ▶ merger] ▶ sum ▶ dest
                              └▶ [send gain] ▶ convolver ▶ sum        (sum = [master gain] ▶ dest, else dest)
```

### Where the Mix panel sits

In `SeanceTable.tsx`, inside `<div className="st-arrange">`, as the child **right after the `SectionEditor` block** (`project.song.length > 0 ? <SectionEditor/> : null`) and before the `StarterConfirm` block. It is below the Song_Shelf (R1.1). The order in Arrange mode becomes: Song_Shelf, FormBar, notes, Program, SectionEditor, **Mix**.

Reason: the Program's own help text says "Pick a column to edit it below", so the Section editor must stay next to the Program grid. The Mix is song-wide, so it follows the two song-editing surfaces and comes before the instrument tabs (pads, drum roll, synths, dance card) that live outside `.st-arrange`. It renders only when `mode === "arrange"` (R1.2).

## Components and Interfaces

### Pure modules, all under `src/app/audio/`

| File | Contents |
|---|---|
| `deskModel.ts` | Types `MixTrackId`, `RoomChoice`, `DeskStrip`, `DeskStripEntry`, `DeskMix`. Constants and `DEFAULT_STRIP`, `DEFAULT_MIX`, `isDefaultStrip`, `isDefaultMix`, `stripOf(mix, id)`, `withStrip(mix, id, patch)`, `normalizeMix`, `snapLevel`, `snapWhole`, `parseLevelText`, `parseWholeText`. |
| `deskText.ts` | `formatLevel`, `formatPan`, `formatSend`, `levelWords`, `panWords`, `sendWords`, `announceText`, `skipReasonText`, `ROOM_LABELS`. |
| `deskKeys.ts` | `stepValue(control, value, key)`, the keyboard step function (R13, P110). |
| `panLaw.ts` | `panGains(pan)`. |
| `roomImpulse.ts` | `ROOM_SPECS`, `ROOM_SAMPLE_RATES`, `roomImpulse(room, sampleRate)`, `roomTailSeconds(room)`. |
| `mixParams.ts` | `resolveMix`, `stripNodePlan`, `outputPlan`, `needsDesk`, types `StripParams`, `MixParams`, `StripNodes`, `OutputPlan`. |
| `mixSchema.ts` | `validateMix(raw, known)`, `mixToStored(mix)`, `MAX_MIX_STRIPS`. |
| `mixTracks.ts` | `deskStripsOf(rows, guests)`, `stripOfEvent(event, banks)`, `soundingStrips(…)`, `stripNeverPlays(…)`. |
| `meterMath.ts` | `peakToDb`, `barFraction`, `meterStep` (over-mark hold). |

Edits to existing pure modules are append-only or add an optional trailing parameter, so the Frozen_Reference's imports keep their behaviour:

| File | Edit |
|---|---|
| `level.ts` | Add `levelToGain`, `gainToLevel`, `peakGuardCommon`. `peakOf`, `sliceLevels`, `spanPeak` and `peakGuard` are not edited. |
| `wav.ts` | Add `writeWavChannels(channels, sampleRate, info)`. `writeWav` is not edited. |
| `guestProvenance.ts` | `audibleGuests` gains an optional fifth parameter `silent?: ReadonlySet<string>` (guest record ids whose strip is a Silent_Strip). Absent: identical behaviour. |
| `projectSchema.ts`, `projectMigrate.ts` | Version 4 (see Data Models). |

### Stored Level form (R9.1)

A Level or Master_Level is `number | "-inf"` in the stored JSON: a finite dB from -60 to 6, or the string `"-inf"`. In memory it is a `number` where minus infinity is `Number.NEGATIVE_INFINITY`. `mixToStored` writes `-Infinity` as `"-inf"` and `validateMix` reads `"-inf"` back to `-Infinity`.

Reasons: `JSON.stringify` turns `-Infinity` into `null`, which reads as "missing". `"-inf"` is also what the user types and what the control shows, and it round-trips exactly. No other string is accepted.

### Level, pan and room functions

```ts
// level.ts
export const LEVEL_FLOOR_DB = -60;
export const LEVEL_MAX_DB = 6;
/** dB to linear. -Infinity gives 0. NaN gives 1 (0 dB). Finite values clamp to [-60, 6]; +Infinity clamps to 6. */
export function levelToGain(db: number): number;
/** Linear to dB for the fader. gain <= 0 gives -Infinity. NaN gives 0. Clamps to [-60, 6]. */
export function gainToLevel(gain: number): number;
/** Attenuate-only guard over several channels with ONE common gain (R7.3, R8.11, R10.9). */
export function peakGuardCommon(channels: readonly ArrayLike<number>[], ceilingDb?: number): { channels: Float32Array[]; gainDb: number };
```

`peakGuardCommon` uses the same formula as `peakGuard` (ceiling `10 ** (ceilingDb / 20)`, gain `min(1, ceiling / peak × (1 − 1e-7))`, non-finite samples become 0) with `peak` the largest peak over all channels. With one channel it returns the same samples and `gainDb` as `peakGuard`.

### Pan law (R5.2 to R5.5)

```ts
// panLaw.ts
/** Equal-power. pan is clamped to [-100, 100]; NaN is 0. */
export function panGains(pan: number): { left: number; right: number };
```

Formula, with `p` the clamped Pan and `θ = (p + 100) / 200 × π/2`:

```
left  = √2 · cos θ
right = √2 · sin θ
```

with three exact special cases so the endpoints are not off by rounding: `p = 0` gives `(1, 1)`, `p = -100` gives `(√2, 0)`, `p = 100` gives `(0, √2)`.

Properties: `left² + right² = 2` for every Pan, `left` never rises and `right` never falls as Pan rises, and `left(p) = right(-p)` (because `θ(-p) = π/2 − θ(p)`).

**Reason (R5.5).**
- *Equal power:* a Track swept from left to right keeps the same loudness. A linear law (`left = 1 − t`, `right = t`) dips by 3 dB at the centre.
- *Unity at the centre:* the gain at Pan 0 is exactly 1 on both sides, so a Track that is centred plays as it does today and the Default_Mix is unchanged. Web Audio's `StereoPannerNode` gives about 0.707 at the centre of a mono source, which would lower every centred Track by 3 dB.
- *Cost:* a hard-panned Track has gain √2 on its one side (+3 dB against the centre). Total power is the same as the centre. The peak guard catches any resulting overs. Normalising the law to 0.707 at the centre was rejected because it would change today's output.

### Rooms (R4)

```ts
// roomImpulse.ts
export type RoomName = "parlour" | "dance-hall" | "picture-palace";
export const ROOM_SAMPLE_RATES = [44100, 48000] as const;
export interface RoomSpec { lengthS: number; rt60S: number; preDelayMs: number; taps: number; tapWindowMs: number; seedLeft: number; seedRight: number }
export const ROOM_SPECS: Readonly<Record<RoomName, RoomSpec>>;
export const ROOM_TOTAL_ENERGY = 2;
export function roomImpulse(room: RoomName, sampleRate: number): { left: Float32Array; right: Float32Array };
export function roomTailSeconds(room: RoomName): number; // = ROOM_SPECS[room].lengthS
```

The numbers and the reason for each:

| | Parlour | Dance hall | Picture palace | Reason |
|---|---|---|---|---|
| Length (`lengthS`) | 0.9 s | 1.5 s | 3.6 s | Strictly increasing. Each is 1.5 times its RT60, so the tail has fallen far below the last 5 percent threshold (see below). Parlour is under 1 s, Picture palace over 2 s, all under the 6 s limit. 3.6 s keeps a 600 s song bounceable up to 596.4 s. |
| Decay time (`rt60S`, energy down 60 dB) | 0.6 s | 1.0 s | 2.4 s | A furnished front room sits near 0.5 s, a dance hall near 1 s, a 1920s cinema between 1.5 and 2.5 s. Parlour is set a little livelier than real so it is audible at low sends. |
| Pre-delay | 4 ms | 12 ms | 24 ms | Grows with the room: about 1 ms per 0.34 m of extra path to the first wall. |
| Early taps and window | 6 in 30 ms | 8 in 60 ms | 10 in 90 ms | Sparse early reflections give the sense of size before the tail blooms. Counts and windows scale with the room. |
| Seeds, left / right | `0x1a2b3c01` / `0x1a2b3c02` | `0x1a2b3c11` / `0x1a2b3c12` | `0x1a2b3c21` / `0x1a2b3c22` | Fixed constants, so every call returns the same samples (R4.2). Different per channel so the channels decorrelate (R4.4), different per Room so no two Rooms share a tail shape. |

Construction, per channel, with `mulberry32(seed)` from `prng.ts`, at `n = round(lengthS × sampleRate)` samples:

1. Late tail: `x[i] = (u1 + u2 − 1)` with `u1`, `u2` the next two PRNG draws (a triangular noise), multiplied by the envelope `exp(−6.907755 × t / rt60S)` where `t` is the time since the pre-delay (energy down 60 dB at `rt60S`) and a 10 ms linear ramp-in.
2. Damping: a one-pole low-pass over the tail whose cutoff glides exponentially from 6 kHz at `t = 0` to 1.5 kHz at `t = rt60S`, coefficient `exp(−2π·fc/sampleRate)`. Reason: air and soft furnishings take the highs first, and a bright tail would sound modern next to a 78. All three Rooms share this, so they differ in size and time, not tone.
3. Early taps: `taps` impulses at PRNG-chosen times in `[preDelay, preDelay + tapWindow]` with PRNG polarity and amplitude `0.7 × envelope(t)`.
4. A 10 ms linear fade-out over the last samples so the end is never a click.

Then both channels are scaled by one factor so `Σ(left²) + Σ(right²) = ROOM_TOTAL_ENERGY (2)`, and converted to Float32.

**Energy normalisation reason (R4.5, R4.6).** Total energy 2 means one unit of energy per channel. A noise-like signal at a 100 percent send returns wet power equal to its dry power in each channel. The same total for all three Rooms (within 1e-6 relative; the check allows for Float32 rounding of the final copy) means choosing a bigger Room changes the space and not the volume.

**Last 5 percent (R4.4).** Amplitude at `0.95 × 1.5 × rt60S = 1.425 × rt60S` is `10^(−3 × 1.425)`, about −85 dB in energy, so the last 5 percent holds far less than 60 dB below the total. The fade-out only removes the cut-off click.

**Cost (R4.8).** At 48 kHz the longest Room is 172,800 samples per channel, one PRNG pair, one `exp` and one filter step each. That is about 20 ms. The Check_Record names the measured figure on the reference machine.

`roomImpulse` is pure and uncached. Caching lives in `src/app/engine/roomCache.ts` (`roomBuffers(room, sampleRate)`), a module-level `Map` keyed `room@rate` that holds the two `Float32Array`s, so the live graph and every Bounce generate each impulse once per page (R4.7). Each context copies the arrays into its own `AudioBuffer` once. A sample rate outside `ROOM_SAMPLE_RATES`, or an unknown Room, makes `roomImpulse` throw `RangeError("roomImpulse: room must be parlour, dance-hall or picture-palace, got …")` or `RangeError("roomImpulse: sampleRate must be 44100 or 48000, got …")`.

### Mix_Params and the one function both paths read (R5.1)

```ts
// mixParams.ts
export type SilentReason = "muted" | "level-off" | "solo-elsewhere";

export interface StripParams {
  id: MixTrackId;
  silent: SilentReason | null;
  /** Linear Level gain. 0 when silent. */
  gain: number;
  /** panGains(pan). (1, 1) at Pan 0. */
  panLeft: number;
  panRight: number;
  /** Effective linear send, 0 to 1. 0 when silent, when the Room is off, or when Room_Send is 0. */
  send: number;
  /** silent === null, gain === 1, panLeft === 1, panRight === 1, send === 0. */
  neutral: boolean;
}

export interface MixParams {
  /** One entry per requested id, in the order given. A missing strip resolves as DEFAULT_STRIP (R5.9). */
  strips: readonly StripParams[];
  /** levelToGain(master). */
  master: number;
  room: RoomChoice;
  anySolo: boolean;
}

export function resolveMix(mix: DeskMix, ids: readonly MixTrackId[]): MixParams;
```

`resolveMix` is the single place where Level becomes a gain, Pan becomes a pair, Room_Send becomes a gain, and mute and solo become `silent`. `anySolo` is true when any strip **in `ids`** has `solo` on. The caller always passes the full list of strips the Program shows (`deskStripsOf`), never a subset, so a Bounce and the live graph agree about solo (a strip for a Track the Song never plays still counts; the panel shows it disabled and says why). A stored strip for a Track absent from `ids` (an orphan kept for Undo) never counts.

Silent reason precedence: `muted`, then `level-off`, then `solo-elsewhere`. Reason: the cause the user fixes first comes first, and clearing the other solo would not help a strip whose Level is minus infinity.

`stripNodePlan` turns one `StripParams` into the node values both paths set:

```ts
export interface StripNodes {
  /** Level gain node value, or null when no level node is needed (gain is 1). */
  level: number | null;
  /** [left, right] pan gains, or null when Pan is 0. */
  pan: readonly [number, number] | null;
  /** Send gain node value, or null when send is 0. */
  send: number | null;
}
export function stripNodePlan(p: StripParams): StripNodes;
```

Live and offline both build and set nodes from `stripNodePlan` and `resolveMix`'s `master` and `room`. Nothing else decides a value. P99 records the node values each side sets and compares them exactly.

### Output plan: stereo only when needed, and the tail (R7)

```ts
export interface OutputPlan {
  channels: 1 | 2;
  /** Why it is stereo. null for mono. */
  cause: null | "pan" | "room" | "pan-and-room";
  /** Seconds added after the Song. 0 unless an audible send above 0 meets a Room that is not off. */
  tailSeconds: number;
}
export function outputPlan(params: MixParams, sounding: ReadonlySet<MixTrackId>): OutputPlan;
export function needsDesk(params: MixParams, sounding: ReadonlySet<MixTrackId>): boolean;
```

`sounding` is the set of strips that have a source in this render. A strip counts as audible when it is sounding, not silent, and: for "pan", `panLeft !== 1 || panRight !== 1`; for "room", `send > 0` (which already needs a Room that is not off). `tailSeconds` is `roomTailSeconds(room)` when any audible send exists, else 0. `needsDesk` is true when any sounding strip is not neutral or `master !== 1`; when it is false the render takes the default path (no desk nodes, no extra channel, no tail). A Room with no audible send therefore changes nothing (R7.7).

### Offline render, extended without touching the default path

`bounce.ts` changes, all additive:

1. `BounceInput` gains `desk?: DeskInput` with `DeskInput = { mix: DeskMix; ids: readonly MixTrackId[]; dry?: boolean }`. The app reads the Mix once when the Bounce starts and puts it here (R5.8, R8.3). `BounceDeps.createContext(length, sampleRate, channels?)` gains an optional third argument. The default path still calls it with two arguments.
2. The body of `renderSamples` moves, statement for statement, into `renderBuffer(…): Promise<AudioBuffer | null>`. `renderSamples` stays and returns `(await renderBuffer(…))?.getChannelData(0) ?? null`, which is what it returned before. A new `renderChannels` returns every channel for the desk path.
3. At the top of `renderBuffer`, `const d = deskPlanFor(input, schedule, plans, opts)` returns `undefined` on the default path (no `input.desk`, or `needsDesk` is false). Every `connect(dest)` site becomes `connect(route(id))` where `const route = d === undefined ? () => dest : (id) => d.desk.input(id)`. When `route` returns `null` the source for a Silent_Strip is not built (`continue`). With `d === undefined` the same nodes are created in the same order, so the graph and the output bytes are the same.
4. Context length is `Math.ceil(seconds × rate)` on the default path and `Math.ceil((seconds + tail) × rate)` otherwise; channels come from `outputPlan`.
5. `src/app/engine/deskOffline.ts` builds the desk nodes: `buildOfflineDesk(ctx, dest, plan)` returns `{ input(id) }`. It creates the master gain node only when `master !== 1` and the stem scope allows it, the convolver only when some audible send exists (with `normalize = false` and the buffer from `roomBuffers`), and a strip's nodes on its first `input(id)` call, only for what `stripNodePlan` says is non-null. Strips whose plan is all null return `sum` directly. In dry mode `input(id)` returns `null` for a Silent_Strip and `dest` for every other strip, and builds nothing else.
6. `wavOfChannels(channels, credits, title)` runs `peakGuardCommon` and `writeWavChannels` with the same INFO fields as `wavOf` (R7.5). A mono result still goes through the untouched `wavOf`.
7. `bounce()` computes the plan before the limit check and tests `bounceLimit(schedule.totalSeconds + tail)`, so a Song plus tail over 600 s is refused with the existing message (R7.8).
8. `describeOutput(input)` is a pure export that returns `{ plan: OutputPlan; mode; records }` from the same `planBounce` data, for the Bounce dialog. It builds a keys-only stems map from the Export_Offer's choices, because `planBounce` reads only `has` and `keys` on `input.stems`.

The Master_Level node sits in front of the tape stage, in the same place `deskOut` sits live. Risers join the sum (`route("transitions")` is the sum), so Master_Level applies to them in the full Bounce, and no strip does.

### Which strip a sound goes through

```ts
// mixTracks.ts
export function stripOfEvent(e: ScheduledEvent, banks: readonly PadBank[]): MixTrackId | null;
```

Drum events go to `drums`, synth events to `part:<i>`. A pad hit goes to `guest:<record id>` when its Pad's slice has `record`, else to `bank:<bank id>`; an unresolved Pad gives `null` and is silent as today. Lanes go to `lane:<kind>`, the Reference_Lane to `original`. This is the rule of Requirement 1 criterion 3 ("a Guest_Pad's hits go through its Guest_Record's strip only"). A guest-only bank's own strip therefore carries nothing, and the panel shows it disabled with "plays nothing in this song".

`soundingStrips(events, laneKinds, banks, unavailable, only)` returns the strips that have at least one source in the render: lanes in `laneKinds`, then each event's strip, skipping pads whose slice is the original (left out), unresolved pads and hits of an Unavailable_Guest. `only` limits it to one Bounce_Track.

### Live graph: `src/app/engine/deskGraph.ts`

```ts
export interface DeskGraph {
  /** The node a source for `id` connects to. Created once, on first call. */
  head(id: MixTrackId): AudioNode;
  /** The sum in front of the tape stage / master chain. Riser and transition nodes connect here. */
  readonly sum: AudioNode;
  /** Apply Mix_Params. Sets only the parameters whose value changed (R15.7). */
  apply(params: MixParams): void;
  /** Sticky for the visit: from now on analysers exist. Called on the first edit or a non-default load. */
  activate(): void;
  watch(id: MixTrackId | "master", sink: MeterSink): () => void;
  dispose(): void;
}
export function createDeskGraph(ctx: AudioContext, out: AudioNode, deps: DeskDeps): DeskGraph;
```

- `tableCore.prime()` creates the graph with `out` = the tape stage input, the chain input or `destination` (whatever `master` connected to), builds the kit with `desk.sum`, and replaces the connection targets in `r.vol.connect`, `soundPad`, `startPadVoice`, `buildSynthPart` and `playTransition` with `desk.head(id)` or `desk.sum`. `master` stays as the node for the pad meter tap. Its edits are limited to those call sites.
- `apply(params)` compares each value with the last value set and moves only the changes. A move is `p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(v, now + DESK_RAMP_S)` with `DESK_RAMP_S = 0.01`. 10 ms is above the 5 ms floor, below the 30 ms ceiling, and 480 samples at 48 kHz, enough to avoid zipper noise. A node that is new takes its value directly.
- A strip's tail is created on the first value that needs it: pan pair and `ChannelMergerNode(2)` when `pan` is non-null, send gain when `send` is non-null, analyser when the graph is active. Creation order: node, then set value, then connect. After creation a tail is kept until unmount (R15.6).
- The Room: a `roomBus` unity gain, created the first time the Room is not `off`, and one `ConvolverNode` (`normalize = false`) plus a return gain per Room, created on first use and kept. A change of Room ramps the old return gain to 0 and the new one from 0 to 1 over 50 ms (`ROOM_FADE_S = 0.05`), then after 60 ms disconnects the old convolver from the bus and its return from the sum. `off` ramps the current return to 0 and disconnects the same way. A `roomImpulse` error (unsupported device sample rate) leaves the previous Room in place and sets `desk.notice` to "Rooms need 44100 or 48000 Hz and this device runs at N Hz. The Bounce still has the room." The stored choice is not changed.
- Silent strips ramp the level gain to 0 (R2.13). The master level gain is `deskOut`'s gain (`MixParams.master`).
- Unmixed live default: with the Default_Mix and no edit this visit, `apply` is a no-op, no tail and no analyser exists, and every head and `deskOut` is at gain 1.

### Meter frame clock: `src/app/engine/meterClock.ts`

```ts
export interface MeterClockDeps {
  request(cb: (ms: number) => void): number;   // requestAnimationFrame
  cancel(id: number): void;                    // cancelAnimationFrame
  now(): number;                               // performance.now
}
export interface MeterReader { read(buffer: Float32Array): number | "unavailable" } // peak, linear
export interface MeterSink { set(db: number, over: boolean): void; unavailable(): void }
export function createMeterClock(deps: MeterClockDeps): {
  add(key: string, reader: MeterReader, sink: MeterSink): () => void;
  /** Runs only while playing && shown && visible. */
  setRunning(playing: boolean, shown: boolean, visible: boolean): void;
  dispose(): void;
};
```

- One frame callback reads every reader exactly once per frame into one shared `Float32Array(2048)` (`getFloatTimeDomainData`, window 42.7 ms at 48 kHz, so a 24 fps frame still sees every sample), then calls `sink.set`. No allocation per frame.
- `setRunning(false, …)` cancels the pending frame in the same call and sets every sink to silence (`-inf`, empty bar, over cleared). It holds no pending frame while stopped, hidden, or while the Mix_Panel is not shown (R11.3, R11.4). `setRunning(true, …)` requests the next frame (R11.5).
- A reader that throws or returns `"unavailable"` calls `sink.unavailable()` once; the Song keeps playing (R11.13). Analysers are taps only: nothing is connected after one (R11.14).
- `meterMath.meterStep(prev, peak, nowMs)` holds the "over" mark for 1000 ms after the peak last passed 0 dBFS (linear peak above 1). Clear on stop or "Clear over".
- Sinks write to the DOM through refs (`--meter-level` custom property for the bar, text content for the value), so a frame causes no React render. `aria-valuenow` is updated at most once per second (R11.10). Meters never use a CSS transition, so reduced motion needs no special case (R11.11, R14.7).

### Screen modules, under `src/app/screens/SeanceTable/`

| File | Contents |
|---|---|
| `MixPanel.tsx` | The panel: header with "Mix" and "Reset the desk", the scrolling strip row, the Master_Strip. Exports `MIX_DESK_CHUNK_MARKER = "__GRAMOPHANTOM_DESK_CHUNK__"`. |
| `MixStrip.tsx` | One strip: name, `PeakMeter`, Level `DeskSlider`, level number field, Pan slider, Room_Send slider, Mute, Solo, "Reset strip". |
| `DeskSlider.tsx` | A `role="slider"` element with pointer drag and `stepValue` keys. |
| `PeakMeter.tsx` | `role="meter"` bar, dB text, "over" mark, "Clear over". |
| `DeskResetConfirm.tsx` | The confirmation for "Reset the desk", modelled on `StarterConfirm.tsx`. |
| `useDesk.ts` | Gestures, draft state, Undo, announcements, engine sync. |
| `mixpanel.css` | `mx-` classes, tokens only. |

Edits to existing screen code:

- `useProject.ts`: `mix` and `setMix` state, `mix` in `build()`, and in the change effect's comparison so a mix commit autosaves through the existing path.
- `useScenes.ts`: the single Undo slot `UndoSlot` gains `{ kind: "mix"; mix: DeskMix; label: string }`, a `keepMixUndo(prev, label)` method, and a branch in `onUndo`. The slot stays one level (R9.15).
- `SeanceTable.tsx`: renders `<MixPanel/>` at the position above; passes `desk` to the table; the Bounce buttons pass the Mix.
- `bounceRun.ts`: `BounceProject` gains `mix?: DeskMix` and `deskIds?: readonly MixTrackId[]`; `createBounceRun` and `createStemBounceRun` put them in `BounceInput.desk`; `createStemBounceRun` takes `getDry: () => boolean`; `realBounceDeps().createContext` becomes `new OfflineAudioContext(channels ?? 1, length, sampleRate)`. `BounceDialog.tsx` shows the new statements.
- `guestBounce.ts`: `prepareGuests` gains an optional trailing `silent?: ReadonlySet<string>`.
- `lib/projectState.ts`: `initialProject` gets `mix: DEFAULT_MIX`.

`useDesk` flow for a gesture: while a pointer drags or a key run is open, the value lives in a local draft and is applied to the engine through `resolveMix` and `desk.apply`. The Project's `mix` is not touched, so nothing saves. On release, on 600 ms with no key, on blur, on Enter, or on a toggle press, `useDesk` calls `setMix(next)` once (one autosave), `keepMixUndo(prev, label)` once and `say(...)` once.

### Panel anatomy

- A `<section className="mx" aria-labelledby="mx-title">` with `<h2 id="mx-title" className="st-heading">Mix</h2>`, a line "Level, pan and room for every track. The meters wake when you first move something on the desk.", "Reset the desk".
- `.mx-strips`: a flex row with `overflow-x: auto`, strips in the order of R1.3 (the Program's rows, with guest strips after the last Pad_Bank row), the Master_Strip last with `position: sticky; inset-inline-end: 0`. One layout at every width: the strips scroll sideways inside the card and the master stays in view (R14.2). Strip width is `--desk-strip-w`, master `--desk-master-w`.
- A strip's name uses `TrackRow.name` (or `distinctLabel` when two strips share a name), a guest strip uses `guestShortTitle(entry.title)`. Greyed lanes render a hatched strip with "didn't come through cleanly" and no controls (R1.9).
- A strip with nothing to mix (a Track no Section turns on, a guest never hit, a bank that only plays borrowed records) shows its controls `aria-disabled="true"` with a visible reason ("plays nothing in this song") that its accessible description names, and it stays in the Tab order (R14.10). The test `stripNeverPlays(song, ctx, events, id)` uses the Program's own `cellState` for host Tracks and `guestHits` for guests.
- Master_Strip: Master level slider and number field, the Room control (four segmented radio buttons "Off", "Parlour", "Dance hall", "Picture palace", a `role="radiogroup"` where Arrow keys move without wrapping), the Master Peak_Meter, "Room is off" text beside the sends when `off`, and the device-rate notice when `desk.notice` is set.
- Silenced by solo: strips with solo off while another strip has solo on show "silenced by solo" in `--oxblood-text` with a dashed edge (text and shape, never colour alone).

### Keyboard step function (R13, P110)

```ts
// deskKeys.ts
export type DeskControl = "level" | "pan" | "send";
/** The value after one key, or null when the key does nothing for this control. */
export function stepValue(control: DeskControl, value: number, key: string): number | null;
```

- **level** (and Master_Level): virtual dB `v = value` for a finite Level, `v = −60.5` for minus infinity. `ArrowUp`/`ArrowRight`: `v + 0.5`; `ArrowDown`/`ArrowLeft`: `v − 0.5`; `PageUp`: `v + 6`; `PageDown`: `v − 6`. The result is clamped to at most 6, snapped to the 0.5 grid (`snapLevel`), and any result below −60 becomes `-Infinity`. `Home` gives 0, `End` gives `-Infinity`. The 134 stops are index 0 (`-Infinity`) and indexes 1 to 133 for −60 to 6 in steps of 0.5.
- **pan**: Arrow ±1, Page ±10, `Home` 0, clamped to −100..100. `End` gives `null`.
- **send**: Arrow ±1, Page ±10, `Home` 0, clamped to 0..100. `End` gives `null`.
- Any other key gives `null`. The component ignores keys when Ctrl, Alt or Meta is held (R13.7) and calls `preventDefault` only when `stepValue` is not `null`.

Typed values use `parseLevelText` and `parseWholeText`: trim; `-inf` or `-infinity` in any letter case gives minus infinity for Level; a number must match `^[+-]?\d+(\.\d+)?$` (so "NaN", "Infinity" and empty are invalid and the stored value is kept); then clamp to the control's range, then round to the nearest step with a tie rounding away from zero (`Math.sign(x) × Math.round(Math.abs(x) / step) × step`). Escape restores the previous value with no save.

### Display and spoken text (`deskText.ts`)

| Value | Display | Spoken (`aria-valuetext`) |
|---|---|---|
| Level −3.5 | `-3.5 dB` | `minus 3.5 decibels` |
| Level 0 | `0.0 dB` | `0 decibels` |
| Level 3 | `3.0 dB` | `plus 3 decibels` |
| Level −∞ | `-inf` | `minus infinity decibels` |
| Pan 0 / −40 / 100 | `C` / `L 40` / `R 100` | `centre` / `40 left` / `100 right` |
| Send 30 | `30%` | `30 percent` |

Spoken numbers use `Number.prototype.toString` (so `0` and `3.5`, never `0.0`). The R13.9 examples fix the negative and zero forms; "plus" for positive values is this design's choice so a listener can tell +3 from −3. An accessible name is the Track name plus the control ("Voice level", "Voice pan", "Voice room send", "Master level"). A completed gesture is announced as name, control, spoken value ("Voice level minus 3.5 decibels").

### Stems choice (R8)

The Stem_Bounce renders **mixed** by default (each file with its strip's Level, Pan and Room_Send) and offers a **"Dry stems"** option that renders each file as today.

Reason (R8.1): a producer who has balanced a song and then exports stems expects the files to rebuild the song they heard. With mixed stems the files add up to the full Bounce (P105), so the desk's work is not lost on export. The cost is that a producer who wants raw parts to rebalance elsewhere must tick one box, and the box is in the same dialog. Defaulting to dry was rejected because the desk would then silently not affect the stems, which is the surprising outcome. Strip_Mute and Strip_Solo apply in both modes, because a track the producer has taken out of the song should not appear in the folder.

| | Mixed (default) | Dry |
|---|---|---|
| Level, Pan, Room_Send | applied | not applied |
| Strip_Mute, Strip_Solo, Level −∞ | skip the file, listed with the reason | same |
| Master_Level and master chain | not applied | not applied |
| File channels | stereo only if that Track's strips pan or send | mono |
| Tail | Room tail added to a file that has an audible send | none |
| Peak guard | one common gain per file | one gain per file |

The dry render takes the default path (`desk` carries only `dry: true` and the silent set, no nodes), so each dry file equals what the Frozen_Reference writes for the same Track and the same mute/solo skips (P106). The file's strips come from `soundingStrips(…, only)`; the decision to skip a Track is "every strip it routes through is silent". A bank whose host strip is silent but whose guest strip is not still writes a file, with the silent hits left out. The dry/mixed choice is a module-level variable in `BounceDialog`'s stem run, so it lasts for the visit and resets on page load (R8.13). The dialog states "Stems: mixed" or "Stems: dry" in text, names the skipped Tracks with "muted", "solo on another strip" or "level at minus infinity", states "The master level and master chain are not applied to stems", and `say()`s the choice when the render starts. If every Track is skipped the existing "nothing to bounce" message is replaced by "Every track is silent in the mix. Un-mute one, or take one off solo."

### Provenance audibility (R10)

A Guest_Record is listed when at least one of its Pad hits is audible, and a hit through a Silent_Strip is not. `bounceRun.ts` computes `silentRecords`: the guest record ids whose `guest:<id>` strip is a Silent_Strip in `resolveMix`. `prepareGuests` still re-checks every used guest with the Worker and fetches its provenance exactly as today, so every Gate answer, re-check and refusal is the same for every Mix (R10.2). For a silent record it then skips the audio fetch and decode. The final step becomes `audibleGuests(events, banks, guests, unavailable, silentRecords)`, so the listed set is the guests with an audible hit after Silent_Strips. The Host_Record is always first, and `combineProvenance` is untouched, so the text and order stay as guest-spirits Requirement 12 gives. An Unavailable_Guest stays silent and unlisted whatever its strip says. The dialog shows "Records in this bounce:" from that same computation once the Bounce starts, so the listed set matches the file.

### Lazy node creation and chunking

- Offline default path: no desk node at all. Desk path: nodes only for non-neutral strips (see above).
- Live: heads and `deskOut` at `prime()`, everything else on demand. The first edit of the visit, or a non-default Mix on load, calls `desk.activate()`, which creates analysers for the strips that exist and is sticky until unmount.
- All desk code (components, `deskGraph.ts`, `deskOffline.ts`, `meterClock.ts`, `roomCache.ts`, `mixParams.ts` and the other new audio modules) is reachable only from `SeanceTable.tsx`, which is the Seance chunk. `projectSchema.ts` is already imported only from the Seance screen (via `lib/store.ts`), so its new import of `mixSchema.ts` does not reach the entry. `MixPanel.tsx` exports `__GRAMOPHANTOM_DESK_CHUNK__`, and `scripts/check-bundle.ts` gets `DESK_MARKERS` added to the eager-chunk leak check next to `TABLE_MARKERS` and `GUEST_MARKERS`, so `npm run check:bundle` fails if the marker reaches the entry. A static test also scans every entry-reachable module for imports of the desk files.
- No dependency is added, so `package.json` dependency lists and `npm run check:licenses` do not change.

### Frozen_Reference: where it lives and when it is made (R6.8)

Location: `tests/app/engine/frozen/`.

| File | Source at freeze time |
|---|---|
| `bounceFrozen.ts` | verbatim `src/app/engine/bounce.ts` |
| `stemBounceFrozen.ts` | verbatim `src/app/engine/stemBounce.ts`, importing `./bounceFrozen.js` |
| `guestProvenanceFrozen.ts` | verbatim `src/app/audio/guestProvenance.ts` |
| `guestBounceFrozen.ts` | verbatim `src/app/screens/SeanceTable/guestBounce.ts`, importing the frozen provenance |
| `frozen-manifest.json` | the commit hash the copies were taken from and the SHA-256 of each file above |
| `bounce-goldens.json` | SHA-256 of the WAV bytes the frozen code writes for each fixture Project (full Bounce, each Scene, each Stem file, each Provenance_File) |

Only import paths and export names differ from the originals, as with `tests/app/audio/starterLegacy.ts`. The frozen files are never imported by `src/`.

**Freezing rule.** The first task of the spec makes the Frozen_Reference, **before any file under `src/` is edited**. It checks `git status --porcelain -- src` is clean, copies the four files from `HEAD`, writes the manifest with the commit hash, runs the frozen code on the fixtures with the stand-in contexts and writes the goldens, and commits the four files, the manifest and the goldens on their own. A manifest test fails when any frozen file's hash differs from the manifest. A golden test fails when the frozen code's output hash differs from `bounce-goldens.json`. The second test also catches a change in a live module the frozen code imports (`bounceSchedule`, `stemPartition`, `level.peakGuard`, `wav.writeWav`), which is why the edits to `level.ts` and `wav.ts` are append-only. A proposed change to any of these files is refused and goes to the owner (R6.8).

P103 compares bytes from the Frozen_Reference and from the real path with `desk` absent, with `desk` carrying a Default_Mix, and with a Mix that is neutral for the sounding strips. It reports the file, the first differing byte offset and the Project (R6.9).

### New tokens (R12.3)

All are added to `src/app/styles/tokens.css` before any stylesheet uses them, as aliases of existing tokens where possible so no new colour literal enters the file, and each pair is added to the contrast test.

| Token | Value | Used for |
|---|---|---|
| `--fader-groove` | `var(--groove-b)` | the fader channel and the meter ground |
| `--fader-groove-edge` | `var(--line-control)` | the channel edge (3:1 on `--surface-2`) |
| `--fader-cap` | `var(--tx-bakelite)` | the fader cap |
| `--fader-cap-mark` | `var(--amber)` | the brass line across the cap |
| `--fader-tick` | `var(--line-strong)` | scale ticks (decorative hairline) |
| `--meter-ground` | `var(--groove-b)` | empty part of the bar |
| `--meter-over` | `var(--oxblood)` | the "over" mark, with `--parchment` text |
| `--desk-strip-w` | `112px` | strip width |
| `--desk-master-w` | `144px` | master strip width |
| `--desk-strip-h` | `400px` | reserved height while loading (CLS 0) |
| `--fader-h` | `160px` | fader travel |
| `--fader-cap-size` | `48px` | cap and grab area (at least 44 px) |
| `--meter-w` | `8px` | meter bar width |

A strip's meter bar and fader glow take `--track-glow`, set from the Track's glow token exactly as the Program does: `--glow-reference` for the original, `--amber` for drums, the first filled Pad's lane glow for a bank, the engine accent for a Synth_Part, and `glowToken(entry.stems[0])` from `src/app/lib/glow.ts` for a guest strip. Each glow already has 3:1 on `--surface-1` and `--surface-2`, and the meter ground is darker, so the bar passes. Durations come only from `--dur-flash` (fader cap movement under a key press), `--dur-fade` and `--dur-sheet`; the meter has none. The look reference is `.kiro/specs/shop-redesign/look-v2/`, read only.

## Data Models

### Mix in memory (`deskModel.ts`)

```ts
export type RoomChoice = "off" | "parlour" | "dance-hall" | "picture-palace";
export type MixTrackId =
  | "original" | "drums"
  | `lane:${string}` | `bank:${string}` | `part:${number}` | `guest:${string}`;

export interface DeskStrip {
  /** dB. -Infinity is silence. Finite values are -60..6. */
  level: number;
  /** Whole number, -100..100. */
  pan: number;
  /** Whole percent, 0..100. */
  send: number;
  mute: boolean;
  solo: boolean;
}
export interface DeskStripEntry extends DeskStrip { id: MixTrackId }
export interface DeskMix {
  /** Only strips that differ from DEFAULT_STRIP, sorted by id (code unit order). */
  strips: readonly DeskStripEntry[];
  /** dB, as Level. */
  master: number;
  room: RoomChoice;
}
export const DEFAULT_STRIP: DeskStrip = { level: 0, pan: 0, send: 0, mute: false, solo: false };
export const DEFAULT_MIX: DeskMix = { strips: [], master: 0, room: "off" };
export const LEVEL_STEP = 0.5, LEVEL_STOPS = 134, PAN_MIN = -100, PAN_MAX = 100, SEND_MIN = 0, SEND_MAX = 100;
export const MAX_MIX_STRIPS = 64;
```

`withStrip(mix, id, patch)` returns a new `DeskMix` with the strip replaced, dropped when it becomes a `DEFAULT_STRIP`, and the list kept sorted, so the in-memory Mix is always canonical and `isDefaultMix` is `strips.length === 0 && master === 0 && room === "off"`. The in-memory Mix keeps strips for Tracks the Project has lost (a deleted bank), so Undo of the deletion brings the settings back (R1.7). They are dropped only when the file is written.

A Mix_Track_Id matches `original`, `drums`, `lane:[a-z0-9-]{1,64}`, `bank:b[0-9]{1,6}`, `part:[0-3]` (`MAX_PART_SLOTS` is 4) or `guest:` followed by a record id (`GUEST_ID_PATTERN`). Transitions has no strip.

### Mix in the Project_File (schema version 4)

```json
"mix": {
  "strips": [
    { "id": "bank:b1",    "level": -6,     "pan": -20, "send": 30, "mute": false, "solo": false },
    { "id": "lane:voice", "level": "-inf", "pan": 0,   "send": 0,  "mute": false, "solo": false }
  ],
  "master": 0,
  "room": "parlour"
}
```

A Default_Mix is written as `"mix":{"strips":[],"master":0,"room":"off"}`. Every stored strip has all five fields in this fixed order, `strips` is sorted by `id`, and `master` and each `level` are `number | "-inf"`. `serializeProject` writes `mix` after `guests` using `mixToStored`, so one Mix always gives one text.

`projectSchema.ts` and `projectMigrate.ts` change as follows:

- `PROJECT_SCHEMA_VERSION = 4`. The current `ProjectFile` interface is renamed `ProjectFileV3` (still exported). The new `ProjectFile` is `Omit<ProjectFileV3, "schemaVersion"> & { schemaVersion: 4; mix: DeskMix }`.
- `projectMigrate.ts`: `migrateV2` now returns `ProjectFileV3` (same fields as before); new `migrateV3(p: ProjectFileV3): ProjectFile` returns `{ ...p, schemaVersion: 4, mix: DEFAULT_MIX }`; `migrateProject` chains 1 → 2 → 3 → 4 and returns a version 4 Project unchanged.
- `validateProject`: accepts versions 1 to 4. Versions 2 and 3 get `DEFAULT_MIX`. A version 4 Project must carry `mix`, read by `validateMix(raw, { bankIds, guestIds })`, which runs after banks and guests are validated.
- `validateMix` refuses with `field-out-of-range` and a message made by the existing `bad(what)` ("That project file has a problem with …"): a finite Level or master outside −60..6 (`"a strip's level"`, `"the master level"`), a Level string other than `"-inf"`, a Pan outside −100..100 or not an integer (`"a strip's pan"`), a Room_Send outside 0..100 or not an integer (`"a strip's room send"`), an unknown room (`"the room choice"`), a duplicate or malformed id (`"a strip's id"`), a non-boolean flag (`"a strip's mute or solo"`), more than 64 strips (`"the mix strips"`), a `mix` that is not an object or has a wrong-typed field (`"the mix"`). Strips for a `bank:` id the Project lacks or a `guest:` id not in `guests` are dropped, not refused (R9.4). Default strips are dropped, so the result is canonical. It never throws.
- A `schemaVersion` above 4 or not an integer gives `bad-schema-version` with a message that names the number, "That project was saved by version N, which this table does not understand." (R9.9); other non-numbers keep the existing wording.
- `dropDanglingRefs` also removes strips for banks and guests the Project lacks, so a saved file validates; the in-memory Mix is untouched.
- The 1 MiB cap and `utf8Length` are unchanged. A Mix of 64 strips is under 10 KB.
- `lib/projectState.ts` `initialProject` and `useProject.build` set `mix`. The Store path (`saveProject`, `saveSong`) is unchanged: it already writes `serializeProject(dropDanglingRefs(file))`.

### Existing tests that change (listed in `notes.md` before they are edited)

| Test | Change | Reason |
|---|---|---|
| `tests/app/audio/projectSchema.test.ts`, `projectMigrate.test.ts`, `tests/app/lib/projectFile.test.ts`, `tests/app/a11y/song-builder.test.tsx`, `tests/app/components/announcements.test.tsx`, `section-options.test.tsx`, `ProjectFileBar.test.tsx`, `P92-take-invariants.property.test.ts` | Fixtures that spell `schemaVersion: 3` for a `ProjectFile` move to `schemaVersion: 4` with `mix: DEFAULT_MIX`, or build through one helper. | `ProjectFile` is now version 4. |
| `tests/app/P73-guest-migration-lossless.property.test.ts` | Its expectation `{ ...v2, schemaVersion: 3, guests: [] }` is checked against `migrateV2(v2)`, and a second expectation for `migrateProject(v2)` adds `schemaVersion: 4, mix: DEFAULT_MIX`. | `migrateProject` now ends at version 4. The v2 to v3 step is unchanged. |

No assertion is weakened. The a11y and announcement tests that render the Seance screen must keep passing with the panel present.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Numbers P99 to P111 continue from song-shelf's P98, as the requirements fix. The design chooses the slugs below; the numbers do not change.

### Property 99: Live and offline node parameters agree

For all `DeskMix` values and lists of `MixTrackId`s, the node parameter values that `deskGraph.apply` sets for the live graph equal, exactly, the node parameter values that `buildOfflineDesk` sets for the offline render, for every strip and for the master, because both read only `resolveMix` and `stripNodePlan`.

**Validates: Requirements 5.1, 5.11**

### Property 100: The pan law is equal-power, monotonic and mirrored

For all integer Pans from -100 to 100, `panGains` gives a left gain from 0 to √2 and a right gain from 0 to √2, with the sum of their squares equal to 2 within 1e-9, a left gain that never rises and a right gain that never falls as Pan rises, and `panGains(p).left` equal to `panGains(-p).right` within 1e-9.

**Validates: Requirements 5.3, 5.4, 5.12**

### Property 101: Room_Impulse is deterministic, finite, ordered and energy-matched

For all Rooms and for the sample rates 44100 Hz and 48000 Hz, two calls to `roomImpulse` give equal samples, every sample is finite, the length matches the design's fixed length for that Room, the three Rooms' total energies are equal within 1e-6 relative difference, and the three Rooms' lengths and decay times are strictly increasing in the order parlour, dance hall, picture palace.

**Validates: Requirements 4.1, 4.2, 4.4, 4.5, 4.6, 5.13**

### Property 102: Level-to-gain and gain-to-level round trip

For all Levels from the Level_Floor (-60 dB) to +6 dB in steps of 0.5 dB, `gainToLevel(levelToGain(level))` equals `level` within 0.01 dB, and `levelToGain(-Infinity)` equals 0 with `gainToLevel(0)` equal to `-Infinity`.

**Validates: Requirements 5.6, 5.14**

### Property 103: The Default_Mix equals the Frozen_Reference byte for byte

For all generated Projects and Songs on the fixtures, rendering the Bounce, every Stem_Bounce file and every Scene Bounce with the Default_Mix gives bytes equal, byte for byte, to the Frozen_Reference's output for the same Project and inputs, including the WAV header, the INFO chunk fields and the Provenance_File.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.10**

### Property 104: An audible Mix change changes the Bounce

For all generated Mixes that differ from the Default_Mix in at least one Level, Pan, Room_Send, mute, solo or Master_Level, the Bounce of a Song differs from the Default_Mix Bounce of the same Song, unless the change is inaudible (a Silent_Strip's other settings, a Room_Send while the Room_Choice is `off`, or a Level change on a Track the Song never plays).

**Validates: Requirements 6.11**

### Property 105: Stem files sum to the full mix before the master stage

For all Songs and Mixes with the "Dry stems" option off, the Stem_Bounce files, before each file's own attenuation, sum per channel (a mono file counted on both channels) to the full Bounce's signal before its Master_Level, master chain and attenuation, within 1 / 2^23 of full scale per sample.

**Validates: Requirements 8.16**

### Property 106: Dry stems do not depend on the Mix

For all Songs and Mixes with the "Dry stems" option on, the Stem_Bounce files equal, byte for byte, the Dry_Stems files of the Default_Mix with the same Strip_Mute and Strip_Solo settings, whatever the Level, Pan, Room_Send, Master_Level and Room_Choice.

**Validates: Requirements 8.17**

### Property 107: Mix storage, migration and serialization are lossless and total

For all valid version 1, 2 and 3 Projects, migrating to version 4 gives a Project with the Default_Mix and every other field equal to the migrated version 3 result; migrating a version 4 Project returns it unchanged; for all valid version 4 Projects, parsing the serialized Project gives an equal Project and serializing twice gives the same text; and the validator never throws on any input, valid or damaged.

**Validates: Requirements 9.17**

### Property 108: No sample passes the -1 dBFS ceiling

For all Mixes, Songs and Projects, including a Mix with every Level at +6 dB, every Pan at full left or full right and a Master_Level of +6 dB, no sample of any Bounce or Stem_Bounce file exceeds -1 dBFS.

**Validates: Requirements 10.11**

### Property 109: The Provenance_File lists exactly the audible guests

For all Mixes, Songs and Projects, the set of Guest_Records in the Provenance_File equals the Guest_Records with at least one audible Pad hit after the Silent_Strips of the Mix are applied, with the Host_Record first and each Guest_Record listed once, and the set of cleared records is the same for every Mix of the same Project.

**Validates: Requirements 10.12**

### Property 110: Keyboard stepping matches the pure step function

For all Level, Pan and Room_Send starting values and sequences of Arrow, Page, Home and End keys, the control's value after the keys equals the value `stepValue` computes by folding over the same sequence, with the range, the step size, the clamping and the minus-infinity stop applied at each step, and `Home` always returns the control's default.

**Validates: Requirements 13.15**

### Property 111: Output channel count and length follow the Mix

For all Mixes and Songs, a Bounce has two channels if and only if the Mix has an audible Pan other than 0 or an audible Room_Send above 0 with a Room_Choice other than `off`; its length in samples equals the Song's length plus the Room's tail only when that condition holds; and the written WAV header's channel count equals the count the Bounce dialog states.

**Validates: Requirements 7.10**

## Error Handling

| Situation | Handling |
|---|---|
| Typed value is not a number, or is empty, NaN or infinity spelled as a numeral | `parseLevelText`/`parseWholeText` return `null`; the control keeps its stored value and redisplays it (R2.6). |
| Typed value is finite but out of range, or not on the step grid | Clamp then round away from zero at a tie; store and show the result (R2.7). |
| `roomImpulse` called with an unknown Room or an unsupported sample rate | Throws a `RangeError` naming the bad argument (R4.11). `deskGraph` catches it, keeps the previous Room_Choice, keeps the Song playing, and sets a text notice; the stored `room` is not changed. |
| A strip names a Track or guest the Project no longer has | `validateMix` drops that stored strip (not a refusal); `dropDanglingRefs` drops it from the saved file; the in-memory Mix keeps it for Undo until the next save. |
| `mix` field is malformed, out of range, oversized or wrongly typed | `validateProject`/`validateMix` refuse with `field-out-of-range` and a message naming the field; the stored Project and the in-memory Mix are unchanged. |
| `schemaVersion` above 4 or non-integer | Refused with `bad-schema-version` naming the version; the Mix is unchanged. |
| Save of a Mix change fails | The existing quiet save-failed text appears within 1 second (`SAVE_FAILED_MESSAGE` path in `useProject`); the changed Mix stays in memory and in the live graph (R9.13). |
| An analyser cannot be created or read | `meterClock` calls `sink.unavailable()`; that strip's meter shows "Meter unavailable"; the Song keeps playing with unchanged sound (R11.13). |
| Bounce or Stem_Bounce render throws, or the Song plus the Room's tail exceeds 600 s | The existing `fail(...)` / too-long path runs; no file and no Provenance_File ship; the Mix and the Project are unchanged (R10.10, R7.8, R8.9). |
| A Stem_Bounce file fails mid-render | The existing per-track catch in `stemBounce` returns `{ ok: false, reason: "failed" }` naming the Track; no partial archive ships; the Mix, the "Dry stems" choice and the Project are unchanged (R8.15). |
| A guest's provenance or audio fetch fails, or the guest is not cleared on re-check | Unchanged guest-spirits behaviour: the guest becomes an `Unavailable_Guest`, its hits render silence, it is not listed (R10.7). |
| Host provenance fetch fails | Ships nothing, as `bounceDeliver` does today (R12.10 of guest-spirits, unchanged). |
| A Mix_Track_Id appears in `ids` but has no stored strip | `resolveMix` returns `DEFAULT_STRIP` values for it; no error (R5.9). |
| `panGains` or the Level gain functions receive an out-of-range or NaN value | Clamp to range; NaN gives the default (Pan 0, Level 0 dB, i.e. gain 1); never throws (R5.10). |

## Testing Strategy

**Unit and example tests** (concrete behaviour, not swept by a property):

- Display and spoken text: `formatLevel`/`levelWords` for `-3.5 dB`/`-inf`/`minus 3.5 decibels`/`minus infinity decibels`; `formatPan`/`panWords` for `C`/`L 40`/`R 100`/`centre`/`40 left`/`100 right`; the four Room labels; the default stored Mix shape; each `validateMix` refusal reason and message.
- `mixSchema.ts`: dropping a strip for a missing bank/guest; refusing more than 64 strips; refusing a non-integer Pan/Room_Send; round trip of `"-inf"`.
- `deskGraph.ts`: lazy creation order (head always exists, tail/analyser/room created once on first need and kept); the 50 ms Room crossfade and disconnect timing; ramp duration bounds (≥5 ms, ≤30 ms); a Default_Mix visit creates no node.
- `deskOffline.ts`: the default path (`desk` absent) produces the identical node graph as before this spec, verified against the Frozen_Reference's recorded call sequence on the stand-in context.
- `meterClock.ts`: no analyser read more than once per frame; no frame callback while stopped or the panel is hidden; cancellation and disconnection on stop/unmount; the "over" mark held for 1 second; a stand-in frame clock and stand-in analyser, per R11.15.
- Component test of `MixPanel` at 360×780, 768×1024 and 1280×800: strip count and names, accessible names, no horizontal page scroll, 44×44 px minimum, the keyboard steps of Requirement 13, and the Peak_Meter under reduced motion.
- Static scans: no Mixing_Desk file imports `src/rights/`; no stylesheet or component outside `tokens.css` holds a colour literal; no `src/app/audio/` module of the desk imports outside `src/app/audio/`; the entry chunk imports no desk module (`DESK_MARKERS` in `check-bundle.ts`).
- The Frozen_Reference manifest and golden-hash tests (R6.8, R6.9).
- Provenance text format: the header line, "Stereo, because the mix uses pan and a room" and its two sibling strings, the "Room is off" caption, the "mixed"/"dry" dialog statement.

**Property tests** (fast-check, ≥100 runs each, seed and shrunk counterexample reported on failure): the thirteen properties above, each in `tests/app/P<N>-<slug>.property.test.ts`:

- `P99-live-offline-params-equal.property.test.ts`
- `P100-pan-law.property.test.ts`
- `P101-room-impulse.property.test.ts`
- `P102-level-gain-round-trip.property.test.ts`
- `P103-default-mix-equals-frozen.property.test.ts`
- `P104-audible-change-differs.property.test.ts`
- `P105-stems-sum-to-bounce.property.test.ts`
- `P106-dry-stems-unchanged-by-mix.property.test.ts`
- `P107-mix-storage-and-migration.property.test.ts`
- `P108-ceiling.property.test.ts`
- `P109-provenance-set.property.test.ts`
- `P110-keyboard-steps.property.test.ts`
- `P111-output-format.property.test.ts`

Shared generators for `DeskMix`, `MixTrackId`, Level, Pan, Room_Send and version 1–4 Projects live in one file under `tests/app/`, built on the existing `generators.ts` and `starterInputFull`-style helpers, plus a separate generator of out-of-range and damaged values for P107. P99 runs against the real `resolveMix`/`stripNodePlan` and the existing stand-in contexts (`StandInContext` et al.), with no real `AudioContext`. P103 runs against the Frozen_Reference and its fixtures, comparing bytes, within the existing Bounce tests' time budget plus 50 percent.
