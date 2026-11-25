# Design Document

## Overview

The Program extends the song-builder table in eight steps (the order of the requirements): pad banks, the chop tool, the Program grid with Listen, Play and Arrange modes, a chord track with era forms, transitions, polish, a multitrack bounce, and browser checks. It adds no runtime dependency and touches nothing under `src/rights/`, `tests/rights/`, `exportFileName`, `runExport`, `exportRun`, `exportOffer` or the Provenance_File.

Three ideas carry the design.

1. **One plan, two players.** A new pure `trackPlan` module decides, for every Section and Bar, which Tracks play and what each plays (Track_Mutes, chords, transitions, Drop silences). The live song player and the bounce schedule both read it. Parity between the room and the bounce follows from that, plus node builders in the Engine that run on `BaseAudioContext` and are shared by both paths.
2. **Schema v2 is a one-way, in-memory migration.** `Scene.padSteps` cells change from a pad number to a `PadRef` (bank id and pad index). Version 1 files and stored projects migrate on load with a pure, clock-free function. Every other new field is optional and absent in old files.
3. **Stems are partitions of the full mix.** The Stem_Bounce renders each Track in its own offline context, without the master chain. Because each event and each lane span belongs to exactly one Track, the files add up to the full bounce before its limiter (the partition property, P61 plus an integration test).

Out of scope stays as the requirements say: per-section tempo, recording into the Program, stereo, effects beyond those named, time-stretching of slices, chord audio and any rights change.

## Architecture

```mermaid
flowchart TD
  subgraph Pure["src/app/audio/ (pure)"]
    PB[padBank.ts]
    PV[padVoice.ts]
    PK[padKeys.ts]
    ON[onsets.ts]
    SL[slicing.ts]
    CH[chords.ts]
    FO[forms.ts]
    TP[trackPlan.ts]
    TR[transitions.ts]
    SP[stemPartition.ts]
    ZP[zip.ts]
    KS[knobScale.ts]
    RW[rollWindow.ts]
    PM[projectMigrate.ts]
    PS[projectSchema.ts v2]
    SB[starterBanks.ts]
    BS[bounceSchedule.ts extended]
  end
  subgraph Engine["src/app/engine/ (only AudioContext, Tone, wavesurfer, stretcher)"]
    PVN[padVoices.ts]
    PBC[padBuffers.ts]
    TB[trackBus.ts]
    TN[transitionNodes.ts]
    SBN[stemBounce.ts]
    TC[tableCore.ts extended]
    SGP[songPlayer.ts extended]
    BN[bounce.ts refactored]
  end
  subgraph Screens["src/app/screens/SeanceTable/"]
    MB[ModeBar]
    PBP[PadBankPanel]
    CP[ChopPanel]
    PG[Program, ChordRow, TransitionsRow, SectionEditor]
    FB[FormBar]
    KN[Knob]
    PC[PatchBrowser cards]
    SD[StemBounceDialog]
  end
  Screens --> Pure
  Screens --> Engine
  Engine --> Pure
  TP --> BS
  TP --> SGP
  BS --> BN
  BS --> SP
  SP --> SBN
  TR --> TN
  PV --> PVN
  PB --> PBC
  TN --> TB
  SBN --> BN
  SBN --> ZP
```

### Purity boundary

`tests/app/audio/purity.test.ts` already scans every `.ts` file in `src/app/audio/` through `readdirSync`, so each new Audio_Module is covered the moment it exists. The explicit list of `src/app/lib/` files is the one place a new pure file must be added by hand (R27.8): `lib/trackGlow.ts` and `lib/programLabels.ts` join it. No new file goes into a subfolder of `src/app/audio/` (only `synthParams/` has one, with its own list).

### Module layout

**Pure, `src/app/audio/` (new)**

| File | Holds |
|---|---|
| `padBank.ts` | `Pad`, `PadBank`, `PadSettings`, ranges, defaults, `validatePadSlice`, `validatePadSettings`, bank operations (add, rename, duplicate, delete, restore, reorder, `nextBankId`), `setPadSlice`, `clearPad`, `fillFrom` (chop write), `BankUndo` |
| `padVoice.ts` | `padVoicePlan` (pitch ratio, gain, ramps, filter, warble, loop, reverse), the voice book `hit`/`release` (cap 16, choke groups) |
| `padKeys.ts` | the 16-key map and `padKeyAction16` (play, bank select, ignore) |
| `onsets.ts` | `findOnsets(samples, sampleRate, stretch, max)` |
| `slicing.ts` | `equalSlices`, `beatSlices`, by-hand edits (`addMarker`, `removeMarker`, `moveMarker`), `snapToZeroCrossings` |
| `chords.ts` | `Chord`, tables, `chordLabel`, `chordOffset`, `shiftNote`, `chordsOf`, `resizeChords`, `heldUntilBarLine` |
| `forms.ts` | the three Forms as data and `buildForm` |
| `trackPlan.ts` | `TrackId`, `tracksOf`, `cellState`, `trackPlan`, `mixWithTrackMutes`, `maskPadRow` |
| `transitions.ts` | `scheduleTransitions`, `tapeStopDelayCurve`, `riserCurves`, `noiseSamples` |
| `stemPartition.ts` | `trackOfEvent`, `partitionEvents`, `bounceTracksOf`, `leftOutPads` |
| `zip.ts` | `crc32`, `writeZip` (stored entries only) |
| `knobScale.ts` | `KnobSpec`, `knobSpecFromRange`, position and value maps, key steps, `formatValue`, `parseTyped` |
| `rollWindow.ts` | `openWindow` |
| `projectMigrate.ts` | `migrateV1`, the v1 types, `validateSceneV1` |
| `starterBanks.ts` | `buildStarterBanks` |

**Pure, modified**: `projectSchema.ts` (v2, `trackMutes`, `transition`, `chords`, `banks`), `sceneModel.ts` and `padStepRow.ts` (cells become `PadRef`), `rollNotes.ts` (`followChords?`), `songTimeline.ts` (overrides, chord-aware resize, move and duplicate), `bounceSchedule.ts` (banks, chords, plan, lane spans, effects), `starter.ts` (banks, `PadRef` cells). `chop.ts` is **not** edited: P20 and P29 keep `PAD_KEYS`, `padKeyAction` and `sliceSelection` exactly as they are, and the Sampler's phrase pads still use them.

**Engine, `src/app/engine/` (new)**: `padVoices.ts` (builds nodes from a `PadVoicePlan`), `padBuffers.ts` (a cache of rendered slices), `trackBus.ts` (one bus per Track, with an optional tape-stop path), `transitionNodes.ts` (riser and tape-stop nodes from schedule data), `stemBounce.ts` (one render per Track, then delivery data). **Modified**: `tableCore.ts`, `padStepPlayer.ts`, `synthPlayer.ts`, `songPlayer.ts`, `recorder.ts`, `bounce.ts`.

**Screens (new)**: `ModeBar.tsx`, `PadBankPanel.tsx` with `BankTabs`, `ChopPanel.tsx`, `Program.tsx` with `ChordRow`, `TransitionsRow` and `SectionEditor`, `FormBar.tsx`, `Knob.tsx`, `StemBounceDialog.tsx` and the hooks `useMode.ts`, `useBanks.ts`, `useChop.ts`, `useProgram.ts`. `PatchBrowser.tsx`, `PatchBar.tsx`, `SynthPanel.tsx`, `MelodicRoll.tsx`, `PadStepRow.tsx`, `DanceCard.tsx` and `SeanceTable.tsx` change. `Pads.tsx` is replaced by `PadBankPanel.tsx`.

## Research Findings

