# Design Document

## Overview

This feature adds an Intro and an Ending to the Active_Song: a bounded, pure plan (`songEnds.ts`) that the Song_Player and the Bounce both read, so a producer hears on the table exactly what lands in the file. Nothing about a Song that has no Intro and no Ending (the Default_Ends) may change: every existing schedule, bounce and byte of the Frozen_Reference stays exactly as it is today.

The design keeps the existing "pure plan in, impure player reads it" shape the codebase already uses for `songTimeline.ts`/`songPlayer.ts` and `transitions.ts`/`tableCore.ts` + `bounce.ts`. `songEnds.ts` joins that family: it knows nothing about Tone, AudioContext or the Worker; it is read the same way by the live table and by the offline render.

The hardest correctness problem is the Ritardando: the live table advances through real time, one Bar boundary at a time, and currently derives every Bar's length from one number, the Song tempo (`240 / tempo`). The Ritardando needs the last few Bars to run at a continuously changing tempo, and both the live player and the bounce must compute that changing tempo, and every event's time inside it, from the *same* function, so that a riser inside the Ritardando_Bars (R3.8), a Hold that follows it (R2.8), and the stem files (R10) all agree to the microsecond that matters (well under a sample at 48 kHz). The design solves this with one pure "song-seconds-to-wall-seconds" warp function derived from the `Tempo_Curve`, used by `scheduleSong`, by the live player's boundary timer and by `bounce.ts`'s event scheduling — never by writing to `tableCore`'s own `tempo` field, which stays the single source the display reads (R3.5, R3.6).

## Architecture

```mermaid
flowchart LR
    subgraph Pure["src/app/audio (pure, the Ends_Module)"]
        SE[songEnds.ts<br/>planEnds, Ends types]
        ST[songTimeline.ts<br/>Song, Section — unchanged]
        BS[bounceSchedule.ts<br/>scheduleSong — reads a warp fn]
        TR[transitions.ts<br/>scheduleTransitions — reads a warp fn]
    end
    subgraph Live["src/app/engine (impure)"]
        SP[songPlayer.ts<br/>createSongPlayer]
        TC[tableCore.ts<br/>bar/tempo clock]
    end
    subgraph Offline["src/app/engine (impure, offline)"]
        BO[bounce.ts<br/>bounce, renderBuffer]
        SB[stemBounce.ts]
    end
    subgraph UI["src/app/screens/SeanceTable (lazy chunk)"]
        EC[EndsControls.tsx]
        PG[Program.tsx<br/>Intro / Ending cells]
    end

    SE --> SP
    SE --> BO
    SE --> SB
    ST --> SE
    SE -.warp fn.-> BS
    SE -.warp fn.-> TR
    BS --> BO
    TR --> SP
    TR --> BO
    SP --> TC
    EC --> SE
    EC --> PG
    PG --> SP
```

`songEnds.ts` depends only on `songTimeline.ts`, `grid.ts`, `chords.ts`, `scale.ts`, `rollNotes.ts` and `drumFill`-style pure helpers already in `src/app/audio/`. It imports nothing from `src/rights/`, nothing from `src/app/engine/` and nothing from React (R1.6, R15.5, R17.1).

## Components and Interfaces

### 1. The Ends model (`src/app/audio/songEnds.ts`, pure, new — the Ends_Module's core)

```typescript
export type CountInSound = "sticks" | "woodblock" | "roll";
export type HoldEnd = "cymbal" | "roll";

export type Intro =
  | { kind: "none" }
  | { kind: "count-in"; bars: 1 | 2; sound: CountInSound }
  | { kind: "pickup"; beats: 1 | 2 | 3 }
  | { kind: "fade-in"; bars: 1 | 2 | 3 | 4 };

export type Ending =
  | { kind: "none" }
  | { kind: "hold"; beats: 1 | 2 | 3 | 4; end: HoldEnd }
  | { kind: "ritardando"; bars: 1 | 2 | 3 | 4; endPercent: number } // 50..95
  | { kind: "hold-ritardando"; beats: 1 | 2 | 3 | 4; end: HoldEnd; bars: 1 | 2 | 3 | 4; endPercent: number }
  | { kind: "fade"; bars: 2 | 3 | 4 | 5 | 6 | 7 | 8 }
  | { kind: "cold" };

export const DEFAULT_ENDS: { intro: Intro; ending: Ending } = { intro: { kind: "none" }, ending: { kind: "none" } };

export interface Ends { intro: Intro; ending: Ending }

/** One point of the master Gain_Curve, or of the Tempo_Curve: seconds (song-timeline time) -> value. */
export interface Curve { readonly points: readonly { readonly t: number; readonly v: number }[] }

export type EndsEvent =
  | { readonly kind: "count-in-tick"; readonly atSeconds: number; readonly accent: boolean; readonly sound: CountInSound }
  | { readonly kind: "pickup-note"; readonly atSeconds: number; readonly durationSeconds: number; readonly pitch: number; readonly velocity: number }
  | { readonly kind: "hold-chord"; readonly atSeconds: number; readonly durationSeconds: number; readonly pitches: readonly number[]; readonly velocity: number }
  | { readonly kind: "hold-end"; readonly atSeconds: number; readonly end: HoldEnd; readonly pitches: readonly number[] }
  | { readonly kind: "band-hit"; readonly atSeconds: number; readonly pitches: readonly number[] };

export interface EndsPlan {
  readonly leadTimeSeconds: number;
  readonly tailTimeSeconds: number;
  /** Song-timeline seconds (0 at Bar 1 of Section 1) -> wall seconds from the start of the Lead_Time. Monotonic, continuous. */
  readonly warp: (songSeconds: number) => number;
  /** Inverse of `warp`, for the player's boundary clock. */
  readonly unwarp: (wallSeconds: number) => number;
  readonly gain: Curve;
  readonly events: readonly EndsEvent[];
  readonly totalSeconds: number;
}

export function planEnds(
  song: Song,
  tempo: number,
  ends: Ends,
  melody: { part: SynthPart; partIndex: number } | null,
  key: RecordKey | null,
): EndsPlan;
```

