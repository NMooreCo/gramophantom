# Design Document

## Overview

Four small changes, each in the layer where its logic already lives. Pure logic stays under `src/app/audio/`. Only `src/app/engine/` touches Web Audio. Nothing here uses a colour or a new token, so Look v2 is untouched.

## Architecture

```mermaid
flowchart LR
  A[starterChords.ts: starterSections, pair chords] --> B[starter.ts buildStarter]
  C[transitions.ts: band source, reversed samples] --> D[transitionNodes.ts playRiser]
  C --> E[songPlayer.ts: schedule effects]
  D --> F[tableCore.ts live]
  D --> G[bounce.ts offline]
  H[tableCore.startedAt] --> E
```

## Components and Interfaces

### 1. Whole cycles (`starterChords.ts`, `starter.ts`)

- New `starterSections(form): readonly (readonly [number, number])[]`. `verse-chorus` and `aaba` return the existing `STARTER_SECTIONS` (Pairs of 4 + 4 = 8 Bars, one A phrase). `blues` returns Intro 2, Verse 4, Chorus 8, Break 2, Verse 4, Chorus 8.
- `STARTER_SECTIONS` stays exported and unchanged (it is the verse-chorus and AABA shape).
- `starterChords(song, form)` for `blues` and `aaba` resets its cursor to 0 at every Verse, so every Pair starts at bar 1 of the Run. For `aaba` the Run is the A phrase, and a Pair of 8 Bars ends on its last bar.
- `buildStarter` builds the Song from `starterSections(starterFormOf(input.recordStyle))`.
- Only the Song's Section Bars depend on the form; Scenes, Patches and banks do not.

### 2. Bar 1 transitions (`songPlayer.ts`, `tableCore.ts`)

Cause: `playEffects` runs only in `onBar`, the Bar boundary callback. The table reports the boundary after each Bar, never the transport's own start, so Bar 1 of a Song (or of the Section `playSong` starts from) never reaches `playEffects`. Its plan is applied directly by `playSong`, but its risers and tape stops are not scheduled.

Fix:

- `TableEngine.startedAt(): number | null`: the audio-clock time the transport started (`playAt`) while playing, else null.
- `SongTable` gains optional `startedAt`.
- After `await table.play()`, `playSong` checks that the Song player is still playing and calls `playEffects(fromSection, 0, startedAt)`. If `startedAt()` is null (the audio context did not start) nothing is scheduled.
- `playEffects` is unchanged and still filters by the Bar window, so a later Bar callback does not schedule Bar 1's effect again.
- A fill and a Drop bar in Bar 1 already go through `applyPlan(fromSection, 0)`; a test pins that.

### 3. Parity render (`tests/app/engine/bounce-parity.test.ts`)

A new `renderLiveSong` builds the live path on `StandInContext`: master chain, a tape stage when the Song has tape stops, synth parts into the stage, and `scheduleTransitions` data through the same `playRiser` and `createTapeStage`, with origin 0 as `tableCore.playTransition` does. It is compared with `bounce()` on a Song target. Cases: noise riser, band riser, a riser in Bar 1, a tape stop, a render with transitions left out (must fail the measure), and a render with only Bar 1's effect left out.

### 4. Riser from the band (`transitions.ts`, `transitionNodes.ts`)

Pure data in `transitions.ts`:

```ts
export const BAND_HIGHPASS = { from: 200, to: 2400 } as const;
export interface BandRiser { lane: string; windowStart: number; windowEnd: number | null; offsetSeconds: number }
export interface BandOption { lane: string; phrase(sectionIndex: number): { start: number; end: number } | null }
// riser effect gains: band: BandRiser | null
export function bandReadEnd(band: BandRiser, stemSeconds: number): number;
export function reversedBandSamples(channels: readonly Float32Array[], sampleRate: number, band: BandRiser, lengthSeconds: number): Float32Array;
```

- `scheduleTransitions(song, tempo, { voiceLane, band? })`. With `band` and the Section's phrase, each riser carries `band`: the window of the Scene's phrase (or the whole stem), and `offsetSeconds`, the riser's start measured from the Section start.
- `bandReadEnd`: with window length L, `p = start + (offset mod L)`; when that is the window start, `p = end`. This is where the Bar before the riser ends in the stem.
- `reversedBandSamples`: output sample `j` reads the stem at `p - (j + 1) / sampleRate`, wrapped into the window, mono-mixed. Deterministic, no clock, no random.
- `playRiser(ctx, dest, effect, origin, loudestPeak, bandBuffer?)`: when `effect.band` and `bandBuffer` are present, it plays the reversed samples through a high-pass filter ramping `BAND_HIGHPASS.from` to `.to`, with the same gain curve and peak as noise; otherwise the existing noise path.
- Callers: `bounce.ts` passes `input.stems.get("band")` and a `band` option when the stem exists; `tableCore.playTransition` passes the `band` lane's decoded buffer; `SeanceTable` passes `band` to the song player when the record has a non-withheld band lane.

## Data Models

The riser effect gains one field, `band: BandRiser | null`. Nothing is stored in a Project: transitions stay `overrides.transition`. No migration.

## Correctness Properties

### Property 1: Pairs start at bar 1 and whole cycles (P68)

For every Starter_Form and every starter input, each Verse Section directly followed by a Chorus Section has chords that begin at bar 1 of the Run, and the Pair's Bars are 12 for `blues` (ending on the V7 of bar 12) and a multiple of 8 for `aaba`, equal to today's 4 + 4 for `verse-chorus`.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5**

### Property 2: Band source is inside the window (P69)

For any riser with a band source and any stem length, `bandReadEnd` lies inside the window, `reversedBandSamples` has the requested length, every output sample equals a stem sample (before mono mix), and a repeat call gives equal samples.

**Validates: Requirements 4.3, 4.6, 4.9**

### Property 3: Risers pick their source by the stem (P70)

For any Song, `scheduleTransitions` with a band option gives every riser a `band` source and without it gives none, and apart from `band` the two schedules are equal.

**Validates: Requirements 4.1, 4.2**

## Error Handling

- No band buffer at play time: noise riser.
- A band window of zero length or a stem of zero length: noise riser.
- `startedAt()` null or the Song stopped before `play()` returned: no effect is scheduled.

## Testing Strategy

- P68 to P70 with fast-check, explicit timeouts on the slow ones.
- Example tests: `songPlayer-transitions` gains Bar 1 cases (riser, tape stop, from a later Section, no effect when not started, no double schedule); `transitionNodes.test.ts` gains the band swell; `starter.test.ts` gains blues shape cases.
- The parity test as above.
- The first-visit Check_Script expects the exact blues chord row, section by section, and saves screenshots at 1280, 768 and 360 px into `checks/`.