- **The song-builder code already shares node code between live and offline.** `stretcher.ts` voices, `synthVoices.ts` and `offlineDrums.ts` take a `BaseAudioContext`; `bounce.ts` injects everything that touches Web Audio. The Program follows that pattern for pad voices, the riser and the tape stop.
- **`Voice.setRate` keeps pitch.** In `stretcher.ts` a `StretchVoice` changes tempo without pitch and a `BufferVoice` ignores `setRate`. A tape stop needs pitch and tempo to fall together, so it cannot be built on `setRate`. See [DelayNode](https://developer.mozilla.org/en-US/docs/Web/API/DelayNode): a delay whose `delayTime` grows at a rate of `1 - r` makes the output play at rate `r`, with the pitch following. One `DelayNode` per Track bus, automated with `setValueCurveAtTime`, gives a tape stop for every kind of source (buffer, stretch worklet, oscillator, drum noise) with one piece of node code on both paths.
- **The master chain is not linear.** `masterChain.ts` holds a `DynamicsCompressorNode`, so stems cannot sum to the full bounce after it. The partition property is stated before the chain (R21.8), so the full bounce gets a render option that taps the sum before the chain (`chain: false`) and the Stem_Bounce renders each file dry, with only its own attenuation.
- **ZIP is a small format.** The [PKWARE APPNOTE](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) describes the local header (`0x04034b50`), the central directory entry (`0x02014b50`) and the end record (`0x06054b50`). Stored entries (method 0) with known sizes need no data descriptor. General-purpose flag bit 11 marks UTF-8 names. Without ZIP64, sizes and offsets are 32-bit and the entry count is 16-bit, which gives the limits of R22.5. The DOS time stamp is a constant (1980-01-01 00:00), so the writer reads no clock.
- **The existing `padKeyAction` reads `key`, which is layout dependent for letters, and `Shift` plus a digit gives `!` as `key`.** The new `padKeyAction16` reads digits by `code` (R2.5) and letters by `key`, which keeps the printed key labels true on every layout and leaves `chop.ts` alone.
- **`keyboardNotes.ts` already keeps `A S D F J K L ;` out of the Live_Play note map and uses `z x c v b n m , . /` and `q w e r t y u i o p`.** The digit row is free, so the new Pad_Keys `1` to `8` collide with nothing.
- **Colour functions count as literals.** `color-mix(...)` in a component stylesheet would fail the colour-literal test, so cell tints are made with an opacity layer over a `--track-glow` custom property, not with a mixed colour (see Look v2).
- **`--transport-h` does not exist yet.** `tokens.css` has `--miniplayer-h` (72 px) and the space steps only, so R26 starts with a token.
- **Default pad release.** The table's pad fade today is `PAD_FADE` = 3 ms at both ends, but R3.3 sets the release range from 10 ms. The default release is therefore 10 ms (the range minimum) and the default attack 3 ms. This is a 7 ms difference on the tail of a pad, below audibility, and is recorded under Decisions.

## Components and Interfaces

### Step 1: Pad banks (R1 to R7)

```ts
// audio/padBank.ts
export type PadMode = "one-shot" | "hold" | "loop";
export interface PadSettings {
  pitch: number;        // -24..24 semitones
  gainDb: number;       // -36..6
  attackMs: number;     // 3..2000
  releaseMs: number;    // 10..4000
  cutoffHz: number;     // 100..18000
  warblePct: number;    // 0..100
  mode: PadMode;
  reverse: boolean;
  choke: 1 | 2 | 3 | 4 | null;
}
export interface PadSlice { lane: string; start: number; end: number } // end - start >= 0.010, end <= 3600
export interface FilledPad { slice: PadSlice; settings: PadSettings; label: string } // label 1..24
export type Pad = FilledPad | null;           // null is the empty pad (default settings, no label)
export interface PadBank { id: string; name: string; pads: readonly Pad[] } // exactly 16
export const MAX_BANKS = 26;
export const DEFAULT_PAD_SETTINGS: PadSettings; // pitch 0, 0 dB, 3 ms, 10 ms, 18000 Hz, 0 %, one-shot, false, null

export function emptyBank(id: string, name: string): PadBank;
export function bankLetter(index: number): string;                       // 0 -> "A"
export function nextBankId(banks: readonly PadBank[], reserved: readonly string[]): string; // "b<max+1>" over banks and reserved
export function addBank(banks: readonly PadBank[], reserved: readonly string[]): BankResult;
export function renameBank(banks, id, name): BankResult;                 // trims; refuses empty or over 24
export function duplicateBank(banks, id, reserved): BankResult;          // "<name> copy" cut to 24, placed after the source
export function deleteBank(banks, id): { banks: readonly PadBank[]; undo: BankUndo | null };
export function restoreBank(banks, undo: BankUndo): readonly PadBank[];
export function reorderBanks(banks, from, to): readonly PadBank[];
export function setPadSlice(bank, index, slice, label?): PadBank;        // keeps settings on a filled pad
export function clearPad(bank, index): PadBank;
export function fillFrom(bank, first, slices, laneName): { bank: PadBank; written: number; leftOut: number; replaced: number };
```

Design points:

- A `null` pad means empty. Pad_Settings exist only on filled pads, which gives the "Clear pad leaves default settings" rule for free and keeps the file small.
- Bank ids are `b<n>`. `nextBankId` takes the ids in the Undo record as `reserved`, so a bank added after a delete never takes the id that Undo will restore. The Undo record is `{ bank, position, cells }`, where `cells` lists the `{ scene, step, pad }` references that were emptied by the delete (R1.11, R1.13).
- Deleting a bank empties the Pad_Step_Row cells that refer to it **at read time** (a `PadRef` with an unknown bank id plays nothing and shows empty), and the explicit list in the Undo record restores nothing it did not take: the cells are left in the Scenes, dangling, and become valid again when the bank returns. This makes Undo exact without a second pass over the Scenes. A save removes dangling refs (the validator refuses them, R5.7), so `saveProject` runs `dropDanglingRefs` first, and the Undo record keeps the cells it removed from the Scenes at that save time. See Error Handling for the one edge (a save between delete and Undo).
- One Undo slot for bank deletes, fills and replacements, separate from the Scene Undo and the Take Undo (R1.14). It lives in `useBanks` state as a tagged value `{ kind: "delete" | "fill" | "replace", before: readonly PadBank[], refs }`.
- The `Project` holds `banks`; the Current_Bank is UI state (`useBanks`), not stored.

```ts
// audio/padStepRow.ts (modified)
export interface PadRef { bank: string; pad: number }   // pad 0..15
export type PadStepRow = ReadonlyArray<PadRef | null>;
export function resolvePadRef(banks: readonly PadBank[], ref: PadRef | null): FilledPad | null;
export function maskPadRow(row: PadStepRow, mutedBanks: ReadonlySet<string>): PadStepRow;
```

`setStep(row, step, pad)` takes a `PadRef`. `wrapStep`, `pushTake`, `undoTake` and `emptyPadStepRow` keep their behaviour.

**Starter banks** (`starterBanks.ts`, R7):

```ts
export interface StarterBankInput {
  lanes: readonly { kind: string; greyed: boolean; lengthSeconds: number;
                    rms: number; slices: readonly { start: number; end: number }[] }[];
  phrase: { kind: string; start: number; end: number } | null;
}
export function buildStarterBanks(input: StarterBankInput): { banks: readonly PadBank[]; sceneABank: string | null };
```

`slices` are computed by the App from decoded buffers with `findOnsets` over the stretch (the Phrase_Selection, or the first 10 s), and are 16 equal slices of the stretch while a buffer is undecoded (R7.4). `buildStarterBanks` is a pure function of its input: bank A "Voice phrases" from `voice`, bank B "Band hits" from `band`, bank C "<Instrument> licks" from the instrument with the highest `rms` (ties to the earlier kind name), a Greyed_Lane contributes nothing, and every slice is clamped inside `lengthSeconds`. Pad_Mode: band pads `one-shot`, the longest voice pad `hold`. `buildStarter` gains optional `banks` input fields, returns `banks`, and writes `PadRef` cells into Scene A (the Intro) pointing at bank A when it exists. With no voice bank the cells point at the first bank that exists, and with none they stay empty. `StarterInput` keeps working without the new optional fields, so P45 and `starter.test.ts` need only the cell-type changes.

### Playing the pads (R2, R3)

```ts
// audio/padKeys.ts
export const PAD_KEY_MAP: readonly { pad: number; label: string; kind: "code" | "key"; match: string }[]; // 16 entries
export type PadKeyAction =
  | { type: "play"; pad: number }        // 0..15
  | { type: "bank"; position: number }   // 0..7 for Shift+1..8
  | { type: "ignore" };
export function padKeyAction16(e: {
  key: string; code: string; shiftKey: boolean; repeat: boolean;
  typing: boolean; ctrl: boolean; alt: boolean; meta: boolean; inStepRow: boolean;
}): PadKeyAction;
```

Rules in one place: ignore on `repeat`, `typing`, any of Ctrl, Alt, Meta, and on a digit while `inStepRow` (those digits choose a Pad for the Step, R2.7). `Shift` plus `Digit1..Digit8` returns `bank`, never `play`. Digits without Shift return `play` for pads 0 to 7, and `A S D F J K L ;` (by `key`, upper-cased) return pads 8 to 15. `PadBankPanel` attaches one `keydown` listener only while mounted, so Listen mode (no panel) plays nothing (R2.8).

```ts
// audio/padVoice.ts
export interface PadVoicePlan {
  playbackRate: number;      // 2^(pitch/12)
  gain: number;              // linear, from gainDb
  attackS: number;           // >= 0.003
  releaseS: number;          // >= 0.010
  cutoffHz: number;
  warble: { depthCents: number; wowHz: number; flutterHz: number } | null; // null at 0 %
  mode: PadMode;
  reverse: boolean;
  loop: { crossfadeS: number } | null;   // crossfade <= 0.010
  offsetS: number; durationS: number;     // from the slice; reverse plays end to start
  choke: 1 | 2 | 3 | 4 | null;
}
export function padVoicePlan(slice: PadSlice, s: PadSettings): PadVoicePlan;

export interface VoiceBook { readonly sounding: readonly { id: number; choke: number | null; startedAt: number }[] }
export function hit(book: VoiceBook, v: { id: number; choke: ...; at: number }):
  { book: VoiceBook; release: { id: number; byChoke: boolean }[] };       // cap 16, oldest released
export function release(book: VoiceBook, id: number): VoiceBook;
```

The warble numbers come from `synthParams/sampler.ts` (`warbleDepthCents`, `WOW_HZ`, `FLUTTER_HZ`), which are reused, not copied (R3.5). The voice book releases every sounding voice of the same choke group (any bank) with a ramp of at least 10 ms and the oldest voice when a 17th starts (R2.12, R3.10).

```ts
// engine/padVoices.ts (BaseAudioContext only)
export function startPadVoice(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer,
  plan: PadVoicePlan, at: number): PadVoiceHandle;   // handle.release(at)
// engine/padBuffers.ts
export interface PadBufferCache {
  ensure(banks: readonly PadBank[], rateOf: (lane: string) => number): Promise<void>;
  get(slice: PadSlice, rate: number): AudioBuffer | null;
}
```

Pad buffers are cut from the decoded lane by `copySlices`-style copying, and a Pad on a lane that is locked to a rate other than 1 goes through `renderSlices` at that rate, as phrase pads do today. The cache key is `lane|start|end|rate`. This keeps a migrated pad sounding as before on a locked lane. A hit on a pad whose buffer is still being cut returns `{ ok: false, reason: "rendering" }`, as `playPad` does today. The Sampler's phrase pads (`setPhrase`, `playPad(index)`) stay as they are, so a Sampler Patch source resolves to the same audio (R6.8).

Zero_Crossing_Snap is applied when the slice is written, not at play time, so the slice that is stored is the slice that plays (R27.2). Every pad still gets the attack ramp.

`tableCore.ts` gains, on the Table_API: `setBanks(banks)`, `playPadRef(ref, opts?)` (returns `PadResult`), `padDown(ref)` and `padUp(ref)` for `hold` and `loop`, `previewPad(pad)`, and the existing `getBuffers()` for the Chop_Panel. `padStepPlayer.ts` swaps `padIndexOf(cell)` for `padRefOf(cell)` and its callback `firePad(ref, time)`. Pad hits run on the same Tone Sequence as today (`LOOK_AHEAD` 0.2 s, `SCHEDULER_INTERVAL_MS` 50), so there is no second clock (R27.4).

### Step 2: Chop (R8 to R10)

```ts
// audio/onsets.ts
export interface ChopSlice { start: number; end: number }
export function findOnsets(samples: ArrayLike<number>, sampleRate: number,
  stretch: { start: number; end: number }, max: number): ChopSlice[];
```

Method: a spectral-flux-free energy onset detector, enough for 78 transfers: a 5 ms hop RMS envelope in dB, a positive first difference, an adaptive threshold at the median of the difference plus a multiple of its median absolute deviation, peak picking with a 30 ms minimum gap, then the 16 strongest kept (by flux) and ordered by time. Each onset starts a slice that ends at the next onset (or the stretch end); a slice shorter than 30 ms is merged into its neighbour. Silence, a stretch under 80 ms, an empty buffer and a constant buffer return `[]` and never throw (R9.4). All arithmetic is on finite numbers and the function has no state, so a second call gives the same result.

```ts
// audio/slicing.ts
export const MIN_SLICE_S = 0.030;
export const MAX_SLICES = 16;
export function equalSlices(stretch, n: 8 | 16): ChopSlice[];
export function beatSlices(stretch, beats: readonly number[]): ChopSlice[];   // every 1st, 2nd, 4th or 8th beat, first that gives <= 16
export function addMarker(slices, at): ChopSlice[];
export function removeMarker(slices, index): ChopSlice[];
export function moveMarker(slices, index, to): ChopSlice[];                    // refuses a slice under 30 ms by returning the input
export function snapToZeroCrossings(samples: ArrayLike<number>, sampleRate: number,
  stretch, slices: readonly ChopSlice[], windowS?: number /* 0.005 */): ChopSlice[];
```

`snapToZeroCrossings` moves each boundary to the nearest sample where the signal changes sign (or is exactly zero) within 5 ms, leaves a boundary alone when none exists in range, and then re-checks ordering, the 30 ms floor and the stretch bounds. Any boundary move that would break one of them is dropped, which also makes the function idempotent (a snapped boundary is already on a crossing, so the nearest crossing is itself). Boundaries shared by neighbours move together, so slices stay non-overlapping.

Beats come from the record's tempo map (`beats` markers, one per beat); fewer than 2 markers in the stretch give no slices and the text "No beats in this stretch" (R8.7).

`ChopPanel.tsx` is UI over these functions: Stretch state (lane select, start and end fields, or a drag on a Lane), Chop_Method choice, Slice_Markers as `role="slider"` controls named "Slice marker n at t seconds" (arrows 10 ms, Shift 1 ms, Home and End to the neighbours' limits), "Add marker", "Remove marker", `Insert` and `Delete`, "Preview slice n", the "Snap to zero crossings" toggle (`aria-pressed`), "Fill bank X from n" and "Add as new bank". It reads decoded audio through `getBuffers()` and decodes nothing (R10.8). `fillFrom` implements R10.1 to R10.4: it writes slice 1 to pad n and so on, keeps the settings of a pad it replaces, reports `written`, `leftOut` and `replaced`, and the whole write is one Undo record. A preview creates the audio context on the press only.

### Step 3: Modes and the Program (R11 to R15)

`Mode = "listen" | "play" | "arrange"` lives in `useMode` (React state of the page, not in the Project, R11.6). `ModeBar` is a `role="tablist"` named "Mode" with roving tabindex and arrow keys; each tab is at least 44 px high. A change of Mode moves focus to the tab pressed and changes no Project value and no playback (R11.5). Panel visibility:

| Panel | Listen | Play | Arrange |
|---|---|---|---|
| Transport_Bar | yes | yes | yes |
| Lanes (solo, mute, lock, volume) | yes | yes | no (the visual reference hides them; Lanes stay in Play for dragging selections to pads) |
| Scene_Strip, Dance_Card | no | yes | no (the Program replaces the Dance_Card; the Section_Editor holds its controls) |
| Pad_Bank panel, Chop_Panel, Drum roll with Pad_Step_Row, Synths | no | yes | yes (below the Program) |
| Program, Chord_Row, Transitions_Row, Section_Editor | no | no | yes |

Below 768 px the desk is the four song-builder tabs (Pads, Drum roll, Synths, Dance card) with the Pad_Bank panel and Chop_Panel inside Pads. The Mode_Bar stays one row at 360 px.

**Track plan.**

```ts
// audio/trackPlan.ts
export type TrackId =
  | "original" | "drums"
  | `lane:${string}` | `bank:${string}` | `part:${0 | 1 | 2 | 3}`;
export type BounceTrackId = TrackId | "transitions";

export interface ProgramContext {
  scenes: readonly SceneSlot[];
  banks: readonly PadBank[];
  lanes: readonly { kind: string; greyed: boolean }[];  // the record's spirit Lanes, not "original"
  hasOriginal: boolean;
  key: RecordKey | null;
  tempo: number;
}
export interface TrackRow { id: TrackId; name: string; kind: "spirit" | "original" | "drums" | "bank" | "part" }
export type CellState = "on" | "off" | "empty";

export function tracksOf(ctx: ProgramContext): TrackRow[];   // R12.2 order: lanes, original, drums, banks, parts used by any Scene
export function cellState(ctx: ProgramContext, section: Section, track: TrackId): CellState;
export function setTrackMute(song: Song, index: number, track: TrackId, muted: boolean): Song;

export interface BarPlan {
  drums: Pattern | null;                 // from sectionBarPlan: fill and drumsOff
  mutedParts: ReadonlySet<number>;       // Scene mute plus Section mutes
  mutedBanks: ReadonlySet<string>;
  chord: Chord;
}
export interface LaneSpan {
  kind: string;                          // lane kind, or "original"
  atSeconds: number; endSeconds: number;
  silences: readonly { from: number; to: number }[];   // Drop bar, in song seconds
}
export interface SectionTrackPlan { bars: readonly BarPlan[]; lanes: readonly LaneSpan[] }
export function trackPlan(ctx: ProgramContext, song: Song, sectionIndex: number, startSeconds: number): SectionTrackPlan;
```

`cellState` precedence: a Section mute gives `off`; otherwise a Track the Scene gives nothing to play gives `empty`; otherwise `on`. "Gives nothing" means a Lane that the Scene mutes or excludes by solo (or the record lacks), a drum pattern with no hit, a bank that no Pad_Step_Row cell of the Scene points at, or a part slot with no part. Toggling an `empty` Cell still toggles the Section's mute (R13.7).

Where each Track_Mute is stored (R14.1): `drums` in `overrides.drumsOff`, `part:i` in `overrides.mutedParts` (both unchanged), and `lane:*`, `original` and `bank:*` in the new `overrides.trackMutes`. **`trackMutes` accepts only those three forms.** `drums` and `part:*` there would give one fact two homes, so the validator refuses them as an unknown form for that field (an interpretation of R14.2, recorded under Decisions). `setTrackMute` hides this split from the UI. Entries are unique and sorted ascending, at most 128.

`trackPlan` is built from `sectionBarPlan` (unchanged, so P47 and P49 keep passing) and adds the lane spans, bank mutes, chords and the Drop silences. With no Track_Mutes, chords or transitions it returns what the song-builder rules give (R14.8), and a test compares it to `sectionBarPlan` over generated Songs.

**The Program view** (`Program.tsx`) is a view over the same Song. Columns are Sections (flex proportion to Bars, minimum 64 px), rows are `tracksOf`, the left label column is `position: sticky`, and the card scrolls sideways inside itself (`overflow-x: auto`, `min-width: 0`). A Cell is a `button` with `aria-pressed`, the accessible name "<Track>, section <n>, <Scene label>" plus " silent in this scene" when `empty`, roving tabindex with arrows, Home, End, Page Up and Page Down (R13.5), and a Shift-arrow that moves without toggling. Marks other than colour: a wave for `on`, a flat line for `off`, a dashed outline for `empty` (R12.7). A Greyed_Lane row is the hatched row with no toggle. The header carries the Scene name, the Bar count and the Scene label, cut with an ellipsis and complete in the accessible name. The playhead is an absolutely positioned line inside the grid driven by `beatPosition()` through the existing `PlayheadOverlay` rAF pattern, and it adds no clock (R15.7). A click on the header bar selects a Section and never seeks (R15.6).

The Section_Editor keeps every song-builder control reachable for the selected Section ("Play song", "Stop", "Play from here", "Loop section", "Move up", "Move down", "Remove", the length field, "Options" and the override toggles), so the Dance_Card tests keep their subject. `DanceCard.tsx` is still the Play-mode view of the same functions.

### Step 4: Chords, following, forms (R16 to R18)

```ts
// audio/chords.ts
export type Chord = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "V7";
export const CHORDS: readonly Chord[];
export function chordLabel(chord: Chord, key: RecordKey | null): { name: string; degree: string }; // "Cm" and "i"; "G7" and "V7"
export function chordOffset(chord: Chord, key: RecordKey | null): { steps: number; semitones: number };
export function chordNotes(chord: Chord, key: RecordKey | null): number[];   // pitch classes
export function chordsOf(section: Section): readonly Chord[];                // absent means "1" on every Bar
export function resizeChords(chords: readonly Chord[] | undefined, bars: number): readonly Chord[];
export function shiftNote(pitch: number, chord: Chord, key: RecordKey | null, mode: SnapMode): number;
export function barOfStep(stepInSection: number): number;                     // floor(step / 16)
```

Tables: major key degrees are major, minor, minor, major, major, minor, diminished; natural minor are minor, diminished, major, minor, minor, major, major; `V7` is the dominant seventh on degree 5 in both (R16.8). With no Record_Key, C major is used (R16.9). `Section` gains `chords?: readonly Chord[]` (length equals `bars` when present). `resizeSection` in `songTimeline.ts` fills new Bars with the last Chord (or `1`) and drops removed ones; `moveSection` and duplicate keep the whole Section object.

`shiftNote` in scale mode works on the key's `scaleRows(key)` list (all scale notes 0 to 127, ascending). The note snaps to its row index, the index moves by `steps` (so every note of a Bar moves by the same number of scale steps and octaves are kept by construction), and a result outside the list moves by one octave (7 rows) toward the range. In chromatic mode the note moves by `semitones` and an out-of-range result moves by 12. Chord `1` returns the note unchanged. The live synth Sequence and the bounce both call `shiftNote` with the Section's `chordsOf` and the Bar of the step, and a note that is held across a Bar line where the Chord changes ends at that line with a release of at least 10 ms (`heldUntilBarLine`, R17.5). `synthPlayer.ts` gets the Bar's Chord through a new Table_API call `setChords(chords | null, at)` that `songPlayer` makes at a Section's first Bar through the same boundary callback that applies the Scene (R14.9). `notesAtStep` (shared by both) gains an optional `chordFor(counter)` argument; absent means no shift, so the pre-spec path is unchanged (R17.10).

`SynthPart.followChords?: boolean` is optional in the file (absent means off), shown as a "Follow chords" toggle with `aria-pressed`. The migration turns it on for `upright-bass` parts (R6.7); a new part gets the same default from its Patch's engine. The Melodic_Roll shows notes as written (R17.7).

**Forms** (`forms.ts`):

```ts
export type FormId = "twelve-bar-blues" | "aaba-32" | "verse-chorus";
export const FORMS: Readonly<Record<FormId, readonly { bars: number; chords: readonly Chord[]; scene: "selected" | "next" }[]>>;
export function buildForm(form: FormId, selectedScene: number, scenes: readonly SceneSlot[]): Section[];
```

Chord lists are exactly those of R18.2 to R18.4. The contrasting Section (`aaba-32` B, `verse-chorus` chorus) uses the next non-empty Scene after the selected one when one exists, else the selected Scene. Form writes Chords and Sections only (R18.11). The A/A/B/A names of R18.3 are **not stored** (a Section has no name field; the header shows its Scene's name, R12.6), so the Form's letters appear in the announcement and in the dialog text only (see Decisions). `FormBar.tsx` shows three buttons of at least 44 px, the last applied one `aria-pressed`. A non-empty Song opens a named dialog ("Replace your dance card with this form?": Replace, Add after, Cancel). "Replace" saves the earlier Song as the project-kind entry of the existing Scene Undo (`{ kind: "project", scenes, song }`, as the starter does). "Add after" refuses at 64 Sections or 256 Bars with the song-builder limit message.

### Step 5: Transitions (R19, R20)

Storage: `fill` keeps `overrides.fill` (the Seed), the other three use `overrides.transition: "riser" | "drop" | "tape-stop"`. A Section holds at most one; the validator refuses both together and any other `transition` value (R19.7). `setTransition(song, index, choice)` is the single setter, and it drops the other field. The "Fill on last bar" toggle and the Transitions_Row `fill` choice both call it, with the same Seed rule as song-builder R21.7.

```ts
// audio/transitions.ts
export type TransitionEffect =
  | { kind: "riser"; sectionIndex: number; startSeconds: number; endSeconds: number;
      source: "dust" | "noise"; levelDb: number /* -12 re the Section's loudest Track */;
      gain: readonly Point[]; cutoff: readonly Point[] }
  | { kind: "drop"; sectionIndex: number; startSeconds: number; endSeconds: number;
      keep: `lane:${string}`; rampS: number }
  | { kind: "tape-stop"; sectionIndex: number; startSeconds: number; endSeconds: number;
      delay: Float32Array; fadeS: number };
export interface Point { t: number; v: number }   // t seconds from startSeconds
export function scheduleTransitions(song: Song, scenes: readonly SceneSlot[], tempo: number,
  opts: { hasDust: boolean; voiceLane: string | null }): TransitionEffect[];
export function tapeStopDelayCurve(beatSeconds: number, points: number): Float32Array;
export function noiseSamples(seed: number, length: number): Float32Array;   // mulberry32, no Math.random
```

- **Riser**: the last Bar of the Section (a 1-Bar Section holds a 1-Bar riser, R19.9: the effect length is one Bar, a Section is at least one Bar, so it always fits). Gain rises from 0 to the target level (-12 dB below the Section's loudest Track) and ends with a ramp to 0 of at least 10 ms at the boundary; the low-pass cutoff rises over the same Bar. The loudest Track level is a number the Engine measures once from the lane buffers (`spanPeak`) and multiplies in; the schedule carries only `levelDb`. "At most 12 dB below" is read as: the riser peak is at 12 dB below the Section's loudest Track peak (see Decisions).
- **Drop**: the first Bar of the Section after the boundary. Every Track except the voice Lane is silenced for that Bar with ramps of at least 10 ms and returns at the start of the second Bar (or at the end of a 1-Bar Section). `trackPlan` expresses it as lane `silences` plus plan-level mutes (no drum, pad or synth events in that Bar, held notes end at the boundary with their release). It is offered only with a non-greyed voice Lane and a Section after it (R19.4).
- **Tape stop**: the last beat of the Section. `tapeStopDelayCurve` gives the delay `d(u) = T * (u + (1 - u)^3 / 3 - 1/3)` for `u` in 0 to 1, where `T` is the beat length, which is the integral of `1 - r(u)` for the rate curve `r(u) = (1 - u)^2` (a smooth fall from 1 to 0, with pitch and tempo falling together). It is sampled at 64 points. `T` is at most 1 s (tempo 60 or more), so a `DelayNode` with `maxDelayTime` 1 covers it. The wet path fades to 0 over the final 20 ms (at least 10 ms), and the dry path returns exactly at the boundary, so the next Section starts on time.
- A transition on the last Section is offered for `fill`, `riser` and `tape-stop` and applies to the end of the Song (R19.8). A Song with no transitions returns `[]`, and the Engine builds no node for them (R20.8).

```ts
// engine/trackBus.ts (BaseAudioContext)
export interface TrackBus { input: AudioNode; tapeStop(e: Extract<TransitionEffect, { kind: "tape-stop" }>, origin: number): void }
export function createTrackBus(ctx: BaseAudioContext, dest: AudioNode, opts: { tapeStop: boolean }): TrackBus;
// engine/transitionNodes.ts
export function playRiser(ctx: BaseAudioContext, dest: AudioNode, e: RiserEffect, origin: number,
  source: { buffer: AudioBuffer | null; loudestPeak: number }): void;
```

A bus is a plain `GainNode` when the Song has no tape stop. When it has one, the bus is `input -> dry gain -> out` in parallel with `input -> wet gain -> DelayNode -> out`; the wet and dry gains crossfade over 10 ms at the start of the effect (the delay is 0 there, so the two paths are the same signal) and the wet path fades out at the end. The riser is its own Track, `transitions`, with its own bus.

Live scheduling uses the existing boundary call: `songPlayer` already calls `table.onNextBoundary` once per Bar. At the callback for the Bar that starts a riser (the last Bar of a Section) it builds the riser nodes at the Bar's audio time; at the callback for the last beat's Bar it schedules the tape stop at `atTime + 3 * beat`; at the callback for a Section's first Bar it applies the Drop through the same calls that apply Track_Mutes. `origin` for an effect is the audio time of its Section's start (`atTime - section.atSeconds` at each callback), so effects use the same time base as the Section changes. No timer is added (R27.4).

### Step 6: Polish (R23 to R26)

- **Roll window** (`rollWindow.ts`): `openWindow(notes, mode, isBass)` counts notes per octave base (12 times k, bases 24 to 96, a note at 108 counts in the top window, which is 96 to 108), picks the base with the most notes and the lower base on a tie, and falls back to C2 (base 36) for an `upright-bass` Patch or C4 (base 60) otherwise when there are no notes. It returns `{ low, high }` inside 24 to 108. `MelodicRoll` opens on it when a part is selected or loaded, keeps the user's octave moves until the part is selected again, and shows "n notes above" and "n notes below" as 44 px buttons that jump to the nearest such note. The starter's bass range is MIDI 28 to 55, so it opens on base 24, 36 or 48, never on C4 to B4 (R23.7).
- **Knobs** (`knobScale.ts`, `Knob.tsx`): `knobSpecFromRange(name, range)` derives the unit and scale from the setting's name suffix (`Hz` and `Ms` logarithmic with units "Hz" and "ms"; `Pct`, `Cents`, `Db`, `Sec` linear with their units; a range of integers 0 to 1 is a toggle, not a Knob; anything else is a linear unitless number). The same table serves Patch settings and Pad_Settings. `Knob` is a bakelite disc of at least 48 by 48 px with `role="slider"`, `tabindex="0"`, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-valuetext` ("6.2 kHz"), a vertical pointer drag (Shift for a tenth, `touch-action: none` for touch), the keys of R25.3, and a sibling text field for typed entry (Enter commits, Escape restores, a refusal names the range). The Knob writes the same Patch field the number field wrote, so the Patch validator and its refusals are unchanged (R25.8).
- **Patch cards**: `PatchBrowser.tsx` renders each Patch as a card in a CSS grid (`grid-template-columns: repeat(auto-fill, minmax(...))` from a token, one column at 360 px) under a heading per Engine_Kind, with the engine accent edge and dot, the name, "Factory" or "Yours", "In use" when the open Project uses it, and Audition, Duplicate, Rename and Delete buttons named with the Patch (Rename and Delete absent on a Factory_Preset). Behaviour from song-builder R20.11 to R20.16 is unchanged. Pressing the name selects the Patch.
- **Sticky transport**: a new token `--transport-h` (80 px, the measured height of the bar plus its padding), `scroll-padding-top: calc(var(--transport-h) + var(--space-1))` on the scrolling root, and `padding-bottom: calc(var(--miniplayer-h) + var(--space-1))` on the table. The compact phone transport reads its own height from the same token inside its media query. The check script scrolls in steps of one viewport minus the transport height (R26.4) and the screenshot script takes separate captures instead of a full-page one (R26.6).

### Step 7: Multitrack bounce (R21, R22)

See **Bounce parity and stems** and **Zip writer decision** below.

### Step 8: Browser checks (R30)

`scripts/check-browser.ts` and `scripts/look-v2-shots.ts` are extended as R30.5 to R30.11 list, writing to `.kiro/specs/the-program/checks/`. The song-builder and shop-redesign check folders are never written. The script makes requests only to `localhost:5173`. If the server is not reachable it records that and does not start one.

## Data Models

### Project file, schema version 2

```ts
export interface ProjectFile {
  format: "gramophantom-project";
  schemaVersion: 2;
  recordId: string;
  tempo: number;
  banks: PadBank[];                     // 1..26, unique ids, each 16 pads
  scenes: (Scene | null)[];             // exactly 8; Scene.padSteps: (PadRef | null)[16]
  song: Section[];                      // <= 64 sections, <= 256 bars
  patches: EmbeddedPatch[];
}
export interface Section {
  sceneIndex: number; bars: number;
  chords?: Chord[];                     // length === bars when present
  overrides?: {
    drumsOff?: true; mutedParts?: number[]; fill?: number;     // song-builder, unchanged
    trackMutes?: string[];                                      // "lane:<kind>" | "original" | "bank:<id>", unique, sorted, <= 128
    transition?: "riser" | "drop" | "tape-stop";                // never together with fill
  };
}
export interface SynthPart { /* song-builder fields */ followChords?: boolean }
```

Example fragment:

```json
{"format":"gramophantom-project","schemaVersion":2,"recordId":"columbia-14093-d-down-home-blues","tempo":90,
 "banks":[{"id":"b1","name":"Voice phrases","pads":[
   {"slice":{"lane":"voice","start":18.42,"end":18.91},"label":"voice 18.42 s",
    "settings":{"pitch":0,"gainDb":0,"attackMs":3,"releaseMs":10,"cutoffHz":18000,"warblePct":0,"mode":"hold","reverse":false,"choke":null}},
   null, null]}],
 "scenes":[{"name":"Intro","padSteps":[{"bank":"b1","pad":0},null],"…":"…"}],
 "song":[{"sceneIndex":0,"bars":4,"chords":["1","4","V7","1"],"overrides":{"trackMutes":["lane:band"],"transition":"riser"}}]}
```

Rules that the validator adds (R5.7, R14.2, R16.11, R19.7): version 1 or 2 only (anything else refused, with `schemaVersion` 1 migrated in memory first); every `PadRef` names a bank in `banks` and a pad index 0 to 15; every Pad_Setting is in range and every Pad_Slice passes `validatePadSlice`; `trackMutes` has only string entries of the three forms, no duplicate, at most 128, and a Track_Id that names a missing bank is **ignored** (dropped on load, not refused); `chords` has length `bars` and only the 8 values; `transition` is one of the three; `fill` and `transition` never together. A Project with no `chords`, `trackMutes` or `transition` loads unchanged. `serializeProject` writes `overrides` and `chords` only where present.

**Size.** The largest valid Project is 26 banks of 16 filled pads (each pad about 230 bytes of JSON: lane, two times, label and nine settings, so about 96 KB), 8 Scenes of 4 parts of 4 Bars (about 120 KB from song-builder's own estimate), 64 Sections with 16 chords each in the worst case (a section of 4 Bars has 4 chords; 256 Bars in total hold 256 chords at about 5 bytes each, about 1.3 KB) and 64 `trackMutes` lists at the 128-entry cap (64 by 128 by about 14 bytes, about 115 KB, which is above anything the UI can make but valid). The total is about 350 KB, under the 1 MB cap, and a test builds this Project and checks the size (R5.9).

### Migration, version 1 to 2

```ts
// audio/projectMigrate.ts
export function migrateV1(p: ProjectFileV1, resolveEngine: (patchId: string) => EngineKind | null): ProjectFile;
export function migrateProject(p: ProjectFileV1 | ProjectFile, resolveEngine): ProjectFile;  // v2 returns unchanged
```

1. Walk Scene slots A to H. For each Scene with a Phrase_Selection, in order of first appearance, collect each distinct `(kind, start, end)`.
2. For each distinct phrase `i` build bank `b<i+1>`, named "Bank A", "Bank B" and so on. Its pads 9 to 16 (indexes 8 to 15) hold `sliceSelection(phrase)[j]` as a `PadSlice` with default settings and the label of the Pad_Key (`A S D F J K L ;`), so each slice keeps the key it has today. Pads 1 to 8 are empty (R6.3).
3. If no Scene has a phrase, build one empty "Bank A" (a Project always has at least one bank, and R6.5 points the cells somewhere that plays nothing).
4. Each cell that holds `n` (1 to 8) becomes `{ bank: <the Scene's bank, else the first bank>, pad: 7 + n }`. Empty cells stay empty. A cell outside 1 to 8 was already refused by the v1 validator.
5. Each part's `followChords` is `true` when `resolveEngine(part.patchId) === "upright-bass"` and `false` otherwise. Sections get no `chords` and no `trackMutes`.
6. Everything else (tempo, Song, Scene names, Lane states, Drum rolls, parts, Patches, Section overrides) is copied untouched. The function reads no clock and no random source.

The number of banks is at most 8 (one per Scene), inside the limit of 26 (R6.6). `validateProject` detects the version, validates a v1 file with the existing checks (kept as `validateProjectV1`, with `validateSceneV1` for its cell type), migrates it and returns a v2 Project. `parseProjectText`, the Store's `loadProject` and the import path all go through it, so a loaded Project is always v2 and the next save writes v2 (R6.1). A stored Project that fails either validation is set aside under `gramophantom.setaside.<record id>` with the song-builder notice (R6.11).

The migrated audio is not bit-identical in one respect: a pad's tail fade is 10 ms where it was 3 ms (see Decisions). The migration test compares the described playback (lane, start, end, settings) and the offline event schedule, not samples (R6.10, R6.12).

## Bounce parity and stems

```mermaid
flowchart LR
  P[trackPlan per Section] --> LIVE[songPlayer: boundary callbacks]
  P --> SCHED[scheduleSong: events, lane spans, effects]
  T[scheduleTransitions] --> LIVE
  T --> SCHED
  LIVE --> NODES[Shared node builders on BaseAudioContext]
  SCHED --> NODES
  NODES --> BUS[Track buses]
  BUS -->|full bounce| MASTER[master chain, limiter, final attenuation]
  BUS -->|each stem| ATT[own attenuation only]
```

### What is shared and what differs

| Piece | Pure data | Node builder (shared) | Live timing | Offline timing |
|---|---|---|---|---|
| Pad hit | `PadVoicePlan` from `padVoicePlan` | `startPadVoice` | Tone Sequence callback time | `ScheduledEvent` absolute time |
| Chord shift | `shiftNote`, `heldUntilBarLine` | existing synth voices | Sequence counter and `setChords` | `scheduleSong` pitch and duration fields |
| Drop | lane `silences`, plan mutes | lane gain ramps (10 ms) | boundary callback at Section start | same silences, gain ramps at absolute times |
| Riser | `TransitionEffect` (riser) | `playRiser` | boundary callback of the last Bar | `ScheduledEvent` kind `transition` |
| Tape stop | `TransitionEffect` (tape-stop) | `TrackBus.tapeStop` | boundary callback of the last Bar, `+3 beats` | `ScheduledEvent` kind `tape-stop`, one per affected Track |
| Lane audio | `LaneSpan` | `stretchOrBuffer` voices (as `bounce.ts` does today) | `setMix` with `at` | spans from the schedule |

The risk in any live/offline pair is a number that one path computes itself. The rule is that the Engine never computes a time, a level or a curve that the pure modules could: it receives `TransitionEffect`, `PadVoicePlan`, `BarPlan` and lane spans, plus one measured number (the loudest Track peak, taken by the same `spanPeak` call on both paths).

### The schedule becomes the single event list

`scheduleSong(song, scenes, tempo, ctx?)` takes an optional `ScheduleContext` (`banks`, `key`, `lanes`, `hasDust`, `voiceLane`, `stems`). Without it the function returns what it returned before, so the song-builder tests keep their subject. With it the result holds:

```ts
type ScheduledEvent =
  | { atSeconds; kind: "synth"; partIndex; pitch /* already chord-shifted */; velocity; durationSeconds }
  | { atSeconds; kind: "pad"; bankId: string; padIndex: number /* 0..15 */ }
  | { atSeconds; kind: "drum"; voice }
  | { atSeconds; kind: "lane"; lane: string; endSeconds: number; silences: readonly { from: number; to: number }[] }
  | { atSeconds; kind: "transition"; effect: RiserEffect }
  | { atSeconds; kind: "tape-stop"; track: TrackId; effect: TapeStopEffect };
interface BounceSchedule { events; sections; totalSeconds; leftOut: { bankId: string; hits: number }[] }
```

Lane playback is an event (kind `lane`) so that the Stem_Bounce can partition it like every other Track. Pads whose source Lane is the Reference_Lane are removed from `events` and counted in `leftOut`, in the full bounce and the stems alike (R21.4). The `original` Lane is never an event of a bounce. `bounce.ts` stops calling `audibleKinds` for Songs and reads lane events instead; for a single-Scene bounce it still derives them from the Scene, so its behaviour does not change.

### Full bounce

`bounce.ts` `render` gets two options: `only: BounceTrackId | null` (create only the sources of that Track, null for all) and `chain: boolean`. The full bounce is `{ only: null, chain: true }` and goes through the master chain, `peakGuard` and `writeWav` exactly as now. Each source connects to its Track bus (`createTrackBus`), and the buses connect to the chain input. With no tape stop a bus is one gain node at unity, so the signal is unchanged. The existing parity test keeps its assertions.

### Stem_Bounce

`engine/stemBounce.ts` runs these steps:

1. `bounceTracksOf(schedule, input)` lists the Tracks: each lane kind in `input.stems` (WAV stems the Export_Offer lists, never `original`), `drums`, each `bank:<id>` and `part:<i>` that has at least one event, and `transitions` when a riser exists. A Track with no event and no lane span is **skipped** and named in the dialog and the Live_Region (R21.5). Nothing is rendered for it.
2. Pre-checks, in order: the Song is not empty; no Track's audio is longer than 600 s (the message gives the length and the limit); the US-use confirmation was given; the Provenance_File was fetched (404 refuses and ships nothing).
3. For each Track, in order, create a fresh offline context at 48 kHz mono, render with `{ only: track, chain: false }`, then `peakGuard(samples, -1)` for that file alone (attenuate only, never boost) and `writeWav` with `INAM` naming the Track. The file's gain in dB is kept for the dialog (R21.7).
4. Progress is `(done + part) / tracks` in whole percent, reported at least once a second through the 1-second `suspend` loop that the full bounce uses, with announcements at 0, 25, 50, 75 and 100 and a "Cancel" that aborts the current render, discards finished files and ships nothing (R21.11).
5. If any Track's render throws, nothing ships, no provenance is written, the message names the Track and the reason, and the Project is untouched (R21.13).
6. Delivery: see below. The Provenance_File is the one that `fetchProvenance` returned, written once, byte for byte.

File names are `exportFileName({ artist, title, year, kind }, ".wav")` with `kind` `song-<track>`: `song-voice`, `song-instrument-cornet`, `song-drums`, `song-bank-a` (the bank's letter by position), `song-part-1` (the slot plus one), `song-transitions`. `exportFileName`, `runExport` and `exportRun` are called, not edited (R21.9).

### Why the files add up (the partition property)

- Every event and lane span has exactly one owner: `trackOfEvent` maps drum to `drums`, synth to `part:i`, pad to `bank:<id>`, lane to `lane:<kind>`, riser to `transitions`, and tape-stop to the Track it carries. A tape stop is emitted once for each Track that sounds in that beat, so each stem has its own fall.
- A Track's render contains only its own sources, its bus, and (if it has one) its tape-stop path. The tape-stop path is a time-varying delay, which is linear, so the sum of the delayed stems equals the delay of the sum.
- The full bounce taps the sum of the buses **before** the master chain (`chain: false` variant used by the test), so the comparison is stem sum against full sum, not against the compressor.
- P61 checks the event-level statement (the per-Track lists partition the event list). The sample-level statement (sum within 2^-23 per sample) is an integration test on the stand-in renderer for a fixed Song (R21.8). On a real `OfflineAudioContext` float32 rounding can exceed 2^-23 on a long sum, which is why the bound is checked only on the stand-in, as the requirement says.

### The parity test (R20.5, R20.6, R27.6)

`tests/app/engine/bounce-parity.test.ts` is extended with a fixed Song: one bank with a reverse pad and a choke-group pair, a chord change in a bar with held notes, and a Section of each Transition kind (riser, drop, tape stop, plus a fill). It runs the Song through (a) the bounce path and (b) the live path of the harness, which drives `songPlayer`'s boundary logic and the shared node builders on the same stand-in context, then aligns the master gain by a one-shot linear fit and measures the RMS of the difference. The existing split is kept: content without drums must be below -60 dBFS, and the full mix, with the Tone drums live and the plain Web Audio drums offline, below -50 dBFS, as song-builder's design set it. The no-click test reads the rendered buffer at the start and end of each effect and asserts that no neighbouring-sample jump passes 0.5. The stand-in context gets the node types the new code needs (`DelayNode` with `setValueCurveAtTime`); that is test code only. `scripts/check-browser.ts` also bounces the Check_Record starter in the real browser to 100 percent as a sanity check of the real `OfflineAudioContext` path.

## Zip writer decision

**Recommendation: write a pure, stored-only ZIP writer (`src/app/audio/zip.ts`), about 120 lines, and use it.** R22 makes this conditional on the design adding one.

| Option | Verdict |
|---|---|
| Separate downloads only | Always works, no new code, but 10 or more files means a browser prompt to "allow multiple downloads" and a loose folder of files. It stays as the fallback. |
| A ZIP library (`fflate`, `zip.js`) | MIT, but R29.4 forbids a runtime dependency unless unavoidable. The code to write is small, so it is avoidable. |
| First-party stored-only writer | No dependency, pure, testable by round trip, deterministic (constant DOS time stamp). WAV does not compress usefully, so stored entries cost nothing. |

```ts
export interface ZipEntry { name: string; bytes: Uint8Array }
export type ZipRefusal = "empty-name" | "name-too-long" | "bad-name" | "duplicate-name" | "too-many-entries" | "too-large";
export function crc32(bytes: Uint8Array): number;
export function writeZip(entries: readonly ZipEntry[]): { ok: true; bytes: Uint8Array } | { ok: false; reason: ZipRefusal; name?: string };
```

- Layout: for each entry a local header (signature `0x04034b50`, version 20, flags `0x0800` for UTF-8 names, method 0, DOS time `0x0000` and date `0x0021` for 1980-01-01, CRC-32, equal compressed and uncompressed sizes, name), then the bytes; then the central directory (`0x02014b50`) and the end record (`0x06054b50`). Sizes are known, so there is no data descriptor and no ZIP64.
- CRC-32 uses the `0xEDB88320` table, built once at module load by a loop (no I/O, no clock).
- Refusals (R22.4, R22.5): a name that is empty, over 255 UTF-8 bytes, holds `/`, `\` or `..`, or repeats; more than 65535 entries; a total over 4 GiB (less one byte, as sizes and offsets are 32-bit).
- Memory: a 10-minute mono 24-bit WAV is about 86 MB, so a 12-Track Song could pass 1 GB. The delivery code uses the ZIP only when the total is **512 MiB or less** (`ZIP_SOFT_LIMIT`). Above that it falls back to separate downloads and the dialog says why. Normal Songs (a few minutes, a handful of Tracks) are tens of megabytes.
- Delivery (`bounceDeliver.ts`, extended): the ZIP holds the WAV files and the Provenance_File as entries, named as the files are, and is saved as one download with `exportFileName({ …, kind: "song-stems" }, ".zip")`. Separate downloads save each WAV in order and the provenance once, with the same `save` path as the full bounce.
- The test-only reader (`tests/app/audio/zipReader.ts`) parses the end record, the central directory and each local header, and does not ship (R22.7).

## Look v2, tokens and accessibility

New tokens go into `src/app/styles/tokens.css` first (R28.2), with their contrast pairs added to the existing contrast test:

| Token | Use |
|---|---|
| `--transport-h` | height reserved under the sticky transport; used by `scroll-padding-top` |
| `--program-label-w`, `--program-col-min` | the sticky label column and the 64 px column minimum (in multiples of 8) |
| `--cell-wash-opacity`, `--cell-off-opacity` | opacity of the glow wash layer on `on` and `off` cells |
| `--program-playhead` | the playhead line (resolves to `--amber-hi`) |
| `--knob-disc`, `--knob-pointer` | the bakelite disc gradient and brass pointer (from `--tx-bakelite` and `--amber`) |
| `--card-min-w` | patch card minimum width |

Cell tints use an opacity layer, not a colour function. A cell sets `--track-glow: var(--glow-voice)` (or the Track's token) on itself, and a `::before` layer with `background: var(--track-glow)` and `opacity: var(--cell-wash-opacity)` gives the wash. `lib/trackGlow.ts` (pure, in the purity list) maps a Track to a token name: a Lane to its glow token through `glowToken`, `original` to `--glow-reference`, `drums` to `--amber`, a bank to the glow of its first filled pad's Lane, and a part to its engine's accent (the `--sp-accent` table of the synth panel). Colour never stands alone: every row has its name and kind as text, every cell has a mark.

Component to token map: Mode_Bar (`--surface-1`, `--line-control`, `--amber`, `--amber-ink`, pill radius); Program (`--surface-1`, `--surface-2`, `--line`, `--line-brass`, `--withheld-*` for empty scene and Greyed rows, glow tokens); Chord_Row and Transitions_Row (`--surface-1`, `--line-brass`, dashed `--line-brass` chip for a set Transition); Pad_Bank panel (`--tx-bakelite`, `--amber`, `--glow-voice` edge on a hit, `--withheld-*` for an empty pad); Chop_Panel (`--wave`, `--region`, `--glow-voice` for markers); Knob (`--knob-*`, `--font-label`, `--font-mono`); Patch_Card (`--surface-2`, `--line-brass`, accent edge). Motion uses `--dur-flash`, `--dur-playhead`, `--dur-fade` and `--dur-sheet` only, and under `prefers-reduced-motion: reduce` becomes a fade of at most `--dur-fade` or stops; the playhead keeps its position with no easing.

The a11y scanner `tests/app/a11y/scan.ts` gains rules only: a `role="slider"` must have a name and `aria-valuenow`, `aria-valuemin`, `aria-valuemax`; a `role="tab"` must have `aria-selected`; a grid cell button must have `aria-pressed`. No rule is removed and no dependency is added.

`.kiro/steering/design-language.md` gets a task that adds the motifs (Program grid, chord row, transitions row, pad bank and its tabs, chop panel and slice markers, knob, patch card) with their tokens and the glow token for each Track kind.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Numbering continues from song-builder (highest used: P49) and matches the proposal of requirement 30. Each property is one fast-check test of at least 100 cases in `tests/app/P<N>-<slug>.property.test.ts`, with shared generators in `tests/app/generators.ts`.

### Property 50: Migration is lossless and idempotent

For any valid version 1 Project, the migrated Project passes the v2 validator; for every Scene and every Step, the pad playback it describes (source Lane, start, end and Pad_Settings, resolved through the `PadRef`) equals the playback the version 1 Project describes (`sliceSelection` of the Scene's phrase at the cell's number, default settings); the Song, Scene names, Lane states, Drum rolls, parts (apart from `followChords`), Patches and Section overrides equal the originals; bank count is one per distinct phrase (at most 8, at least 1); and migrating a version 2 Project returns it unchanged.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 29.11**

### Property 51: Bank operations keep their invariants

For any sequence of add, rename, duplicate, delete, restore and reorder operations (including refused ones) on any valid bank list, the bank count stays from 1 to 26, every id is unique, every bank has exactly 16 Pads, every name is 1 to 24 characters after trimming, and a delete followed immediately by its Undo returns a list equal to the one before the delete.

**Validates: Requirements 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15**

### Property 52: Project round-trip and a validator that never throws

For any valid version 2 Project, `validateProject(JSON.parse(serializeProject(p)))` returns a Project equal to `p`; and for any JSON value (valid or not, including versions 1 and 2 with random damage), `validateProject` returns a valid Project or a refusal and never throws. A Project without `chords`, `trackMutes` or `transition` is accepted, and a Section holding both `fill` and `transition` is refused.

**Validates: Requirements 5.7, 5.8, 14.2, 14.3, 16.11, 19.7**

### Property 53: Transient slices are ordered, bounded and deterministic

For any generated buffer (tones, noise bursts, silence, clicks, empty, constant), sample rate and Stretch, `findOnsets` never throws; returns slices ordered by start, non-overlapping (each ends no later than the next starts), inside the Stretch, each at least 30 ms long, at most 16 in number; returns none for silence and for a Stretch under 80 ms; keeps the 16 strongest when more are found; and returns the same result on a second call.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**

### Property 54: Equal, beat, by-hand and zero-crossing slices keep their invariants

For any Stretch of 80 ms or more, `equalSlices` (8 and 16), `beatSlices` and any sequence of marker edits return slices that are ordered, non-overlapping, inside the Stretch, at most 16 in number, and at least 30 ms long where the Stretch allows it; and for any samples and slices, `snapToZeroCrossings` moves no boundary by more than 5 ms, lands every moved boundary on a sample where the signal changes sign or is zero, leaves a boundary with no crossing in range unchanged, keeps the same invariants, and applying it twice gives the result of applying it once.

**Validates: Requirements 9.5, 9.6, 9.7, 8.4, 8.6, 8.10, 8.11**

### Property 55: Starter banks are valid and deterministic

For any set of Lanes (with slice lists, lengths, RMS values and Greyed flags) and any phrase or none, `buildStarterBanks` returns the same result on a second call; every Pad_Slice lies inside its source Lane's length; every bank has 16 Pads with at most 16 filled; a Greyed Lane contributes no bank; bank C comes from the instrument with the highest RMS (ties to the earlier name); and no Bank_Name contains a performer name.

**Validates: Requirements 7.1, 7.2, 7.3, 7.5, 7.7**

### Property 56: Track mutes round-trip and the bounce schedule agrees with the Track plan

For any Song with any valid Track_Mutes, chords and transitions: the Project round-trips; each Section's mutes, chords and transition survive a move and a resize (with the chord fill and drop rules of resize); for every Bar the schedule's synth, pad, drum and lane events equal those the Track plan gives; no event comes from a muted Track; and a Song with no Track_Mutes, chords or transitions has a plan equal to the song-builder `sectionBarPlan`.

**Validates: Requirements 13.9, 14.1, 14.4, 14.5, 14.6, 14.7, 14.8, 14.10, 16.6, 16.7**

### Property 57: Chord shifts keep notes on the scale

For any MIDI note 0 to 127, any Record_Key (or none), any Chord and a part in scale Snap_Mode with the note on the scale, the shifted note is a scale note and is inside 0 to 127; Chord `1` returns the note unchanged; the notes of one Bar all move by the same number of scale steps; and shifting by a Chord and then by the inverse offset returns the note, unless the range rule moved it by an octave.

**Validates: Requirements 17.2, 17.3, 17.4, 17.6, 17.9**

### Property 58: Forms are in key and have the right length

For any Form and any Record_Key (or none), the Form's Bar count is 12 (`twelve-bar-blues`), 32 (`aaba-32`) or 8 (`verse-chorus`); every Chord is one of the 8 values; the pitch classes of every Chord are in the key's scale or in the dominant seventh's notes; every Section is 1 to 64 Bars and refers to an existing Scene; and a Project holding the result passes the validator.

**Validates: Requirements 18.2, 18.3, 18.4, 18.5, 18.10, 18.11**

### Property 59: Transitions stay one per boundary and inside their Sections

For any Song with any valid transitions, each boundary holds at most one Transition; each effect's start and end lie inside its Section (or inside the next Section's first Bar for a Drop) and no effect has a negative length; a Section that holds a `fill` holds no `transition`; and a Song with no Transitions produces no effect events and the same non-transition events as the same Song before this spec (checked against the recorded v1 schedule fixture for the starter).

**Validates: Requirements 19.1, 19.7, 19.9, 20.8**

### Property 60: The roll opens on the busiest octave

For any set of Roll_Notes, any Snap_Mode and either Patch kind, `openWindow` returns a window inside MIDI notes 24 to 108 that holds at least as many notes as any other octave window, takes the lower octave on a tie, gives C2 to B2 for `upright-bass` and C4 to B4 otherwise when there are no notes, and returns the same result on a second call.

**Validates: Requirements 23.1, 23.2, 23.5, 23.6**

### Property 61: The stem partition

For any Song and Project, the union of the per-Track event lists (`partitionEvents`) equals the full bounce's event list, no event is in two Tracks, every Track's list holds only events that belong to that Track, and a Pad whose source is the Reference_Lane appears in no list and is counted in `leftOut`.

**Validates: Requirements 21.4, 21.5, 21.6, 21.15**

### Property 62: The zip round-trip

For any list of unique, valid names and byte arrays, `writeZip` returns an archive whose end record and central directory report the true entry count, sizes and offsets; each stored CRC-32 equals the CRC-32 of the entry; the test-only reader returns each name and its bytes unchanged and in order; and any list with an empty, over-long, path-bearing or repeated name is refused with a reason and no archive.

**Validates: Requirements 22.1, 22.3, 22.4, 22.5, 22.6**

### Property 63: The pad voice plan and choke groups

For any slice, any Pad_Settings in range and any sequence of hits, `padVoicePlan` returns only finite numbers, an attack of at least 3 ms, a release of at least 10 ms, a loop crossfade of at most 10 ms, no warble at 0 percent, and a pitch ratio of `2^(pitch/12)`; and the voice book never holds more than 16 voices (the oldest is released), and after a hit of a Pad in choke group g every earlier sounding Pad of group g (in any bank) is released within 10 ms.

**Validates: Requirements 2.12, 3.3, 3.5, 3.10, 3.15, 3.16**

### Property 64: The knob scale

For any setting range, scale and step, value to position and back returns the value within the setting's step; every key step keeps the value inside the range and moves in the pressed direction, clamped at the ends; `Home` and `End` give the range's ends; and the typed-entry parser never throws for any string and accepts a value only inside the range.

**Validates: Requirements 25.3, 25.5, 25.6, 25.7**

### Reflection on overlap

- **Merged**: the requirement lists of P56 (Track_Mutes, Track plan, chord survival of move and resize) share one Song generator, so they are one property, as are the choke-group and voice-cap rules inside P63 (one hit-sequence generator).
- **Kept apart**: P53 (onsets over audio) and P54 (pure slice arithmetic and snapping) use different generators and have different failure modes. P57 (note shifting) and P58 (Forms) both involve chords but one is note arithmetic and the other is data in a Form.
- **Not properties**: Cell state precedence (a short truth table), the chord name tables (fixed answers), `cellState` and `tracksOf` order, pad key mapping (a table), the tape-stop curve values (checked at the end points and monotonic in a unit test), parity and no-click (render tests), the 1 MB size (one build), the sticky transport, modes, announcements and all UI behaviour. Those are example, component, integration or browser checks.

## Error Handling

| Situation | Behaviour |
|---|---|
| "+ New bank" at 26 banks | Adds nothing; shows and announces "A project holds 26 banks" (R1.7, R10.5). |
| Rename to empty or over 24 characters | Keeps the old name, shows the reason (R1.9). |
| Delete the last bank | Replaced by one empty "Bank A" (R1.12). |
| Undo after a bank delete, then a save in between | Saving removes dangling `PadRef`s (the validator refuses them). The Undo record keeps `{ scene, step, pad }` for each cell removed, so Undo restores them. The edge: a stored Project that was saved between delete and Undo is already clean, and Undo puts the bank and the cells back in memory. |
| Pad hit on an empty pad | No audio; "Pad n is empty" announced at most once per second (R2.2). |
| `Shift` plus a digit with no bank at that position | No change; announces "No bank <letter>" (R2.4). |
| Pad hit while its buffer is being cut | `{ ok: false, reason: "rendering" }`, and the panel shows the busy state as pads do today. |
| Pad filled from a Greyed Lane | Refused: "That spirit didn't come through cleanly" (R4.8). |
| Pad start or end would give under 10 ms or leave the source | Keeps the old value and shows the reason (R3.13). |
| Pad_Step_Row cell naming a missing bank or an empty pad | Plays nothing; shows as empty (R5.3). |
| Chop: no stretch or under 80 ms | "Pick a stretch of a lane first", actions disabled, names unchanged (R8.3). |
| Chop: no beats, no transients | "No beats in this stretch", "No transients found here. Try Equal 8." (R8.7, R8.8). |
| Chop: marker move under 30 ms | Refused, the marker stays (R8.10). |
| Chop write that does not fit | Writes what fits and announces how many were left out (R10.3). |
| Version other than 1 or 2 | Refused with `bad-schema-version` (R5.7). |
| Stored Project fails validation or migration | Set aside under `gramophantom.setaside.<record id>`, start fresh, show the notice (R6.11). |
| `trackMutes` names a missing bank | The entry is ignored on load (R14.2). |
| `trackMutes` holds a bad form, a duplicate, over 128 entries, or `drums`/`part:*` | Project refused as `field-out-of-range`. |
| `chords` of the wrong length or an unknown Chord | Project refused (R16.11). |
| Form on a Song over the limits ("Add after") | Refused with the limit message, nothing changes (R18.7). |
| `drop` chosen without a voice Lane or without a later Section | Shown disabled with "Needs a voice spirit and a section after it" (R19.4). |
| No Record_Key | Chords in C, with "No key known for this record, chords are in C" (R16.9). |
| Stem_Bounce: provenance 404 | Ships nothing; the same refusal message as the full bounce (R21.2). |
| Stem_Bounce: a Track over 10 minutes | Refused before it starts, with the length and the limit (R21.12). |
| Stem_Bounce: a Track fails | Ships nothing, names the Track and the reason, Project unchanged (R21.13). |
| Stem_Bounce: cancelled | Stops within 1 second, discards finished files, ships nothing (R21.11). |
| Stem_Bounce: reference-sourced pads | Silent; the dialog says how many hits were left out and names their banks (R21.4). |
| Stem_Bounce: total over 512 MiB | Separate downloads instead of a ZIP, with a plain reason. |
| Zip refusal (bad or repeated name, too many entries, too large) | No archive; the dialog falls back to separate downloads and logs the reason. |
| Audio context suspended or failing to start | "The audio could not start", Project unchanged (R27.10). |
| Knob typed entry out of range or not a number | Refused, the message names the range, the earlier value stays (R25.5). |
| Patch stored value out of range | Refused by `validatePatch`, never clamped silently (song-builder, unchanged). |
| Dev_Server not reachable for the checks | The task notes say so, no server is started, the task stays open (R30.10). |

## Testing Strategy

**Dual approach.** Unit and component tests cover examples, edge cases and wiring. The fifteen property tests above cover the universal invariants (fast-check, at least 100 cases each, each tagged `Feature: the-program, Property N: <title>`). All property tests of the pure modules live under `tests/app/`, with new generators (`padBank()`, `padRef()`, `projectFileV1()`, `projectFile()` v2, `section()` with chords and overrides, `audioBuffer()` of tones, noise bursts, silence and clicks, `chop()`, `zipEntries()`, `knobSpec()`) added to `tests/app/generators.ts`.

### Test plan

| Area | Type | File |
|---|---|---|
| `padBank`, `padVoice`, `padKeys`, `slicing`, `onsets`, `chords`, `forms`, `trackPlan`, `transitions`, `stemPartition`, `zip`, `knobScale`, `rollWindow`, `projectMigrate`, `starterBanks` | Unit | `tests/app/audio/<module>.test.ts` |
| P50 to P64 | Property | `tests/app/P50-migration-lossless.property.test.ts`, `P51-bank-operations.property.test.ts`, `P52-project-round-trip-v2.property.test.ts`, `P53-onset-slices.property.test.ts`, `P54-slice-invariants.property.test.ts`, `P55-starter-banks.property.test.ts`, `P56-track-mutes-plan.property.test.ts`, `P57-chord-shift.property.test.ts`, `P58-forms.property.test.ts`, `P59-transitions.property.test.ts`, `P60-roll-window.property.test.ts`, `P61-stem-partition.property.test.ts`, `P62-zip-round-trip.property.test.ts`, `P63-pad-voice-plan.property.test.ts`, `P64-knob-scale.property.test.ts` |
| Onset against synthetic clicks | Unit | `tests/app/audio/onsets.test.ts` (clicks at known times found within 10 ms, no real audio, R9.8) |
| v1 fixtures load, migrate and play the same events | Unit | `tests/app/audio/projectMigrate.test.ts` with `tests/app/fixtures/v1-starter-project.json`, `v1-starter-file.json` and `v1-starter-schedule.json`, captured from the song-builder code **before** any edit (task 1) |
| Largest valid Project under 1 MB | Unit | `tests/app/audio/projectSchema.test.ts` (R5.9) |
| Pad voices, riser and tape stop node builders | Unit with the stand-in context | `tests/app/engine/padVoices.test.ts`, `transitionNodes.test.ts`, `trackBus.test.ts` |
| Live and bounce parity, no-click, stems sum | Integration on the stand-in context | `tests/app/engine/bounce-parity.test.ts` (extended), `tests/app/engine/stem-bounce.test.ts` |
| Table additions (`setBanks`, `playPadRef`, `setChords`, no context before a gesture) | Unit with the table-core fakes | `tests/app/engine/tablePads.test.ts` |
| Mode_Bar, Pad_Bank panel, Chop_Panel, Program, Chord_Row, Transitions_Row, Knob, Patch cards, Stem_Bounce dialog | Component plus `tests/app/a11y/scan.ts` | `tests/app/components/*.test.tsx` |
| Melodic_Roll shows a punched cell for the starter's bass | Component | `tests/app/components/MelodicRoll.test.tsx` (R23.7) |
| Token and colour-literal tests, contrast pairs | Existing, extended by the new tokens | `tests/app/styles/*` |
| Purity scan | Existing | `tests/app/audio/purity.test.ts` |
| Browser checks and screenshots | Script | `scripts/check-browser.ts`, `scripts/look-v2-shots.ts` into `.kiro/specs/the-program/checks/` |
| Final | Commands | `npm test`, `npm run typecheck`, `npm run build`, `npm run check:bundle`, `npm run check:licenses` in PowerShell 7 |

### Existing song-builder tests that change

Rule (R5.11): a test is edited only where its subject changes, each edit is listed in the task notes **before** it is made, and every other test stays as it is. The list below comes from a search of `tests/` for the changed types and is to be confirmed by `tsc` and `vitest` at task time. P10, P12, P13, P20, P21 and P22 and their files are not edited. `src/rights/` and `tests/rights/` are not touched.

| Test | Why its subject changes | How it is handled |
|---|---|---|
| `tests/app/generators.ts` | `padSteps` generates numbers 1 to 8; `projectFile()` is version 1 | `padSteps` generates `PadRef` cells from a generated bank id list; `projectFile()` becomes version 2 with `banks`; `projectFileV1()` keeps the old shape for P50 |
| `tests/app/audio/projectSchema.test.ts` | "refuses a different schema version" uses 2; fixtures typed `ProjectFile` | the refused version becomes 3; the version 1 literal in the "old file" test stays version 1 and now asserts the migrated result; `project()` becomes version 2 |
| `tests/app/lib/projectFile.test.ts` | `base()` uses `PROJECT_SCHEMA_VERSION` (now 2); the "bad-schema-version" row uses 2 | `base()` gains `banks`; the row uses 3; a new row checks that version 1 loads |
| P43 and P48 project round-trip tests | use the version 1 generator and type | follow the generator change; assertions unchanged |
| P37 `scene-duplicate-clear` | mutates `padSteps` cells to the number 1 | mutates to a `PadRef`; the property is unchanged |
| P45 `starter-arrangement`, `audio/starter.test.ts`, `components/starter-wiring.test.tsx` | check pad cells as numbers | cell checks use `PadRef`; `buildStarter` still returns the song-builder shape for inputs without the new optional fields |
| `audio/padStepRow.test.ts` | `setStep`, `clearStep` take numbers | take `PadRef`; `wrapStep` and the Take log tests are untouched |
| `components/PadStepRow.test.tsx` | cell name "Pad 3 (D), step 5, on"; `nextPad` cycles 1 to 8 | the name carries the bank letter and Pad_Key letter; `nextPad` cycles the Current_Bank's 16 pads |
| `engine/padStepPlayer.test.ts` | `padIndexOf` takes 1 to 8 | `padRefOf` replaces it; the Sequence tests use `PadRef` rows |
| `engine/recorder.test.ts` | the recorder writes a pad number | writes the Current_Bank `PadRef` |
| `audio/bounceSchedule.test.ts` | pad cell numbers; pad event has `padIndex` 0 to 7 | `PadRef` cells; the event has `bankId` and `padIndex` 0 to 15; the non-pad assertions are untouched |
| `engine/bounce-parity.test.ts` | Scene fixture holds `padSteps = 3` and `5` | rebuilt with a bank; new Song cases added (R27.6); existing thresholds kept |
| `screens/pads.test.ts`, `screens/seance.test.tsx` | assert 8 pads and the keys `A S D F J K L ;` | assert the 16-pad panel and the 16-key map. `PAD_KEYS` from `chop.ts` is still exported, so the import stays valid |
| `components/desk-tabs.test.tsx` | the Pads tab holds the bank panel and Chop_Panel | markup assertions for the Pads tab; the stylesheet assertions are untouched |
| Fixtures typed `ProjectFile` in `components/announcements.test.tsx`, `components/ProjectFileBar.test.tsx`, `a11y/song-builder.test.tsx`, `components/section-options.test.tsx` | literal `schemaVersion: 1` with no `banks` no longer type-checks | `schemaVersion: 2` and `banks: []`; the assertions are untouched |
| `audio/purity.test.ts` | the explicit list of `src/app/lib/` files | `lib/trackGlow.ts` and `lib/programLabels.ts` added (R27.8) |
| `tests/app/a11y/scan.ts` | rules for sliders, tabs and cells | rules added only |

Tests that must **not** change, and are the regression net: P20, P29 (`chop.ts`), `audio/chop.test.ts`, P41, P42, P47, P49 (the Song model and `sectionBarPlan` without the new fields), P35, P38, P39, P44, the synth parameter tests, `engine/pad-render.test.ts` (phrase pads), `engine/table.test.ts`, and the worker and rights tests.

## Build order

The order is the requirements' eight steps. Each step ships on its own, behind passing tests.

1. **Task zero: capture goldens.** Before any edit, record the version 1 starter Project, the Project_File and `scheduleSong` output as fixtures (R6.12). Confirm the existing suite is green.
2. **Step 1, pad banks.** `padBank`, `padVoice`, `padKeys`, schema v2 and migration, `padBuffers`, `padVoices`, `PadBankPanel`, starter banks. The Pad_Step_Row type change and its test edits land here.
3. **Step 2, chop.** `onsets`, `slicing`, `ChopPanel`.
4. **Step 3, modes and the Program.** `useMode`, `ModeBar`, `trackPlan`, `trackMutes`, `Program` and the Section_Editor.
5. **Step 4, chords.** `chords`, `forms`, `followChords`, `ChordRow`, `FormBar`.
6. **Step 5, transitions.** `transitions`, `trackBus`, `transitionNodes`, `TransitionsRow`, the song player's boundary calls.
7. **Step 6, polish.** `rollWindow`, `knobScale` and `Knob`, patch cards, `--transport-h`.
8. **Step 7, multitrack bounce.** `bounceSchedule` events, `bounce.ts` options, `stemBounce`, `zip`, the dialog.
9. **Step 8, checks, design-language update, rights diff, final commands.**

**Scope-cut order if time runs short** (most expendable first): the zip writer (the Stem_Bounce delivers separate downloads, R22.2) then Drop and Tape stop (Riser and Fill remain) then the By-hand chop markers then Form dialogs. Never cut: the pad banks and migration, the Program's cell toggles, the rights guard rails, and the full bounce.

## Decisions and Risks

### Decisions

1. **One Track plan, two players.** The alternative, a second set of rules for the bounce, would repeat the bug class that P49 already guards against. The cost is that `bounce.ts` stops calling `audibleKinds` for Songs and reads lane events.
2. **Tape stop is a per-Track delay, not a rate change.** `Voice.setRate` keeps pitch and `BufferVoice` ignores it. A delay with a growing `delayTime` falls in pitch and tempo for every source, including drums and synths, and it is linear, so stems still sum. The cost is one 1 s `DelayNode` per Track on Songs that use a tape stop, and a small bus layer in `tableCore.ts` for the live path.
3. **Stems are rendered without the master chain.** The compressor is not linear, so stems could not partition the full mix after it. The stems are dry, each attenuated alone to -1 dBFS. The dialog says so, and lists each gain.
4. **Zip: first-party, stored-only, soft-limited to 512 MiB.** Above the limit the dialog falls back to separate downloads.
5. **`trackMutes` holds only `lane:*`, `original` and `bank:*`.** `drums` and `part:*` keep their existing fields. R14.2's "unknown form" is read as "a form that field does not hold".
6. **Default pad release is 10 ms**, the range minimum, where the table's fade today is 3 ms. R3.3 and R3.4 conflict on this point; the range wins, and the 7 ms difference is below audibility. Parity tests compare events, not samples, for migrated pads.
7. **Pad slices on a locked Lane go through the existing stretch render**, keyed by rate, so a migrated project sounds as before. The alternative, raw playback of every slice, changes the sound of any project whose Lane is locked.
8. **Section names are not stored.** R18.3 says the `aaba-32` Sections are "named A, A, B and A", but a Section has no name field and the header shows its Scene's name (R12.6). The letters appear in the announcement and dialog. If the owner wants stored names, an optional `label` (1 to 24 characters) is a small addition to the schema and header; it is not done here.
9. **Riser level.** "At most 12 dB below the Section's loudest Track" is built as exactly 12 dB below that Track's peak, which satisfies both readings. The peak is measured by the Engine with `spanPeak` and is the same call on both paths.
10. **Riser source.** Live uses the dust stem when the record has it, as R20.1 says; the bounce uses it when the Export_Offer lists it as WAV and otherwise noise from `noiseSamples(seed)`. When these differ the dialog says the riser uses noise.
11. **`PadRef` over a flat index.** A cell names a bank and a pad, so a bank can be reordered or deleted without renumbering cells, and deleting a bank leaves dangling cells that become valid again on Undo.
12. **`chop.ts` is not edited.** P20 and P29 stay green and the Sampler's phrase pads keep working. The 16-key map is a new module.

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Routing every live voice through a Track bus touches `tableCore.ts`, the largest file | A mistake changes live sound | Buses are a unity `GainNode` unless the Song has a tape stop, so the default path is unchanged; the existing `table.test.ts` and parity test stay as the net; the change is one connect target per voice kind |
| `DelayNode` tape stop sounds different live and offline | Parity fails | Both paths run the same builder; `setValueCurveAtTime` is spec-defined; the real-browser check bounces a Song with a tape stop |
| The stand-in context in the parity tests cannot evaluate a delay curve | The -60 dBFS comparison is meaningless | The stand-in gets a `DelayNode` model in test code; if that proves unreliable, the parity test compares schedule and node-graph structure and the browser check measures the real render |
| A 12-Track Stem_Bounce uses a lot of memory | Tab crash on a long Song | Tracks render one at a time; each WAV is held as a `Uint8Array` only; ZIP soft limit; the 10-minute Track limit |
| Browsers prompt on multiple downloads | Poor first use | The ZIP is the default for normal Songs; the dialog explains the prompt when separate downloads are used |
| Onset detection on a noisy 78 finds many weak onsets | Chops are poor | The 16 strongest are kept; the user can switch to equal, beat or by-hand; the algorithm and its constants are unit-tested on clicks only, so quality on real records is judged in the browser check by ear and by count |
| Many pad buffers for 26 banks | Memory and render time | Buffers are cut only for banks the Current_Bank, the Scenes' step rows and the Song reference, and the cache is keyed so equal slices are shared |
| Existing tests that this design lists may be incomplete | A test fails late | The list is confirmed by `tsc` and `vitest` at the start of step 1; every further change is listed in the task notes before the edit (R5.11) |
| `scroll-padding-top` does not cover a sticky bar inside a nested scroller | Covered controls | The check script focuses every control by keyboard and measures it (R26.4) |

### Guard rails

| Rule | How the design respects it |
|---|---|
| `src/rights/` and `tests/rights/` unchanged (R29.1) | No module here reads or writes them; the final task shows `git diff` and `git status` for both folders |
| No deploy, no `--remote`, no other-origin request (R29.2) | New code makes no request except the existing same-origin stem and provenance fetches; checks use `localhost:5173` only |
| No commit (R29.3) | Commits are left to the owner |
| No runtime dependency (R29.4) | The zip writer, onset detector and knob maths are first-party; no `package.json` change |
| P10, P12, P13, P20, P21, P22 unchanged (R29.5) | `chop.ts`, `exportSheet.ts`, `fileName.ts`, `tempo.ts` are not edited |
| Cleared, refused and exported unchanged (R29.6) | The Stem_Bounce calls `exportOffer`, `runExport`, `exportFileName` and `fetchProvenance` and edits none |
| PowerShell 7 only (R29.7) | No script uses bash syntax; the check scripts are Node and Playwright |
| Strict TypeScript, no `any` (R29.8) | All interfaces above are typed; refusals are unions |
| Final review (R29.9) | The last task scans added files for slurs, photos, label logos, performer names in bank names and colour literals |