* `planEnds` is a pure function (R1.6): no `Date`, no `Math.random`, no I/O. Everything it needs (the Song, the tempo, the Ends, the Melody_Part and the key) is passed in; it reads nothing else.
* Requirement 1.4/1.5 (refuse out-of-range, but clamp a span to the Song's own Bars) is enforced by the *caller that builds an `Ends` value* (the controls and the Project validator), not by `planEnds`: by the time `planEnds` runs, an `Ends` value is already known-valid by its type, and `planEnds` only clamps a chosen Ritardando/Fade/Fade-in span down to `totalBars(song)` when the Song is shorter (R1.5). This keeps `planEnds` total (never throws, never returns a refusal) — the type system does the range enforcement the requirements ask for, and a malformed stored value is caught once, at load (Requirement 12), not on every read.
* `melodyPartIndex`-style selection (today duplicated as a local function in `variation.ts`) is lifted to one exported `melodyPartIndex(parts)` in `scale.ts`-adjacent `starter.ts`-adjacent location — concretely, it moves to `src/app/audio/sceneModel.ts` as `melodyPartIndex(parts: readonly SynthPart[]): number`, and `variation.ts` is updated to import it instead of keeping its own private copy. `songEnds.ts` uses the same exported function to find Section 1's Melody_Part for the Pickup (R7.2) and the last Section's Melody_Part for the Hold/Band_Hit's Synth_Parts (every Synth_Part of the last Scene sounds the held/struck Chord together, per R2.3/R5.1 — "the Song's Synth_Parts", plural — while only the single `melodyPartIndex` match supplies the Pickup's melodic line, per R7.2).

### 2. The warp function (inside `songEnds.ts`)

The Tempo_Curve only departs from a constant Song tempo inside the last `Ritardando_Bars` of a `ritardando` or `hold-ritardando` Ending. `planEnds` builds:

```typescript
function buildWarp(song: Song, tempo: number, ritardando: { bars: number; endPercent: number } | null): {
  warp: (songSeconds: number) => number;
  unwarp: (wallSeconds: number) => number;
  tempoCurveSeconds: number; // wall-clock length of the Ritardando_Bars, for Requirement 9.2
}
```

Outside the Ritardando span, `warp` is the identity scaled by 1 (song seconds *are* wall seconds, because the function's domain is already "seconds at the Song tempo" for everything before the Ritardando). Inside the span, the instantaneous tempo follows a curve `bpm(u)` for `u` in `[0, 1]` (fraction of the way through the Ritardando_Bars):

* `bpm(0) = tempo`, `bpm(1) = tempo * endPercent / 100` (R3.2).
* The curve is **linear in `bpm` over beat position**, i.e. tempo is a straight ramp from the start value to the end value across the beats of the Ritardando_Bars. A linear ramp is trivially non-increasing (R3.3's first half) and its beat-to-beat change is *exactly* the mean change per beat for every pair of consecutive beats (satisfying "not more than twice the mean" with headroom), which is the simplest curve that meets every acceptance criterion and is the natural reading of "smooth slowing" for a fermata-less ritardando. Because tempo is linear in beat position, wall time is the integral of `60 / bpm(beat)` over beats — a closed form (log of a linear function), computed once per call, not by numerically stepping; this keeps `warp`/`unwarp` cheap enough to call once per audio event in the bounce and once per scheduler tick live.
* `unwarp` is `warp`'s algebraic inverse on the same piece (closed form on the linear-tempo segment; identity shift elsewhere), so the live player's "what wall time is Bar boundary B at" and the bounce's "what song second does this riser start at" always agree (R9.1).
* When `Ritardando_Bars` is longer than the Song's own Bars, it is clamped to `totalBars(song)` first (R1.5) — the whole Song (minus any Lead_Time) rides the curve.

This single `warp`/`unwarp` pair is Requirement 3.4's "one function used for every Track": `bounceSchedule.scheduleSong` and `transitions.scheduleTransitions` both gain an optional `warp` parameter (default: the identity, so every existing caller is untouched — see "Nothing changes by default" below) and multiply every event's raw "at the Song's constant tempo" time through it before returning. `songPlayer.ts`'s boundary scheduling (today `240 / tempo` per Bar) is given the same `warp`, driving its Bar-boundary timer off `unwarp` so that live Bar callbacks land at the curve's real wall time without ever touching `tableCore`'s displayed `tempo` (R3.5, R3.6, R3.7 — the curve is never clamped to the 60–180 control range because it is not read through the control at all).

### 3. Events as sound: who plays them

`EndsEvent` values are abstract (pitches, times, a sound name) so the *same* list drives both the live graph and the bounce graph, exactly as `ScheduledEvent` from `bounceSchedule.ts` already does for the Song body. Two small adapters turn an `EndsEvent` into real nodes, reusing existing builders — no new synthesis primitive is added (R15.1):

* **Count-in ticks** (`sticks`/`woodblock`/`roll`) reuse the existing offline/live drum kit's closed-hat and clap voices (`createOfflineDrumKit`/`createDrumKit`) at fixed pitches/filters chosen per `CountInSound`, exactly as `offlineDrums.ts`'s `hit()` already works, so there is zero new DSP: `sticks` is the closed-hat voice, `woodblock` is the clap voice without the triple offset (one hit), `roll` is the open-hat voice choked quickly. Accent (beat 1 of each Bar) raises velocity/gain the same way `withDrums` already differentiates kick velocity in `starter.ts`'s drum tables — a gain offset, not a new sample.
* **Pickup notes**, the **held Chord**, the **roll Hold_End** and the **Band_Hit's Chord** reuse `createSynthPart`/`noteOn`/`noteOff` exactly as `bounce.ts` and `synthPlayer.ts` already drive Scene parts — `songEnds.ts` never builds a voice itself, it only emits `{ pitch, velocity, atSeconds, durationSeconds }`, and the player/bounce call the same `SynthPart.noteOn`/`noteOff` they call for ordinary notes.
* **The cymbal Hold_End** and the **Band_Hit's kit hit** reuse the drum kit's open-hat (cymbal timbre) voice the same way.

This is why `songEnds.ts` needs a `SynthPart`-shaped melody lookup (for pitches) but never an `AudioContext`: it hands back *data*, and `songPlayer.ts` / `bounce.ts` are the only two places (R9.1) that turn `EndsEvent`s into `noteOn`/`hit` calls — one small `playEndsEvents(events, deps)` helper, parameterised over `{ noteOn, noteOff, hitDrum }`, shared by both call sites so the mapping from event to sound is written once, not twice.

### 4. `songPlayer.ts` — Lead_Time, Tail_Time and the Tempo_Curve live

`createSongPlayer` gains a dependency `getEnds(): Ends` and an injected `getMelody(): { part: SynthPart; partIndex: number } | null` (read from the live table's current Scene 1 / last Scene synth parts, mirroring how `getScenes()` already works), plus `tempo(): number`. `planEnds` is called once per `playSong()` call (R9.9: `playSong(fromSection)` with `fromSection !== 0` plans with `intro: { kind: "none" }` — R1.7/R1.9's "treat as none" is a pre-pass before `planEnds`, not a `planEnds` branch, since `planEnds` is pure over its literal `Ends` argument) and once again when whole-Song playback is about to hit the end of the last Bar (so the Ending's plan is built from the state at that moment — the Ends do not change mid-Song today, so in practice this is the same plan object, cached).

* `playSong(0)` plays the Lead_Time's `EndsEvent`s first (count-in ticks / pickup notes), silencing every Section Track until the Lead_Time ends (R6.4, R7.7 — implemented by not calling `applySection`/`applyPlan` until the Lead_Time's `onNextBoundary`-driven callback reaches song-second 0).
* `playSong(fromSection)` with `fromSection > 0`, and the Loop-section path (`setLoopSection`), both call `planEnds` with `Default_Ends`-shaped input in effect (R9.8, R9.9) — concretely, `songPlayer.ts` passes `ends: DEFAULT_ENDS` to `planEnds` on those paths, which collapses `warp` to the identity and `events` to `[]`, so behaviour is unchanged on every path except "play from the top, with the Ends set".
* When whole-Song `advance()` reports `{ type: "end" }`, the player — instead of stopping immediately as it does today — checks the cached plan's `tailTimeSeconds`. If it is 0 (Default_Ends, or `cold`/`hold`/`hold-ritardando` already folded their tail in as part of a Ritardando that just finished — see note below), it stops exactly as today. If it is greater than 0, it plays the Tail_Time's events, then calls `table.stop()` after `tailTimeSeconds` (R9.10). `advance()` itself (`songPlayer.ts`'s pure state machine) is unchanged; only the caller's reaction to `{ type: "end" }` gains a branch.
* Stopping during the Lead_Time or the Tail_Time (`stopSong()`) clears every pending `EndsEvent` node at once (R9.11): the shared `playEndsEvents` helper returns a `cancel()` the same shape as `table.setDrumsOverride?.(null, atTime)` already uses for a mid-flight override, reusing `SynthPart.releaseAll` and `DrumKit`'s own node lifetimes (sources already scheduled with `start`/`stop` just get an earlier `stop()` call).
* While the Ritardando_Bars play, `songPlayer.ts`'s own Bar-boundary subscription (`table.onNextBoundary`) is unaffected in its *API* — `tableCore.ts`'s scheduler still fires boundaries off the real `tempo` field — but `songPlayer.ts` now additionally derives *sub-bar* beat times for transitions and fills inside the Ritardando_Bars through `unwarp`, matching `scheduleTransitions`'s own use of `warp` in the bounce, so a Riser or Tape stop placed in the last Bars (R3.8) lands on the curve's beats live, not the display tempo's beats. This is the one place the design asks `tableCore.ts` for a new, narrow capability: `TableEngine` gains an optional `setBarWarp(unwarp: ((s: number) => number) | null): void` that only `songPlayer.ts` calls, which retimes the *next* scheduled Bar boundary through `unwarp` without touching `tempo` or `transport.bpm`. When `unwarp` is `null` (Default_Ends, or outside the Ritardando_Bars), `tableCore.ts`'s existing `240 / tempo` boundary math is used verbatim — this is the mechanism that keeps "today's schedule" byte-identical (R11.5): the new code path is simply never reached when the Ends are Default_Ends.

### 5. `bounce.ts` / `bounceSchedule.ts` / `stemBounce.ts` — the same plan, offline

* `BounceInput` gains two optional fields: `ends?: Ends` (absent = `DEFAULT_ENDS`, preserving every existing caller and every existing test that builds a `BounceInput` literal without touching `ends`) and nothing else — the Melody_Part and key are already on `BounceInput` (`scenes`, `key`) so `planEnds` is called inside `bounce.ts`/`stemBounce.ts` from data already present, needing no new input shape.
* `scheduleFor(input)` calls `planEnds` once, then passes the resulting `warp` into `scheduleSong`/`scheduleTransitions` (both gain the optional `warp` parameter described above) and offsets every event's `atSeconds` by `leadTimeSeconds`. The render's total length becomes `leadTimeSeconds + warp(songTotalSeconds) + tailTimeSeconds`, matching Requirement 9.2 exactly, and `Math.ceil(totalLength * BOUNCE_SAMPLE_RATE)` is the context length (R9.3) — `renderBuffer`'s existing `Math.ceil(seconds * BOUNCE_SAMPLE_RATE)` line is changed from `schedule.totalSeconds` to the Ends-aware total.
* `bounceLimit` is called with that same Ends-aware total (R9.4), so the existing "+Room tail" addition in `bounce()` becomes "+Room tail +Lead_Time +Tail_Time" — the two are simply additive seconds on the same check.
* The Gain_Curve is applied once, as a `GainNode` automation on the master chain's input (between `master.input` and wherever sources already connect) — a single new node in `renderBuffer`, present only when the Gain_Curve is not constantly 1 (R11.1: Default_Ends never builds this node, so the signal graph for the default path is unchanged, not merely "produces the same samples"). `wavOf`/`wavOfChannels`, `peakGuard` and the INFO fields are untouched.
* `stemBounce.ts` reuses the identical `warp`/`gain`/`events` from one `planEnds` call (R10.1) but — per R10.3/R4.5 — never connects the Gain_Curve node when rendering a Track (`RenderOptions.chain === false` already distinguishes "through the master chain" from "the plain sum" for exactly this purpose: the Gain_Curve node is built only when `opts.chain` is true, alongside the master chain itself). Every stem file still renders the full `leadTimeSeconds + warp(...) + tailTimeSeconds` length (R10.2) because `renderBuffer`'s context length depends only on the schedule, not on `opts.chain`. `silentReasonOf`'s existing "every strip of this Track is silent" logic is extended with one rule (R10.6): a Track that sounds only because of an `EndsEvent` (count-in ticks into `drums`, the held Chord into a `part:<n>` or the whole-band Hold roll) is never folded into the Default_Ends skip computation, because `leftOutPads`/`bounceTracksOf`'s notion of "does this Track play anything" already asks the schedule, and the Ends events are appended to that same schedule before `bounceTracksOf` runs — a Track with an Ends_Event present is never skipped by that pre-existing check, so R10.6 is a corollary of event placement (§6 below), not new skip logic.

### 6. Where each Ends_Event's sound lands, for the Stem_Bounce (Requirement 10.5)

`EndsEvent`s are not a new Bounce_Track; each is folded into the existing stem partition that `stemPartition.ts`'s `bounceTracksOf` already computes, by kind:

| EndsEvent | Lands in file |
|---|---|
| `count-in-tick` | `drums` |
| `hold-end` with `end: "cymbal"` | `drums` |
| `band-hit` (its kit hit) | `drums` |
| `pickup-note` | `part:<melodyPartIndex>` of Section 1's Scene |
| `hold-chord` | every `part:<i>` of the last Section's Scene that has a part (R2.3: struck "on the Song's Synth_Parts", plural) |
| `hold-end` with `end: "roll"` | same `part:<i>` set as `hold-chord` |
| `band-hit` (its Chord) | same `part:<i>` set as `hold-chord` |

`renderBuffer`'s event loop (the `for (const ev of schedule.events)` block) already dispatches by `ev.kind` to `kit.hit`, `resolvePadRef`+pad voice, or `synth.noteOn`/`noteOff` per `partIndex`; `EndsEvent`s are concatenated into the same `schedule.events` array (as `ScheduledEvent`-compatible shapes — a `drum` event for drum-kit Ends_Events, a `synth` event with `partIndex` for synth Ends_Events) before that loop runs, so no new branch is needed in the per-event dispatch, only in event *construction* (`scheduleFor`). The per-Track render (`stemBounce.ts`, `RenderOptions.only`) already filters by exactly this `partIndex`/`"drums"` identity via `wants(track)`, so an Ends_Event automatically lands in the right stem file with no change to `wants`.

### 7. The Project schema (`projectSchema.ts`) — version 5

* `PROJECT_SCHEMA_VERSION` becomes `5`. `ProjectFile` (today the version-4 alias) becomes `ProjectFileV4` (an `Omit<..., "schemaVersion"> & { schemaVersion: 4 }`, mirroring the existing V1→V2→V3 pattern exactly), and the new `ProjectFile` is `Omit<ProjectFileV4, "schemaVersion"> & { schemaVersion: 5; intro: Intro; ending: Ending }`.
* `validateProject`'s version check (`if (version !== 2 && version !== 3 && version !== 4)`) gains `&& version !== 5`; a new branch validates `intro`/`ending` only when `version === 5` (every field checked for a known `kind`, integer parameters in range, the enumerated `CountInSound`/`HoldEnd` strings — same shape as `validateMix`'s existing per-field range checks) and refuses with `field-out-of-range` on any violation (R12.5), leaving `validateProject`'s existing early-return style untouched. Versions 1–4 migrate by literally setting `intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending` in the returned object (R12.4) — one field addition at the same place `mix: DEFAULT_MIX` was added for the version-3→4 step, so the diff this spec makes to `validateProject` is the same shape as the diff mixing-desk already made.
* `serializeProject` gains `intro: project.intro, ending: project.ending` in its fixed-order object literal (R12.6 round trip is automatic once both directions carry the two fields through unchanged — no reordering of existing keys, so a Default_Ends project's serialized bytes differ from today's only by the two added keys, never by a changed byte elsewhere).
* `initialProject` (`projectState.ts`) adds `intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending` (R11 family: every fresh Project starts at Default_Ends, so nothing about a brand-new Song changes audibly).
* `MAX_PROJECT_BYTES` (1 MiB) is unaffected: the two new fields are at most a few dozen bytes (R12.8) — no change to the constant, just a note that the largest `Ends` literal (`hold-ritardando` with every optional field) is well inside budget.

### 8. `starter.ts` / `starterTake.ts` — Takes choose Ends

* `StarterInput` is unchanged (it already carries `take`). `Starter` gains two optional fields, `intro?: Intro` and `ending?: Ending`, present only for `take >= 2` (R14.1: Take 1's `Starter` literally has no `intro`/`ending` key, so `JSON.stringify` output is unchanged — this is why the fields are optional rather than always-present-with-a-default, matching the existing pattern where `StarterInput.take` absent/1/invalid takes the "no plan" branch of `takePlan`).
* `TakePlan` (in `starterTake.ts`) gains `endsEndingPool: readonly Ending[]`, `endsIntroPool: readonly Intro[]` derived once per `(form, hasMelody)` pair as **pure static tables** (R14.4–R14.7), and the plan's own `walkIndex`-style deterministic pick (reusing the existing `pick(rng, list)` helper already in `starterTake.ts`) draws one `Ending` and one `Intro` from those pools using the **same `rng`**, drawn at the **same point in the existing draw order** that `buildStarter` already uses for every other Take-only choice (after `fills`, so no earlier draw — `lead`, `melodyId`, `bassId`, `padPicks`, `drumVariant`, `noteSeed`, `fills` — shifts by even one call; R14.2). `walkIndex`'s existing coprime-step walk (already proven in P90/P91 to spread Takes 2–9 across a table) is reused for the Ending/Intro pools exactly as it is for the layout table, which is what gives R14.10 ("at least 2 different Endings and at least 2 different Intros across Takes 2 to 9") for free from the existing walk-distinctness property, *given* each pool has at least 2 entries — true by construction (each form's Ending pool lists 3 kinds per R14.4–R14.6, the Intro pool 3 or 4 per R14.7).
* R14.9 ("last Bar of the last Section gets Chord degree 1") is implemented exactly where `starterChords` already assigns chords: after `song = song.map((s, i) => ({ ...s, chords: chordPlan[i] }))`, one extra line patches the last Section's last-Bar entry to `"1"` only when `plan !== null && (plan.ending.kind === "hold" || plan.ending.kind === "hold-ritardando")` — a single targeted mutation of one array slot, not a new chord-planning path, so every other Bar's chord is exactly what `starterChords` already produced (R14.11).
* R14.8 ("no Melody_Part → replace `pickup` with `count-in`") is applied when drawing the Intro: the pool passed to `pick` for a form that would otherwise offer `pickup` is built with `pickup` replaced by an equivalent-weight `count-in` entry whenever `lead === null` (no live stem to carry a Pickup) *or* the Verse/Chorus Scene that the pickup would read has no Melody_Part — in practice, same condition `songEnds.ts`'s own `planEnds` already uses to fall back silently (R1.7), applied once more at Take-choice time so the *displayed* choice (not just the played result) never shows an Intro the Song cannot use.
* R14.13 (bounce limit at every tempo 60–180) is a property test concern (P-level), not a new runtime check: `planEnds`'s Lead_Time/Tail_Time formulas are bounded by construction (at most `2 bars * 4 beats` Count-in, `3 beats` Pickup, `4 beats` Hold, `4 bars` Ritardando overshoot, `1 beat` Cold — all small multiples of a beat), so the property test (P-level, §Testing Strategy) demonstrates the bound rather than the design adding a guard; `bounceLimit`'s existing 600 s ceiling is unchanged and already covers it (R9.4).

### 9. The controls (`EndsControls.tsx`, new, Seance_Chunk only) and `Program.tsx`

* New file `src/app/screens/SeanceTable/EndsControls.tsx`, imported only from `Program.tsx` (which already lives in the lazily-loaded Seance_Chunk, per the existing `useTable.ts` dynamic `import("../../engine/table.js")` pattern — `Program.tsx` and everything under it is already outside the entry chunk, so adding a sibling component here costs zero new entry-chunk code by construction, satisfying R17.1 without a bundler change).
* `Program.tsx`'s grid gains two cells, "Intro" before `pg-col` index 0 and "Ending" after the last `pg-col`, laid out as two more flex children of the same `.pg-row` flow the Section columns already use (not a new grid system) — each a fixed-width `--space-*` cell (R16.6: reserved width, ellipsis overflow, full text in `aria-label`, matching the existing `pg-colhead`'s `aria-label` pattern at line ~247 of `Program.tsx`).
* `EndsControls` renders: a kind select (native `<select>`, matching `MixStrip.tsx`'s existing control style) plus the kind's parameter controls (number steppers reusing the design language's knob/field pattern from `DeskSlider.tsx`), a one-line text summary (R13.4) computed by a small pure `endsSummary(ends, tempo): string` exported alongside `planEnds` (so the summary and the actual seconds added are guaranteed to agree — the summary literally reads `plan.leadTimeSeconds`/`plan.tailTimeSeconds`), and the disabled/reason states of R1.7/R1.8/R13.6/R13.7 computed from `melodyPartIndex(section1.parts) >= 0` and `lastScene.parts.length > 0` respectively (the same predicates `planEnds`'s fallback branches use, so the UI's "offered" set and the plan's "effective" set can never disagree).
* The playing-cell highlight (R13.5) is driven by `SongPlayerState`: `songPlayer.ts`'s state gains a `phase: "lead" | "sections" | "tail" | null` (replacing nothing — `IDLE_SONG_STATE`'s existing fields are untouched, this is one additive field defaulting to `null` on every existing transition that does not touch the Lead_Time/Tail_Time) that `Program.tsx` reads the same way it already reads `playerState.sectionIndex` for the per-column highlight.

### 10. Nothing changes by default — how the design guarantees it mechanically

Requirement 11 is the spec's hard line, so each piece above is built so the "Default_Ends" path is not merely tested to match, but is *structurally* the same code path as today:

1. `planEnds(song, tempo, DEFAULT_ENDS, melody, key)` returns `warp = identity`, `gain = constant 1`, `events = []`, `leadTimeSeconds = 0`, `tailTimeSeconds = 0` by falling out of every `kind: "none"` branch with no computation — there is no "compute then discover it's zero" step.
2. `scheduleSong`/`scheduleTransitions`'s new `warp` parameter defaults to `undefined`, and every internal use is `warp === undefined ? t : warp(t)` — so a caller that never passes `warp` (every call site that existed before this spec, and the P120 test's "today's schedule" comparison) produces the *identical* object graph as before, not an object that happens to compute to the same numbers.
3. `bounce.ts`'s new Gain_Curve `GainNode` and `songPlayer.ts`'s Lead_Time/Tail_Time event scheduling are both built conditionally on `plan.events.length > 0 || plan.gain is non-constant`, so the Default_Ends path allocates zero new Web Audio nodes (R11.5's "no added node in the live graph" and the implicit "no added node in the bounce graph" that R11.2's byte-identical bounce requires — a silently-automated but present `GainNode` would still be bit-identical in output but is excluded anyway, because `peakGuard`/node count determinism is exactly what the Frozen_Reference tests freeze).
4. `tableCore.ts`'s `setBarWarp(null)` (the default, and the only value ever passed when `unwarp` has not been computed) takes the existing `240 / tempo` branch with no conditional overhead beyond one `=== null` check already in the hot loop's style (matching the existing `g !== null` pattern in `tick()`).
5. `validateProject`/`serializeProject`'s new fields are additive keys; a Default_Ends Project's JSON text differs from a hypothetical "no Ends feature" text only by two extra keys holding `{"kind":"none"}` — never a reordering, so every other byte of a migrated or freshly-created Project is unchanged, and R11.6 ("set then set back to none") is satisfied because `{"kind":"none"}` round-trips to the exact same object every time (no history-dependent state inside `Intro`/`Ending`).

## Data Models

```typescript
// src/app/audio/songEnds.ts — new
export type CountInSound = "sticks" | "woodblock" | "roll";
export type HoldEnd = "cymbal" | "roll";
export type Intro = /* see Components §1 */;
export type Ending = /* see Components §1 */;
export interface Ends { intro: Intro; ending: Ending }
export const DEFAULT_ENDS: Ends;
export interface Curve { readonly points: readonly { readonly t: number; readonly v: number }[] }
export type EndsEvent = /* see Components §1 */;
export interface EndsPlan {
  readonly leadTimeSeconds: number;
  readonly tailTimeSeconds: number;
  readonly warp: (songSeconds: number) => number;
  readonly unwarp: (wallSeconds: number) => number;
  readonly gain: Curve;
  readonly events: readonly EndsEvent[];
  readonly totalSeconds: number;
}
export function planEnds(
  song: Song,
  tempo: number,
  ends: Ends,
  melody: { part: SynthPart; partIndex: number } | null,
  key: RecordKey | null,
): EndsPlan;
export function endsSummary(ends: Ends, tempo: number): string; // "Count-in, 2 bars, woodblock" + "adds 4.0 s"
export function gainAt(curve: Curve, t: number): number; // sampled at 10 ms by the property tests (R4.6, R8.5)

// src/app/audio/projectSchema.ts — version 5 additions
export interface ProjectFileV4 extends Omit<ProjectFileV3, "schemaVersion"> { schemaVersion: 4 }
export type ProjectFile = Omit<ProjectFileV4, "schemaVersion"> & { schemaVersion: 5; intro: Intro; ending: Ending };

// src/app/audio/starter.ts — additive
export interface Starter {
  scenes: readonly Scene[];
  song: Song;
  patches: readonly Patch[];
  noKey: boolean;
  banks: readonly PadBank[];
  intro?: Intro;   // present only for take >= 2
  ending?: Ending; // present only for take >= 2
}

// src/app/audio/bounceSchedule.ts — additive optional parameter
export function scheduleSong(
  song: Song, scenes: readonly SceneSlot[], tempo: number,
  ctx?: ScheduleContext & { warp?: (songSeconds: number) => number },
): BounceSchedule;

// src/app/audio/transitions.ts — additive optional parameter
export function scheduleTransitions(
  song: Song, tempo: number,
  opts: { voiceLane: string | null; band?: BandOption | null; warp?: (songSeconds: number) => number },
): TransitionEffect[];

// src/app/engine/bounce.ts — additive optional field
export interface BounceInput {
  // ...unchanged fields...
  ends?: Ends; // absent = DEFAULT_ENDS
}

// src/app/engine/tableCore.ts — additive optional method
export interface TableEngine {
  // ...unchanged members...
  setBarWarp(unwarp: ((wallSeconds: number) => number) | null): void;
}
```

Every addition above is either a new file, a new optional field, or a new optional trailing parameter with a default that reproduces today's behaviour — no existing required field, parameter order, or return shape changes.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 120: Default plan equals today's schedule

For all Songs, Scenes, tempos and Pad_Banks, `planEnds(song, tempo, DEFAULT_ENDS, melody, key)` has a Lead_Time of 0, a Tail_Time of 0, a Gain_Curve equal to 1 at every sampled time, a Tempo_Curve (via `warp`) equal to the identity, and no Ends_Events; and the live schedule's event list, Bar callback times and tempo are, event for event, equal to `scheduleSong(song, scenes, tempo, ctx)`'s own output with no `warp` passed.

**Validates: Requirements 1.6, 9.1, 11.1, 11.5**

### Property 121: Ritardando tempo curve

For all Songs, tempos 60 to 180, Ritardando_Bars 1 to 4 and End_Percent 50 to 95, the Tempo_Curve derived from `planEnds`'s `warp` is non-increasing, equals the Song tempo at the first beat of the Ritardando_Bars, equals the Song tempo times End_Percent / 100 at the end of the last Bar, and has no beat-to-beat change exceeding twice the mean change per beat.

**Validates: Requirements 3.1, 3.2, 3.3, 3.7**

### Property 122: Fade gains

For all Songs, Fade_Bars 2 to 8 and Fade_In_Bars 1 to 4, the fade-out Gain_Curve is non-increasing from exactly 1 at the start of the Fade_Bars to exactly 0 at the end of the last Bar, the fade-in Gain_Curve is non-decreasing from exactly 0 at the start of Bar 1 to exactly 1 at the end of the Fade_In_Bars, and no two samples taken 10 ms apart differ by more than 0.05.

**Validates: Requirements 4.1, 4.2, 4.6, 8.1, 8.2, 8.5**

### Property 123: Total length

For all Songs, tempos and Ends, `planEnds`'s `totalSeconds` equals `leadTimeSeconds` plus the Song's Bars integrated along the Tempo_Curve plus `tailTimeSeconds`, and `Math.ceil(totalSeconds * BOUNCE_SAMPLE_RATE)` equals the sample count of the rendered Bounce.

**Validates: Requirements 9.2, 9.3**

### Property 124: Pickup notes stay in range

For all Melody_Parts, keys (including none) and Pickup_Beats 1 to 3, every Pickup_Note `planEnds` emits has a pitch class in the Key_Set, a pitch inside `MELODY_RANGE`, a start time inside the Lead_Time, and a pitch that is some octave shift of one of the Melody_Part's first notes' pitches.

**Validates: Requirements 7.2, 7.3, 7.5**

### Property 125: Takes are deterministic

For all Starter inputs and Take_Numbers, two calls to `buildStarter` with deep-cloned, value-equal inputs produce byte-equal serializations, including `intro` and `ending`, and the chosen Intro and Ending always come from the pool Requirement 14 defines for that Starter_Form and Take_Number.

**Validates: Requirements 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8**

### Property 126: Take 1 is unchanged

For all Starter inputs, `buildStarter` with Take_Number 1, absent or invalid serializes byte for byte like the Legacy_Starter, has no `intro` and no `ending` field, and `starter-take1-golden.json` still matches; P89 stays green and unedited.

**Validates: Requirements 14.1**

### Property 127: Storage and migration

For all valid Projects of schema versions 1 to 5, `validateProject` returns a version 5 Project; a version 1 to 4 input returns `intro: none, ending: none` with every other field equal to the input's; serializing and then validating a version 5 Project returns an equal Project; and a version 5 Project whose `intro` or `ending` holds an unknown kind, a missing parameter, a non-integer parameter or an out-of-range parameter is refused with `field-out-of-range`, leaving the Active_Song unchanged.

**Validates: Requirements 12.3, 12.4, 12.5, 12.6**

### Property 128: Stems line up

For all Songs and Ends, every Stem_Bounce file has the same length in samples as the full Bounce of the same Song and Ends, the Gain_Curve is never applied to a stem file's samples, and the sum of the stem files equals the full Bounce within the mixing-desk spec's P105 tolerance whenever the Gain_Curve is 1 everywhere.

**Validates: Requirements 10.2, 10.3, 10.7**

### Property 129: Default_Ends equals the Frozen_Reference

For all generated Projects and Songs built on the fixtures, the Bounce, each Stem_Bounce file and each Scene Bounce rendered with the Default_Ends equal the Frozen_Reference's own output byte for byte, and so do those same renders after the Ends are set to a non-default value and then set back to `none`/`none` (by the controls, by Undo, or by a round trip through `serializeProject`/`validateProject`).

**Validates: Requirements 11.2, 11.3, 11.4, 11.6**

## Error Handling

* **Out-of-range `Ends` parameters**: never reach `planEnds` as a runtime concern, because `Intro`/`Ending` are discriminated unions whose literal member types (`1 | 2`, `1 | 2 | 3 | 4`, etc.) make an out-of-range value a type error at every construction site inside `src/app/`. The one place an *untyped* value can arrive — `validateProject` reading JSON — refuses with the existing `field-out-of-range` reason (R12.5), the same reason code `validateMix`/`validatePatch` already use, so no new `ProjectRefusal` variant is added.
* **Song shorter than the chosen span** (Ritardando_Bars, Fade_Bars, Fade_In_Bars larger than the Song's own Bars): `planEnds` clamps the span to `totalBars(song)` (R1.5) rather than refusing — this is the one place the design chooses "clamp" over "refuse", because the requirement explicitly asks for it, and the result is still a valid, total `EndsPlan`.
* **No Melody_Part for a `pickup` Intro**: `planEnds` treats the stored `pickup` as `none` (R1.7) — it does not throw and does not drop the Lead_Time silently wrong; `leadTimeSeconds` becomes 0 and `events` has no `pickup-note`. `EndsControls` additionally hides the `pickup` option so the condition is rare, not absent.
* **No Synth_Part on the last Scene for a `roll` Hold_End**: `planEnds` treats a stored `roll` as `cymbal` (R1.8), and for a Hold/Band_Hit Chord with no Synth_Part at all, the Chord simply contributes no `hold-chord`/`band-hit` pitches, leaving only the drum-kit voice (R2.6, R5.4) — again a graceful fallback, not a refusal, because the Song itself is never invalid.
* **A Bounce whose total length (with Lead_Time and Tail_Time) exceeds 600 s**: `bounceLimit` refuses exactly as it refuses today for a long Song, with the same `BounceResult` shape (`{ ok: false, reason: "too-long", message }`); the message text is extended to name the limit inclusive of the Intro/Ending (R9.5) by changing the string passed to `bounceLimit`'s caller, not `bounceLimit` itself.
* **The Seance_Chunk fails to load**: handled at the existing dynamic-import boundary (`useTable.ts`'s `import("../../engine/table.js")` pattern) — a failed `import("./EndsControls.js")` is caught the same way, leaving the shop floor and turntable usable and showing a retry control (R17.6), reusing whatever retry UI the existing chunk-load failure path already has (if none exists yet, this spec's tasks add the minimal one, scoped to this chunk only).
* **A damaged Project file at version 5** (the P127 "separate generator of damaged values," R18.2): every refusal path returns `field-out-of-range` and leaves `project.intro`/`project.ending` exactly as they were before the failed load, because `validateProject` only replaces `Restored.project` on an `ok: true` result — the existing all-or-nothing validation contract is unchanged.

## Testing Strategy

**Unit and integration tests** (concrete examples, not property-based):

* `songEnds.test.ts`: one example per `Intro`/`Ending` kind, checking the exact `leadTimeSeconds`/`tailTimeSeconds`/event list the design's formulas predict for a small fixed Song (mirrors the style of `tests/app/rights/date.test.ts`'s fixed-date examples) — these pin the literal numbers (e.g. "a 1-Bar Count-in of sticks at 120 BPM adds exactly 2.0 s") that the property tests then generalise.
* `songPlayer.test.ts` additions: `playSong(0)` with a Count-in Intro plays no Section Track until the Lead_Time ends (R6.4); stopping during the Tail_Time cancels every pending Ends_Event (R9.11); `playSong(2)` (not Section 1) plays no Intro (R9.9); the Loop-section path plays neither (R9.8).
* `projectSchema.test.ts` additions: one example per `ProjectRefusal` branch touching `intro`/`ending`; the version-4-to-5 migration example; the fixed-key-order serialization example (so a byte-for-byte diff of a Default_Ends Project before/after this spec is checked directly, not only inferred from P129).
* `starterTake.test.ts` additions: for each Starter_Form, one example Take 2 through 9 showing the Ending/Intro pool membership and the tonic-chord patch (R14.9) on a concrete Take.
* `EndsControls` component tests (Vitest + Testing Library, matching the existing pattern for other `SeanceTable` panels): disabled/reason states for R1.7/R1.8/R13.6/R13.7, the keyboard-focus-retained behavior of R13.10, and the ARIA name/state of R13.8.
* A static-scan test (R18.4) using a small dependency-graph check (reusing whatever import-scanning helper `check:bundle`/`check:licenses` already has, or a minimal new one over `ts-morph`/regex on import specifiers — implementation detail for the tasks phase) verifying: `songEnds.ts` imports nothing from `src/rights/` or outside `src/app/audio/`; no stylesheet or component outside `tokens.css` holds a colour literal; the built entry chunk's module graph contains no `songEnds.ts`/`EndsControls.tsx` module id.

**Property-based tests** (fast-check, ≥100 runs each, tagged `Feature: song-endings, Property N: ...`, generators centralised in one new `tests/app/generators.ts` addition — an `endsArb()`, `introArb()`, `endingArb()`, `songArb()` reusing the existing Song/Scene generators already in that file, plus a `damagedEndsArb()` for P127):

* **P120** (`tests/app/P120-default-plan-equals-today.property.test.ts`): asserts Property 120 by comparing `planEnds(..., DEFAULT_ENDS, ...)`'s derived fields against literal zero/identity/constant-1, and comparing `scheduleSong` called with and without a `warp` of `undefined` for deep equality of the returned event array.
* **P121** (`...P121-ritardando-tempo-curve...`): asserts Property 121 over `tempoArb()` x `ritardandoBarsArb()` x `endPercentArb()`, sampling the curve at every beat.
* **P122** (`...P122-fade-gains...`): asserts Property 122 by sampling `gainAt` every 10 ms across the Fade_Bars/Fade_In_Bars span.
* **P123** (`...P123-total-length...`): asserts Property 123, comparing `planEnds`'s `totalSeconds` against a numerically-integrated reference computed independently inside the test (trapezoidal integration of `60/bpm(u)`, not reusing `warp` itself, so the test does not just restate the implementation) and against the real rendered sample count from a stand-in-context bounce.
* **P124** (`...P124-pickup-notes...`): asserts Property 124 over `melodyPartArb()` x `keyArb()` (including `null`) x `pickupBeatsArb()`.
* **P125/P126** (`...P125-takes-are-deterministic...`, reusing/extending the existing `P89-take-one-unchanged.property.test.ts` file for Take 1's own property rather than duplicating its generator): asserts Properties 125 and 126, the latter re-running P89's exact assertion plus the no-`intro`/no-`ending`-field check.
* **P127** (`...P127-storage-and-migration...`): asserts Property 127 over `projectV1Through5Arb()` and `damagedEndsArb()`.
* **P128** (`...P128-stems-line-up...`): asserts Property 128, extending `P105-stems-sum-to-bounce.property.test.ts`'s existing sum-tolerance machinery with an Ends-aware `BounceInput`, reusing that file's `TOLERANCE = 1 / 2 ** 23` constant rather than inventing a new one.
* **P129** (`...P129-default-ends-equals-frozen...`): asserts Property 129 against `tests/app/engine/frozen/`'s existing goldens and `bounceFrozen.ts`, run once with `ends` absent and once with `ends` set then reset to `DEFAULT_ENDS`, for every fixture `frozen-manifest.json` already lists.

**Live/bounce parity** (Requirement 9.7, extending `bounce-parity.test.ts` exactly as song-form-polish's `renderLiveSong` extended it for transitions): a new `renderLiveSongWithEnds` builds the live path — `createSongPlayer` driven on `StandInContext`, `table.onNextBoundary` replaced with a hand-fired callback the same way `FakeSequence` stands in for `Tone.Sequence` today — for one case each of a Count-in, a Pickup, a Hold, a Ritardando, a Hold-and-Ritardando, a Fade, a Fade-in and a Cold ending, each compared against `bounce()`'s `BounceInput` with the same `ends`, requiring a difference under -60 dBFS RMS after one master-gain fit (matching `differenceDb`'s existing least-squares gain fit), and a matching "leave the Ends_Events out" case per kind showing the measure can fail (> -60 dBFS), exactly mirroring the existing `renderLive`/`skipPads` pair's role for Requirement 9.7's two halves.

All tests run against the `StandInContext` stand-in audio (no real `AudioContext`), keep scratch files in `%TEMP%`, and touch nothing under `tests/rights/` or `src/rights/`.
