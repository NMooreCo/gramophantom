# Design Document

## Overview

This design covers three Parts that ship in order. Part A is the deadline Part (Friday 2 PM PT) and is kept as small as the requirements allow. Parts B and C are separate increments that touch different files and can be dropped or postponed without affecting Part A.

- **Part A, a starter that sounds like the record (Requirements 1 to 10).** `buildStarter` is rewritten as a remix planner. It cuts four Passages on the record's own beats, picks each by what is in it (loudness over Bars), sets the session tempo from them, adds only light drums under the record, and writes no melody, bass, chord or random pad hit. The planner is pure. The Seance_Table only gathers inputs (beat maps, tempos, per-beat loudness) and passes them in.
- **Part B, the shared page shows the song (Requirements 11 to 13).** The Song_Page gets a read-only Section_Strip and Passage marks drawn over the waveforms. Both are pure functions of the Project, drawn by presentational components.
- **Part C, a simpler Arrange (Requirements 14 to 18).** The default Arrange body becomes the Song_Shelf, one primary button ("Summon a starter" while the song is empty, otherwise "Play song") and "Share". Everything else moves into one collapsed "Shape it yourself" panel.

No schema change, no new runtime dependency, nothing under `src/rights/` or `tests/rights/`, and `tests/worker/config.test.ts` is untouched. The Mix a starter writes uses the existing `drums` strip, so `ProjectFile` and `mixSchema` do not change.

### Research and findings that shape the design

All findings come from reading the code in this workspace.

1. **Beat data is already in the app.** `Track.beats` and `Track.tempoBpm` exist (`src/app/lib/seance.ts`), and `SeanceTable.tsx` already hands `engineTracks[...].beats` to the chop tools. The pipeline stores one `tempoMap` per side (`pipeline/work/<id>/state.json`: `tempoMap.beats`, `tempoMap.medianBpm`), so every stem of a record shares the same beats. The Beat_Lane choice in the requirements therefore changes which Lane's loudness is read, not the beat times.
2. **A phrase is a time range that loops for every Lane.** `Scene.phrase.kind` names the Lane whose buffer the engine slices for pads and whose stretch rate sets the loop period (`tableCore.ts` `loopGeometry`). Lanes loop unstretched (rate 1) unless `LaneSceneState.locked` is true. A locked Lane is stretched by `lockFor(track.tempoBpm, sessionTempo)`, which uses the stem's overall tempo, not the Passage's own. The Starter therefore prefers unlocked Lanes at rate 1. The Session_Tempo is set from the Passages' own beats, so an unlocked loop plays the exact Passage and lands on its own beats. `locked: true` is used only for a Role marked `mustStretch` (Requirement 3.6), and for that Role its accuracy is limited by the stem's overall tempo (see Risks).
3. **The Pad_Step_Row is one Bar long (`STEPS = 16`) and repeats every Bar of a Scene.** It cannot walk through the Bars of a Passage in order. The Break therefore uses no pad steps (Requirement 6.3 allows this). The pad banks are still built from the record's Lanes, as today.
4. **`Starter` does not carry a tempo or a Mix today.** The Session_Tempo and the `drums` level are new outputs. Three consumers must carry them: `onSummonStarter` (Active_Song path), `starterFile` (Take-as-new-song path) and the Undo step of `applyStarter`.
5. **Source-text tests exist.** `tests/app/components/shelf-wiring.test.tsx` matches regular expressions against `SeanceTable.tsx` source (for example `plan.kind === "write-take-1") { onSummonStarter()`). The names `onSummonStarter`, `writeTakeNow` and the Hear effect must keep their shape.
6. **`purity.test.ts` already lists every file in `src/app/audio/`.** New pure modules there are covered automatically, which satisfies Requirement 10.10. `src/app/lib/storageKeys.ts` is not in the list and is added (Part C).
7. **Real beat maps are reachable on this machine.** `pipeline/work/<id>/state.json` and the stem WAVs (`voice.wav`, `band.wav`, `instrument-*.wav`) exist for Down Home Blues (`columbia-14093-d-down-home-blues`), Cecilia (`columbia-425-d-cecilia`) and Sweet Georgia Brown (`columbia-380-d-sweet-georgia-brown`, and also `victor-19688-sweet-georgia-brown`). `pipeline/work/` is git-ignored, so CI cannot reach them. Down Home Blues has 321 beats over 167 s, about 122 BPM.

### Key decisions

| # | Decision | Reason |
|---|----------|--------|
| D1 | `buildStarter` stays the single entry point and stays pure. New logic is split into five small pure modules under `src/app/audio/`. | One import for every caller and test; each module is small enough for a property test. |
| D2 | The Loudness_Profile is stored per beat interval (mean square energy), not per fixed Bar. A Bar's RMS at any start beat is derived from four beat energies. | The downbeat phase of a record is not known, so Passages may start on any beat of a phase class. Per-beat energy gives a correct Bar RMS at every phase from one measurement. This restates Requirement 2.1's "RMS level of each Bar"; it is recorded as a deviation in `notes.md`. |
| D3 | Loudness is measured once per decoded buffer and memoised in a `WeakMap` inside `src/app/engine/laneLoudness.ts`. A warm-up at decode time is added only if the Checkpoint A timing exceeds 100 ms for one record. | One pass over a lane is about 8 million multiplications; measured in the picks script before deciding. Keeps Part A small. |
| D4 | The user's phrase selection is ignored for Passages (Requirement 1.6) but is still passed to `buildStarterBanks`, so the pad banks are unchanged. | Requirement 6.5 keeps today's banks. |
| D5 | The Break uses no pad steps. | Fact 3 above. |
| D6 | `Starter` gains `tempo`, `mix` and `form`, and loses `noKey`. `patches` stays and is always empty. | There are no notes, so a key flag has no meaning. Tests that read `noKey` are updated. |
| D7 (resolved) | Simple_Arrange shows "Summon a starter" as the primary button only while the active song has no Section. Once it has Sections the primary button is "Play song", and new takes come from the Song_Shelf's own "Write another take" (`writeTakeNow`). There is no replace-with-confirm button in Simple_Arrange. | Avoids two buttons with the same name and keeps "Play song" to one control. |
| D8 | `starterTake.ts` (`takePlan`, `variantTable`, `starterChords.ts`) stay as files but are no longer called by `buildStarter`. Only the drum pattern tables they export (`INTRO_PATTERNS`, `VERSE_PATTERNS`, `CHORUS_PATTERNS`), used by `variation.ts` for Vary_Repeats, are kept live; the rest becomes dead code removed in a follow-up cleanup task, not in this spec (out of scope: "melody or bass generation" stays). | Requirement 10.3 asks only to change the chord-plan rule, not delete the module; minimising surface area under the deadline. |
| D9 | The Take_Seed keeps today's shape (`hashSeed("starter", ...)`) but adds the Beat_Lane's beat count, per the Glossary's `Take_Seed` definition. | Matches Requirement 9's "every random choice... drawn from a PRNG seeded by it" and the Glossary exactly. |
| D10 | `VOICE_PRESENT_FRACTION = 0.35` and `Starter_Drums_Level = -9` (dB, read by `deskModel.ts`'s `-60..6` scale; half of the 0..6 dB "full level for a Lane" band, rounded to a clean step of `LEVEL_STEP = 0.5`). Both are computed and checked against the three real records by the notes.md script (see "Producing notes.md" below) before being finalised. | Requirement asks the design to set these; the script in this spec verifies they separate voiced from quiet Bars and sit under typical Lane levels on real records before committing to the numbers. |

## Architecture

```mermaid
flowchart TD
    subgraph Engine["src/app/engine (gathers inputs only)"]
        A[stems.ts: decode buffers] --> B[laneLoudness.ts: measure once, cache]
        B --> C[SeanceTable.tsx: starterLanes, starterBeatLanes]
    end
    subgraph Pure["src/app/audio (pure, no I/O)"]
        D[passages.ts: cut Passages on beats]
        E[loudness.ts: Loudness_Profile maths]
        F[starterRoles.ts: assign Role to Passage]
        G[starterTempo.ts: Session_Tempo, Stretch_Ratio]
        H[starterForm.ts: Sections from Passage_Lengths]
        I[starter.ts: buildStarter - composes D,E,F,G,H]
    end
    C -->|StarterInput: lanes w/ beats+loudness| I
    E --> F
    D --> F
    F --> G
    G --> H
    H --> I
    I --> J[Starter: scenes, song, mix, tempo]
    J --> K[SeanceTable.tsx: applyStarter, starterFile]
```

Part A touches:
- New pure modules: `src/app/audio/passages.ts`, `src/app/audio/loudness.ts`, `src/app/audio/starterRoles.ts`, `src/app/audio/starterTempo.ts`, `src/app/audio/starterForm.ts`.
- Rewritten: `src/app/audio/starter.ts` (keeps its name and its exported `buildStarter`, `StarterInput`, `Starter`, `STARTER_SCENE_NAMES`).
- New engine module: `src/app/engine/laneLoudness.ts` (measurement + cache), called from `src/app/screens/SeanceTable/SeanceTable.tsx`.
- Changed: `src/app/screens/SeanceTable/SeanceTable.tsx` (`starterLanes`, a new `starterBeatLanes`, `starterFile`, `applyStarter`'s Mix/tempo carry), `src/app/screens/SeanceTable/useScenes.ts` (`applyStarter` writes `starter.mix` and `starter.tempo`).
- Retired from the live path (not deleted): `src/app/audio/starterChords.ts`'s `starterChords`, `bassPart`/`melodyPart` in `starter.ts`, `takePlan`'s lead/bass/melody/pad-pick fields (the Layout and pattern tables stay for Requirement 9.3's drum variant choice).

## Components and Interfaces

### `src/app/audio/loudness.ts` (pure)

```ts
/** One beat interval's mean-square energy, index i = energy of [beats[i], beats[i+1]). Length beats.length - 1. */
export type BeatEnergies = readonly number[];

/** Pure: mean of squared samples in [startSec, endSec) at sampleRate. No I/O, no clock. */
export function beatEnergies(samples: Float32Array, sampleRate: number, beats: readonly number[]): BeatEnergies;

/** RMS of 4 consecutive beat energies starting at beat index i (a Bar). */
export function barRms(energies: BeatEnergies, beatIndex: number): number;

/** The Loudness_Profile for one Lane: barRms at every possible Bar start (beats.length - 4 entries). */
export function loudnessProfile(energies: BeatEnergies): readonly number[];

/** 90th-percentile value of a Loudness_Profile, or 0 for an empty profile. */
export function percentile90(profile: readonly number[]): number;

export const VOICE_PRESENT_FRACTION = 0.35;

/** True when a Bar's RMS is at least VOICE_PRESENT_FRACTION times the voice Lane's 90th-percentile Bar RMS. */
export function isVoicedBar(barRmsValue: number, voiceP90: number): boolean;
```

`beatEnergies` and everything downstream take plain `Float32Array`/`number[]` data: no `AudioBuffer`, no `AudioContext`. This satisfies Requirement 2.2 and the `src/app/audio/` purity rule.

### `src/app/audio/passages.ts` (pure)

```ts
export interface BeatLane {
  kind: string;
  beats: readonly number[]; // strictly increasing, >= 2 entries
  durationSeconds: number; // the Lane's decoded length; a Passage must end at or before this
}

/** A usable Beat_Lane: >= 33 beats (Glossary). */
export function isUsableBeatLane(lane: Pick<BeatLane, "beats">): boolean;

/** Chooses the Beat_Lane: band if usable, else the first of [voice, instrument-*, original] (lane order) that is usable. Null if none. */
export function chooseBeatLane(lanes: readonly BeatLane[]): BeatLane | null;

export type PassageLengthBeats = 16 | 32 | 48;

export interface Passage {
  startBeat: number; // index into beats
  endBeat: number; // index into beats; endBeat - startBeat in {16, 32, 48}
  start: number; // beats[startBeat]
  end: number; // beats[endBeat]
  lengthBars: 4 | 8 | 12;
}

/** Every Passage of the given beat-length whose start and end both lie inside beats and within durationSeconds. */
export function passagesOfLength(lane: BeatLane, lengthBeats: PassageLengthBeats): readonly Passage[];

/** All 4-/8-Bar Passages, plus 12-Bar Passages only when `blues` is true and at least one exists (R1.4, R1.5). */
export function allPassages(lane: BeatLane, blues: boolean): readonly Passage[];

/** Passage's own tempo (Span_Tempo): 60 × beats / (end − start), beats = endBeat − startBeat (16/32/48), folded into 60..180 by doubling/halving. */
export function passageTempo(lane: BeatLane, passage: Passage): number;

/** How many times `passageTempo` doubled or halved the raw span tempo (0 means no fold). A Passage with a nonzero fold is never accepted by the 1% filter. */
export function tempoFold(lane: BeatLane, passage: Passage): number;

/** passage's Span_Tempo / sessionTempo. A Passage is accepted for a Role only when this is within 1/1.01..1.01 (so the span tempo and the loop period are both within 1%) (Requirement 3.4). */
export function stretchRatio(passageTempoBpm: number, sessionTempo: number): number;
```

### `src/app/audio/starterRoles.ts` (pure)

```ts
export interface RoleCandidate {
  passage: Passage;
  /** Mean of the Loudness_Profile's Bars covered by the Passage, for the voice Lane and the band Lane (or band/instrument when no voice). */
  voiceMean: number;
  bandMean: number;
  everyVoiceBarQuiet: boolean; // every Bar's voice RMS < threshold
  hasInstrumentSound: boolean;
  /** True when the Passage's Stretch_Ratio against the already-chosen Session_Tempo is within 1/1.01..1.01 (so the span tempo and the loop period are both within 1%) and its tempo was not folded (R3.4). */
  withinTempo: boolean;
}

export type Role = "intro" | "verse" | "chorus" | "break";

/**
 * Requirement 2: assigns one Passage per Role from the candidate list, using the Take_Seed's PRNG
 * only to break ties among equally-good candidates (R2.11). Deterministic for a fixed seed function.
 * Falls back to the nearest Beat_Map-contained Passage when no Passage meets a Role's condition (R2.9),
 * and never leaves a Role unfilled. Guarantees at least 2 distinct Passages among the 4 Roles when the
 * Beat_Map has enough beats (R2.10).
 *
 * Order of work (Part A2): the caller first chooses the Session_Tempo (`chooseSessionTempo`) and sets `withinTempo` on every
 * candidate. assignRoles prefers `withinTempo` candidates for each Role. When four pairwise non-overlapping `withinTempo`
 * candidates exist (Room), the four chosen Passages are pairwise non-overlapping, so the Break never overlaps the Intro (R2.10).
 * Otherwise it picks distinct Passages with the least total overlap. The same rule holds for every Take: the PRNG only breaks
 * ties among assignments that already satisfy it.
 */
export function assignRoles(
  candidates: readonly RoleCandidate[],
  hasVoiceLane: boolean,
  rng: () => number,
): Readonly<Record<Role, Passage>>;
```

### `src/app/audio/starterTempo.ts` (pure)

```ts
/** Requirement 3.1-3.6: the Session_Tempo (chosen first) and the Passage set, so every Stretch_Ratio is within 1/1.01..1.01 (so the span tempo and the loop period are both within 1%) or the Role is marked mustStretch. */
export interface TempoPlan {
  sessionTempo: number; // 60..180 integer
  passages: Readonly<Record<Role, Passage>>; // same or replaced per Role
  /** True for a Role whose best available Stretch_Ratio still falls outside 1/1.01..1.01 (R3.6: Lanes locked, stretched to fit). */
  mustStretch: Readonly<Record<Role, boolean>>;
}

/** R3.2: the Session_Tempo first, as the whole-BPM median of the Span_Tempos of the Role-qualifying candidates, folded into 60..180. */
export function chooseSessionTempo(
  lane: BeatLane,
  qualifyingByRole: Readonly<Record<Role, readonly Passage[]>>,
): number;

export function planTempo(
  lane: BeatLane,
  byRole: Readonly<Record<Role, Passage>>,
  alternativesByRole: Readonly<Record<Role, readonly Passage[]>>,
): TempoPlan;
```

### `src/app/audio/starterForm.ts` (pure)

```ts
/** Requirement 7: Section Bar counts from each Role's Passage_Length, repeating a Passage at most twice. */
export interface FormPlan {
  /** [role, bars] per Section, Intro/Verse/Chorus/Break/Verse/Chorus or the blues equivalent. */
  sections: readonly (readonly [role: Role, bars: number])[];
}

export function planForm(passageLengths: Readonly<Record<Role, 4 | 8 | 12>>, blues: boolean): FormPlan;
```

### `src/app/engine/laneLoudness.ts` (engine; the only module besides `tableCore.ts`/`stems.ts` that may touch decoded audio for this feature)

```ts
export interface MeasuredLoudness {
  energies: BeatEnergies; // from src/app/audio/loudness.ts
}

/**
 * Measures beatEnergies for one Lane's buffer against one Beat_Map, once. Cached in a WeakMap keyed by
 * the AudioBuffer instance, so repeated calls (re-render, a second Scene build) do no extra work. The
 * cache holds no record id and is cleared implicitly when the buffer is garbage-collected (a new record
 * loaded replaces the Lane's buffers, so nothing is pinned across records).
 */
export function measureLoudness(buffer: AudioBuffer, beats: readonly number[]): MeasuredLoudness;
```

This is the one place Decision D3's cache lives, inside `src/app/engine/`, as the structure rule requires ("the only place that touches `AudioContext`... and the engine" boundary extends to anything reading decoded `AudioBuffer` data). `measureLoudness` itself calls only `beatEnergies` from the pure module; it owns no `AudioContext` object, only the already-decoded `AudioBuffer`.

### `src/app/audio/starter.ts` (rewritten, still the composition root)

```ts
export interface StarterLaneInput {
  kind: string;
  greyed: boolean;
  beats?: readonly number[]; // this Lane's beat map, when known
  durationSeconds: number | null;
  /** Loudness_Profile energies for this Lane, when measured (Fact 3/D3: absent before the lane finishes decoding). */
  energies?: BeatEnergies;
  slices: readonly { start: number; end: number }[] | null; // unchanged (banks)
}

export interface StarterInput {
  recordKey: RecordKey | null; // kept for schema compatibility; unused by the new planner (no notes)
  tempo: number; // 60..180: the Fallback_Starter's input tempo (R8.3, R8.8)
  phrase: PhraseSelection | null; // used only for buildStarterBanks (D4)
  stems: readonly { kind: StarterStemKind; greyed: boolean; tempoBpm?: number }[];
  lanes?: readonly StarterLaneInput[];
  recordStyle?: string; // crate key; used only for the blues 12-Bar allowance (R1.4) and Take_Seed-independent choice
  take?: number;
}

export interface Starter {
  scenes: readonly Scene[]; // Intro, Verse, Chorus, Break
  song: Song; // 6 Sections (or the Fallback shape)
  patches: readonly Patch[]; // always [] (R4.2)
  banks: readonly PadBank[]; // unchanged source (buildStarterBanks)
  tempo: number; // the Session_Tempo this Starter was built at (new)
  mix: DeskMix; // carries the drums strip at Starter_Drums_Level or less (new)
  fallback: boolean; // true when built by the Fallback_Starter path (replaces `noKey`)
}
```

`buildStarter` becomes a thin composition:

1. Resolve live Lanes and the Beat_Lane (`chooseBeatLane`). No usable Beat_Lane anywhere → Fallback_Starter path (Requirement 8), described below.
2. Build `RoleCandidate`s for every Passage length allowed (`allPassages`), using each Lane's `energies` (when present) through `loudnessProfile`/`barRms`.
3. `chooseSessionTempo` picks the Session_Tempo first, from the Role-qualifying candidates' Span_Tempos. Then `withinTempo` is set on each candidate (ratio 1/1.01..1.01, no fold).
4. `assignRoles` picks one Passage per Role from the `withinTempo` candidates where a Role has any, with the non-overlap rule of Requirement 2.10. The rule also holds for Takes 2 and up: take spreading changes only the tie-break, never the overlap rule. The Take_Seed's PRNG is used for tie-breaks only.
5. `planTempo` confirms each Role's Passage and marks `mustStretch` for a Role with no `withinTempo` candidate. Every Scene's Lanes are unlocked (rate 1) except those of a Role with `mustStretch`, which get `locked: true`.
6. `planForm` turns the four Passage_Lengths into the 6-Section (or blues 6-Section) Bar plan.
7. Build the four `Scene`s: `phrase` from the Role's Passage, `pattern` from the fixed Light_Kit table (variant chosen by Take_Seed when `take > 1`, Requirement 5.5), `padSteps` empty except optionally the Break's Bar-aligned slices (Requirement 6.2), `parts: []`, Lane mutes as today (unmuted Lane = the Role's own Passage Lane for Intro, band for Verse, all for Chorus, none but reference for Break — simplified from today's rule since there is no "lead" concept to carry notes).
8. Build the `DeskMix` with one `drums` strip at `Starter_Drums_Level` (or the Fallback's "no drums level set", Requirement 8.5).
9. Build `banks` exactly as today (`buildStarterBanks`, fed the ignored user phrase per D4).

### Fallback_Starter (Requirement 8)

A distinct, smaller pure function `buildFallbackStarter(input)` inside `starter.ts`, called by `buildStarter` when `chooseBeatLane` returns null for every Lane. It:

- Computes the Session_Tempo from the median of `input.stems[].tempoBpm` (added to `StarterInput.stems` as an optional field, sourced from each stem's own `tempoBpm` the Worker already returns), folded into 60..180 (Requirement 3.3's doubling rule, reused from `passageTempo`'s folding helper), or `input.tempo` when no stem has one (Requirement 8.3).
- Gives each Scene a Passage computed purely from whole beats at that tempo (`4..32` beats, start `0` or a beat-aligned time; Requirement 8.4), with no Beat_Map to draw from.
- Sets every drum pattern and pad row empty, and writes no `drums` strip (`mix` stays `DEFAULT_MIX`, i.e. Requirement 8.5's "no drums level set").
- Sets `fallback: true`.

### Seance_Table wiring (`SeanceTable.tsx`, `useScenes.ts`)

```ts
// SeanceTable.tsx: replaces today's starterLanes()
const starterLanes = (): StarterLaneInput[] => {
  const out: StarterLaneInput[] = [];
  for (const l of lanes) {
    const b = buffers.get(l.kind);
    if (b === undefined) continue;
    const track = engineTracks.find((t) => t.kind === l.kind);
    const beats = track?.beats;
    const measured = beats !== undefined && beats.length >= 2 ? measureLoudness(b, beats) : null;
    const slices = findOnsets(b.getChannelData(0), b.sampleRate, starterStretch(phrase.model.selection));
    out.push({
      kind: l.kind,
      greyed: l.type === "withheld",
      ...(beats !== undefined ? { beats } : {}),
      durationSeconds: b.duration,
      ...(measured !== null ? { energies: measured.energies } : {}),
      slices,
    });
  }
  return out;
};
```

`measureLoudness` is called synchronously at the moment `starterLanes()` runs (when the user presses the starter button), reading already-decoded buffers from `table.getBuffers()`. Because it is memoised per `AudioBuffer` (D3), a Lane decoded earlier in the session costs nothing here; a Lane whose decode just finished pays one pass. No change is needed to `stems.ts` or `tableCore.ts` for Part A: the "measure at decode time" eager path (Fact/D3's "if it would delay... noticeably") is deferred until the notes.md timing check shows it is needed, and is called out as an open item below if so.

`applyStarter` in `useScenes.ts` gains two lines: `table.setTempo(starter.tempo)` and `project.setMix?.(starter.mix)`, and the Undo snapshot (`setUndo`) gains the previous `mix` and `tempo` alongside today's scenes/song/banks, so "Press Undo" restores the Mix and tempo too (Requirement 19's "leave nothing broken" plus the existing Undo contract). `starterFile` in `SeanceTable.tsx` copies `starter.tempo` into the `ProjectFile`'s `tempo` field and `starter.mix` into its `mix` field, exactly as it already copies `scenes`, `song` and `banks`.

## Data Models

No change to `ProjectFile`, `Scene`, `Song`, `DeskMix` or any schema. `Starter`, `StarterInput` and the five new pure modules' types above are the only new shapes, and none of them is persisted directly: `buildStarter`'s output is unpacked into existing persisted fields (`scenes`, `song`, `banks`, `mix`, `tempo`) by the callers, exactly as today.

```mermaid
classDiagram
    class StarterInput {
        recordKey: RecordKey | null
        tempo: number
        phrase: PhraseSelection | null
        stems: StemEntry[]
        lanes?: StarterLaneInput[]
        recordStyle?: string
        take?: number
    }
    class Starter {
        scenes: Scene[4]
        song: Song
        patches: Patch[] = []
        banks: PadBank[]
        tempo: number
        mix: DeskMix
        fallback: boolean
    }
    class Passage {
        startBeat: number
        endBeat: number
        start: number
        end: number
        lengthBars: 4|8|12
    }
    class RoleCandidate {
        passage: Passage
        voiceMean: number
        bandMean: number
        everyVoiceBarQuiet: boolean
        hasInstrumentSound: boolean
    }
    StarterInput --> Starter : buildStarter()
    Starter --> Passage : scenes[i].phrase
    RoleCandidate --> Passage
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Part A is well suited to property-based testing: `buildStarter` and its five new modules are pure functions over structured input (beat maps, loudness numbers, take numbers), the input space is large, and most acceptance criteria are universal statements ("for any record whose Beat_Map is usable..."). Parts B and C are UI rendering and layout (a read-only strip, a disclosure panel); their testing strategy is unit and snapshot tests, not PBT, and is covered in their own Testing Strategy entries below, not here.

Numbering starts at P129, the first free number stated in the requirements.

### Property 129: Passages are cut on the Beat_Map, in an allowed length

For any usable Beat_Lane and any Starter built from it, every Scene's Passage has a start and an end that both equal an element of the Beat_Lane's Beat_Map, and the number of Beat_Map intervals between them is 16, 32, or (only when the record's crate is blues and a 12-Bar Passage with both ends on beats exists) 48; for any non-blues record, or any blues record with no 12-Bar Passage available, no Passage uses 48.

**Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.8**

### Property 130: Passages stay inside the record

For any Starter built from a usable Beat_Lane, every Passage's start and end lie within the Beat_Lane's Beat_Map bounds and within its decoded duration.

**Validates: Requirements 1.7**

### Property 131: The user's phrase selection does not affect Passage choice

For any two StarterInputs that differ only in `phrase`, with the same `recordKey`, `tempo`, `stems`, `lanes`, `recordStyle` and `take`, `buildStarter` chooses the same four Passages.

**Validates: Requirements 1.6**

### Property 132: The Loudness_Profile is a pure, deterministic measurement

For any samples, sample rate and Beat_Map, calling `beatEnergies` and `loudnessProfile` twice with the same arguments returns equal results, and the result depends on nothing but those arguments.

**Validates: Requirements 2.1, 2.2**

### Property 133: The Intro gets a quiet-voice passage when one exists

For any record with a voice Lane whose Loudness_Profile contains a Passage in which every Bar's voice RMS is below the Voiced_Bar threshold while the band Lane's RMS is above it, the Starter assigns the Intro Role such a Passage, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.

**Validates: Requirements 2.3, 2.10**

### Property 134: The Verse gets the passage holding the first voiced bar

For any record with a voice Lane, the Starter assigns the Verse Role the Passage that contains the first Voiced_Bar of the voice Lane, with that Bar inside the Passage's first Bar whenever a Passage with that alignment exists, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.

**Validates: Requirements 2.4, 2.10**

### Property 135: The Chorus prefers the loudest voiced passage after the verse

For any record with a voice Lane, if a voiced Passage exists that starts after the Verse's Passage ends, the Starter assigns the Chorus Role the one with the highest mean Bar loudness across the voice and band Lanes among such candidates; otherwise it assigns the next Passage after the Verse that lies inside the Beat_Map, subject to the non-overlap rule of 2.10 when the Beat_Map has Room.

**Validates: Requirements 2.5, 2.6, 2.10**

### Property 136: The Break gets an instrument-holding passage when one exists

For any record with a live instrument Lane and at least one Instrument_Passage that holds that Lane's sound, the Starter assigns the Break Role such a Passage; for a record with no voice Lane, the Starter chooses all four Roles from band/instrument loudness, with Intro and Break from the quietest and Chorus from the loudest candidates.

**Validates: Requirements 2.7, 2.8**

### Property 137: No Role is ever left without a Passage, and at least two Passages differ

For any usable Beat_Lane, `assignRoles` returns a Passage for every one of the four Roles, falling back to the nearest Beat_Map-contained Passage when no candidate meets a Role's condition; and whenever the Beat_Map holds enough beats for more than one distinct Passage, at least two of the four Roles receive different Passages; and whenever the Beat_Map has Room (four pairwise non-overlapping candidate Passages that pass the 1% tempo filter exist), the four Passages pairwise do not overlap in time, so the Break never overlaps the Intro, for every Take. Without Room the Passages are still distinct and their total overlap is the least any distinct assignment allows.

**Validates: Requirements 2.9, 2.10**

### Property 138: A Passage's own tempo is its span tempo

For any Beat_Map and any Passage on it, `passageTempo` equals 60 × beats / (end − start), where beats is the Passage's interval count (16, 32 or 48), folded by repeated doubling or halving into 60 to 180 BPM while keeping the Passage's ends on beats.

**Validates: Requirements 3.1, 3.3**

### Property 139: The Session_Tempo is the rounded median of the candidate span tempos, chosen first

For any set of Role-qualifying candidate Passages, `chooseSessionTempo` returns the median of their span tempos rounded to the nearest whole BPM, independent of which Passages are later assigned, and the result is always an integer from 60 to 180.

**Validates: Requirements 3.2, 3.8**

### Property 140: Every chosen Passage is within 1% of the Session_Tempo, or its Role is marked to stretch

For any Role and any set of candidate Passages for it, the Passage `planTempo` finally assigns that Role has a Stretch_Ratio between 1/1.01 and 1.01 whenever any candidate for that Role has one; otherwise the closest candidate is used, the Role is marked `mustStretch` and its Lanes are locked so the Scene stretches them to the Session_Tempo, while every other Lane stays unlocked at rate 1.

**Validates: Requirements 3.4, 3.5, 3.6**

### Property 141: No synth part, patch or chords ever appear

For any StarterInput, every Scene of the built Starter has an empty `parts` list, the Starter's `patches` list is empty, and no Section of its Song has a `chords` field.

**Validates: Requirements 4.1, 4.2, 4.3, 4.6**

### Property 142: Drum patterns follow the Light_Kit shape

For any Starter (usable Beat_Lane or Fallback), the Intro and Break Scenes' drum patterns have no hits, the Verse and Chorus Scenes' patterns have kick only on steps 0 and 8 (plus step 10 allowed in the Chorus), snare or brush only on steps 4 and 12, hats only on even steps, and no open-hat or clap hit anywhere.

**Validates: Requirements 5.1, 5.2, 5.4, 8.5**

### Property 143: The drums strip never exceeds Starter_Drums_Level

For any Starter built from a usable Beat_Lane, the Mix's `drums` strip level is at or below `Starter_Drums_Level`; for a Fallback_Starter, no `drums` strip is set at all.

**Validates: Requirements 5.3, 8.5**

### Property 144: Pad steps live only in the Break, on Bar boundaries, in order

For any Starter, the Intro, Verse and Chorus Scenes' `padSteps` rows are entirely empty, and the Break Scene's `padSteps` row has entries only on steps divisible by 16, naming slices of the Break's own Passage in non-decreasing order.

**Validates: Requirements 6.1, 6.2, 6.3, 6.6**

### Property 145: Section Bar counts are whole multiples of their Passage, repeated at most twice

For any FormPlan, every Section's Bar count is a positive whole multiple of its Scene's Passage_Length in Bars, and no Passage is repeated more than twice in a row (no Section's Bars exceed twice its Passage_Length).

**Validates: Requirements 7.1, 7.2, 7.8**

### Property 146: A Starter never exceeds the Song's own limits

For any FormPlan and any combination of Passage_Lengths, the resulting Song has at most `MAX_SECTIONS` Sections and at most `MAX_TOTAL_BARS` Bars.

**Validates: Requirements 7.7**

### Property 147: No usable Beat_Map anywhere builds a Fallback_Starter

For any StarterInput in which no Lane's Beat_Map is usable, `buildStarter` returns a Starter with `fallback: true`, built by the Fallback path.

**Validates: Requirements 8.1**

### Property 148: The Fallback tempo follows the stems' tempo, or the input tempo

For any Fallback_Starter input, the Session_Tempo equals the median of the stems' `tempoBpm` values (folded into 60 to 180 as Property 138 folds a Passage tempo) when at least one stem has one, and otherwise equals the StarterInput's own `tempo`.

**Validates: Requirements 8.2, 8.3, 8.8**

### Property 149: Fallback Passages are whole beats aligned to the record's start

For any Fallback_Starter, every Scene's Passage length is a whole number of beats at the Session_Tempo from 4 to 32, and its start is 0 or a time that some stem's `tempoBpm` places on a whole beat from the start of the record.

**Validates: Requirements 8.4, 8.7**

### Property 150: Building is deterministic and pure

For any StarterInput and Take_Number, building the Starter twice yields field-for-field equal results, and the input is left unchanged.

**Validates: Requirements 9.4**

### Property 151: Takes 1 to 8 are mostly distinct

For any record whose Beat_Lane holds at least 160 beats, building Takes 1 to 8 yields at least 6 of the 8 Starters differing in at least one Scene's Passage.

**Validates: Requirements 9.6**

### Property 154: A loop's period fits its Bars at the Session_Tempo

For any usable Beat_Map and any Starter built from it, every Role that is not `mustStretch` has a loop period (end − start) that differs from Bars × 240 / Session_Tempo by at most 1%.

**Validates: Requirements 3.4, 3.9**

## Producing `notes.md`'s passage/tempo/stretch list (user note 2)

### What is produced

After Checkpoint A (Part A's code and property tests pass), `.kiro/specs/better-songs/notes.md` gets a short section listing, for Take 1 and Take 2 on each of Down Home Blues, Cecilia and Sweet Georgia Brown: the Role, the Passage's start and end time (seconds, from the real Beat_Map), its length in Bars, its own tempo, the Session_Tempo chosen for that Take, and the Stretch_Ratio. Twenty-four lines total (3 records x 2 takes x 4 roles), plus the Session_Tempo and the record's own `tempoMap.medianBpm` for comparison.

### How it is produced

A new one-off script, `scripts/dev/better-songs-picks.ts`, run once by hand (never by CI, never by `npm test`):

1. For each of the three records, read `pipeline/work/<id>/state.json` directly from disk with `node:fs` (this script is `tsx`-run, under `tsconfig.cli.json`'s `scripts` include, so it may use Node I/O; it is not part of `src/app/audio/` and is never imported by the app).
2. Read `tempoMap.beats` as the Beat_Lane's Beat_Map (the pipeline stores one tempo map per side, shared by every stem — Research finding 1). Read each stem's decoded loudness by loading its `.wav` file with a small WAV-reading helper (reusing `src/app/audio/wav.ts`'s format knowledge for the header layout, read-only; no new runtime dependency) and running it through `beatEnergies`/`loudnessProfile` from the real `src/app/audio/loudness.ts`.
3. Call the real `chooseBeatLane`, `allPassages`, `assignRoles`, `planTempo` and `planForm` (imported straight from `src/app/audio/`, not re-implemented) with this real data, for `take: 1` and `take: 2`.
4. For each chosen Passage, compute a loop-drift column: the loop period at the Session_Tempo against its Section's bar length. The loop period is the Passage's real duration (`end - start`, which is what an unlocked loop plays). The Section's bar length is `Bars × 4 × 60 / Session_Tempo`, with Bars the Passage's Bar count. The column prints loop period minus bar length in milliseconds and as a percentage of the bar length, for Take 1 and Take 2 of all three records, so drift is visible.
5. Print the table and append it to `notes.md` under a `## Picks checked against the real beat maps` heading, with a line naming the exact command run and the date.

### If the real beat maps are unreachable

`pipeline/work/` is git-ignored (Structure rule) and may be absent on another machine or in CI. The script first checks for the three `state.json` files and the stem `.wav` files with `fs.existsSync`. If any are missing:

- The script does **not** fail or exit non-zero; it prints a one-line notice ("real beat maps not found locally; see fixture section") and falls back to three small, hand-built fixture beat maps shaped like each record (same approximate BPM and duration as read once from this machine's `pipeline/work/`, hard-coded as literals in the script, not read from disk), clearly labelled as fixtures in the `notes.md` output.
- `notes.md` records which of the two cases happened, so a reviewer on another machine is not misled into thinking the fixture numbers are measurements.
- This script is a one-time, hand-run developer tool (like `scripts/capture-starter-golden.ts`), not a test; it is never added to `npm test`, `npm run typecheck`'s include list beyond the existing `scripts/**` coverage, or CI, so its availability never blocks `npm test` passing.

### Deciding `VOICE_PRESENT_FRACTION` and `Starter_Drums_Level`

The same script prints, for each record, the voice Lane's 90th-percentile Bar RMS and the quietest/loudest Bar RMS, so the chosen `VOICE_PRESENT_FRACTION = 0.35` can be checked: does it place the record's actual instrumental intro (when one exists, e.g. a count-in or a band-only opening bar) below the line, and the verse's sung bars above it? The script also prints, for a `drums` strip at `Starter_Drums_Level = -9` dB against each Lane's own default 0 dB level, the resulting gain ratio (about 0.35x), confirming it sits under a full-level Lane as Requirement 5.3 and the Glossary's "at most half of the Mix's full level" both ask. Both constants are defined once in `src/app/audio/loudness.ts` (`VOICE_PRESENT_FRACTION`) and `src/app/audio/starter.ts` (`STARTER_DRUMS_LEVEL`), not duplicated, and the script imports them rather than restating their values.

## Module layout (Part A)

| Module | Kind | New/changed | Notes |
|---|---|---|---|
| `src/app/audio/loudness.ts` | pure | new | `beatEnergies`, `barRms`, `loudnessProfile`, `percentile90`, `isVoicedBar`, `VOICE_PRESENT_FRACTION` |
| `src/app/audio/passages.ts` | pure | new | `BeatLane`, `isUsableBeatLane`, `chooseBeatLane`, `passagesOfLength`, `allPassages`, `passageTempo`, `tempoFold`, `stretchRatio` |
| `src/app/audio/starterRoles.ts` | pure | new | `RoleCandidate`, `Role`, `assignRoles` |
| `src/app/audio/starterTempo.ts` | pure | new | `TempoPlan`, `chooseSessionTempo`, `planTempo` |
| `src/app/audio/starterForm.ts` | pure | new | `FormPlan`, `planForm` |
| `src/app/audio/starter.ts` | pure | rewritten | `buildStarter`, `buildFallbackStarter` (internal), `StarterInput`, `Starter`, `STARTER_SCENE_NAMES`, `STARTER_DRUMS_LEVEL` |
| `src/app/audio/starterBanks.ts` | pure | unchanged | still called by `starter.ts` for `banks` |
| `src/app/audio/starterChords.ts`, `src/app/audio/starterTake.ts` | pure | kept, mostly unused | pattern tables stay live for `variation.ts`; `starterChords`/`bassPart`/`melodyPart`/`takePlan`'s lead/bass/melody fields become dead code, removed in a later cleanup, not this spec |
| `src/app/engine/laneLoudness.ts` | engine | new | `measureLoudness`, the one cache; touches `AudioBuffer` only, never `AudioContext` |
| `src/app/screens/SeanceTable/SeanceTable.tsx` | engine/UI | changed | `starterLanes` passes `beats`/`energies`; calls `measureLoudness` |
| `src/app/screens/SeanceTable/useScenes.ts` | engine/UI | changed | `applyStarter` carries `starter.mix`/`starter.tempo` into the table and the Undo snapshot |

Every pure module lives under `src/app/audio/`, imports no DOM, `AudioContext`, Tone or wavesurfer, and is added to `tests/app/audio/purity.test.ts`'s file list (it already globs `src/app/audio/*.ts`, so the five new files are picked up automatically; no edit to that test's list is needed, only confirmation it still passes).

## How the starter carries a Mix

Today's `Starter` has no `mix` field; the Mix a starter writes is new. `buildStarter` returns `mix: DeskMix` built with `withStrip(DEFAULT_MIX, "drums", { level: STARTER_DRUMS_LEVEL })` (reusing the existing `deskModel.ts` helper, which already normalises and sorts strips — no new Mix-building code). The Fallback_Starter returns `mix: DEFAULT_MIX` unchanged (no `drums` strip at all, Requirement 8.5).

The three consumers that must apply it:

1. **`onSummonStarter` / `applyStarter`** (`useScenes.ts`): after writing `scenes`/`song`/`banks` as today, it calls `project.setMix?.(starter.mix)` and `table.setTempo(starter.tempo)` (the same `setTempo` the tempo-lock UI already calls, so every locked Lane re-folds to the new Session_Tempo through the existing `lockFor` path — no new tempo-application code). The Undo snapshot (`setUndo({ kind: "project", ... })`) gains `mix: mixRef.current` and `tempo: tempoRef.current` fields, restored by the existing Undo branch alongside `scenes`/`song`/`banks`.
2. **`starterFile`** (`SeanceTable.tsx`): copies `mix: starter.mix` and `tempo: starter.tempo` into the `ProjectFile` literal it builds, next to the existing `scenes`/`song`/`banks` copies.
3. **`tests/app/audio/starterSongs.ts`** (the shared builder used by `song-sharing`'s tests and the Worker test): its `build()` function already returns a `ProjectFile`; it gains the same two fields from `starter.mix`/`starter.tempo`, keeping `starterSongsPost.test.ts` and `starterSongsShareable.test.ts` passing unchanged in behaviour (Requirement 10.8).

No change to `DeskMix`, `mixSchema.ts` or `ProjectFileV4`/`V5`'s shape: `mix` and `tempo` are already fields of `ProjectFile`; only who writes them at starter time changes.

## Exact old tests to update, with their `notes.md` lines (Requirement 10)

| Test / rule | Change | `notes.md` line (file, exact wording) |
|---|---|---|
| `tests/app/P45-starter-arrangement.property.test.ts` (song-builder, `P45-starter-arrangement`) | Replace the key/snap/range/bass-melody assertions with checks that every Scene has empty `parts`, every Section has no `chords`, and the Lane/Break/determinism assertions are kept for the new shape (4 Scenes, Passage-based `phrase`, 6 Sections). | `.kiro/specs/song-builder/notes.md`: "better-songs superseded P45-starter-arrangement: the starter's melody/bass/key rules were replaced by Requirements 1-8 of better-songs (passage cutting, role assignment, light drums, no synth)." |
| `tests/app/P55-starter-banks.property.test.ts` (the-program R7) | No change to `buildStarterBanks` itself; this test is unaffected (banks still come from Lanes, unchanged — Requirement 6.5). Confirmed passing, not superseded. | *(none needed — not superseded)* |
| `tests/app/P65-starter-chords.property.test.ts` (first-visit R2) | Replace with a property that `buildStarter`'s Song has no `chords` field on any Section, and that `starterChords`/`bassPart`/`melodyPart` are not called from `starter.ts` (a source-text check, as `shelf-wiring.test.tsx` already does for other wiring facts). | `.kiro/specs/first-visit/notes.md`: "better-songs superseded P65-starter-chords: the starter no longer carries a chord plan or a bass line; R2's 'every starter bass follows the chords' is replaced by better-songs Requirement 4 (no generated melody or bass)." |
| `tests/app/P68-starter-whole-cycles.property.test.ts` (song-form-polish R1) | Replace the cycle-boundary assertions with Property 145/146's Section Bar-count and Song-limit checks over `planForm`. | `.kiro/specs/song-form-polish/notes.md`: "better-songs superseded P68-starter-whole-cycles: 'whole cycles' is replaced by better-songs Requirement 7 (Section Bars are a whole multiple of the Scene's Passage length, repeated at most twice)." |
| `tests/app/P89-take-one-unchanged.property.test.ts` + `tests/app/audio/starterGolden.test.ts` (song-shelf R6) | Both retired: Take 1 is no longer frozen (assumption confirmed at review). `starterGolden.test.ts` is replaced by a new golden captured from the new `buildStarter` (via a rerun of `scripts/capture-starter-golden.ts` against the new code), and `P89` is replaced by Property 150 (determinism) run for every take including 1. `tests/app/audio/starterLegacy.ts` is deleted (it existed only to anchor the frozen Take 1; Requirement 10.2 replaces, not keeps, the golden). | `.kiro/specs/song-shelf/notes.md`: "better-songs superseded P89-take-one-unchanged and replaced starter-take1-golden.json: Take 1 is no longer frozen; the new golden reflects the Requirement-1-to-8 starter, and `starterLegacy.ts` was deleted." |
| `tests/app/P90-take-deterministic.property.test.ts` | Kept, re-pointed at the new `buildStarter`'s shape (Property 150 is this property, restated for the new fields `mix`/`tempo`/`fallback` in the equality check). | `.kiro/specs/song-shelf/notes.md`: "better-songs changed P90-take-deterministic to compare the new Starter shape (adds mix, tempo, fallback; drops noKey, patches stays []) under better-songs Requirement 9.4." |
| `tests/app/P91-takes-distinct.property.test.ts` | Kept, re-pointed at Property 151 (Passage-based distinctness instead of serialized-arrangement distinctness, since there is no bass/melody/pad-pick left to vary). | `.kiro/specs/song-shelf/notes.md`: "better-songs changed P91-takes-distinct to check Passage choice and drum-variant distinctness across Takes 1-8 under better-songs Requirement 9.6, replacing the bass/melody/pad-pick distinctness the old starter had." |
| `tests/app/P92-take-invariants.property.test.ts` | Kept, re-pointed: drop the chord/note/key-range assertions (no longer applicable), keep and extend the Section/Bar/Lane/Pad/Project-validity assertions using Properties 141-146. | `.kiro/specs/song-shelf/notes.md`: "better-songs changed P92-take-invariants to drop the chord and note-range checks (the starter has neither) and keep the Section, Bar, Lane, Pad and Project validity checks under better-songs Requirements 7 and 9." |
| `tests/app/audio/starter.test.ts` | Rewritten for the new `CHECK` fixture (a record with a real-shaped Beat_Map) and the new Scene/Section/Mix/tempo shape; the `first-visit: the starter's chords` describe block is deleted (no chords exist to test). | *(covered by the song-builder and first-visit lines above; this file carries no independent spec rule of its own)* |
| `tests/app/audio/starterTake.test.ts` | The `Variant_Table`/preset-id/8-distinct-takes assertions that depend on melody/bass presets are removed; the drum-variant-table assertions are kept (Requirement 5.5, 9's drum variants still exist). | *(covered by the song-shelf line for P91 above, since this file supports that property)* |
| `tests/app/components/Polish.test.tsx` ("shows at least one punched cell of the starter's Upright bass line") | This test asserts a bass part exists; since Requirement 4 removes all synth parts, this specific assertion no longer applies to a starter-built scene. Replaced with a hand-built `SynthPart` fixture (as the file's other Melodic_Roll tests already use), so the test still exercises `MelodicRoll` without relying on `buildStarter` producing a bass. | *(no spec `notes.md` line needed: this is a component test exercising `MelodicRoll`, not a starter-behaviour rule; the change is recorded only in this spec's own `notes.md`)* |
| `tests/app/components/starter-wiring.test.tsx` (`"Starter summoned: ... no key known, chromatic notes"` announcement) | The announcement text drops ", no key known, chromatic notes" (there is no key-dependent synth left to announce); replaced with the Session_Tempo in the announcement, e.g. `"Starter summoned: 4 scenes, N bars, M BPM"`. | *(recorded only in this spec's own `notes.md`, Requirement 19.9)* |

`tests/worker/starterSongsPost.test.ts`, `tests/app/audio/starterSongsShareable.test.ts` and `tests/app/generators.ts` (`starterInput`, `starterInputFull`) are **not** in this table: they are unaffected in shape (Requirement 10.8, 10.9) and only need the `mix`/`tempo` fields threaded through, which is a mechanical follow of the `Starter`/`ProjectFile` type change, not a rule change.

## Error Handling

Part A's pure modules take already-validated shapes (a `StarterInput` the caller builds); there is no user-facing error path inside them. Every function is total over its typed domain:

- `chooseBeatLane` returns `null` rather than throwing when no Lane qualifies; `buildStarter` reads that and switches to `buildFallbackStarter` (Requirement 8.1). This mirrors today's `phraseUsable`/`lead` null-handling style in `starter.ts`.
- `allPassages` returns an empty array for a Beat_Map too short to hold even one 16-beat Passage; `assignRoles` then falls back through "nearest Passage inside the Beat_Map" (Requirement 2.9) down to treating the Lane as unusable, which `buildStarter` catches as "no usable Beat_Lane after all" and also routes to the Fallback path — so a record with, say, 20 beats (usable per the Glossary's `>= 33` rule only applying to the chosen Lane, but too short for even one Passage) still gets a playable Starter, never a thrown error or an empty Scene.
- `planTempo`'s per-Role "no candidate in range" branch (Requirement 3.6) sets `mustStretch[role] = true` instead of throwing; `buildStarter` reads that flag and sets `locked: true` only on that Role's Scene Lanes, so the existing engine stretch path (Research finding 2) takes over. All other Scenes' Lanes stay unlocked at rate 1. There is no new error state.
- `measureLoudness` (engine) is called only on an already-decoded `AudioBuffer`; a Lane with no `beats` is simply left out of `energies` in `starterLanes()` (the `?? undefined` pattern already used for `rms`/`slices` today), and `buildStarter` treats a lane lacking `energies` as contributing no Loudness_Profile data, never as an error.
- No new exception type is introduced. `buildStarter` keeps its existing contract of never throwing for a well-typed `StarterInput` (as today's `presetPatch` throw-on-missing-preset is removed entirely, since no preset is ever requested).

## Testing Strategy

### Part A: unit and property tests

**Property tests** (fast-check, minimum 100 iterations each, named `P<N>-<slug>.property.test.ts` under `tests/app/`, each tagged with a comment `// Feature: better-songs, Property <N>: <text>` and a `**Validates: Requirements ...**` line as the existing property tests already do):

- `P129-passages-on-beat-map.property.test.ts` through `P151-takes-mostly-distinct.property.test.ts`, one file per property above (23 files, P129-P151).
- A shared generator module addition, `tests/app/generators.ts`'s `starterInputFull`, gains a realistic Beat_Map arbitrary (a strictly increasing array built from a random tempo and jitter, 33 to 2000 beats) and a Loudness_Profile arbitrary (an array of non-negative numbers with an injected "quiet run" and "loud run" for the Role-condition properties, Properties 133-136), kept in `tests/app/generators.ts` per the repository's one-shared-generators-file convention rather than a new file.

**Unit tests** for the concrete, non-universal facts (Requirement 7.3-7.6's exact shapes, the Fallback's exact constant boundaries, the Mix/tempo wiring in `useScenes.ts`):

- `tests/app/audio/starterForm.test.ts`: the default, blues and 8-Bar-Intro/Break shapes of `planForm` with literal expected outputs (Requirement 7.3, 7.4, 7.5, 7.6).
- `tests/app/audio/starter.test.ts` (rewritten): the `CHECK` fixture's four Scenes, Mix, tempo and `fallback: false`, plus the "no usable Beat_Map" and "no stems have tempoBpm" Fallback edge cases (Requirement 8.1-8.8) as concrete examples.
- `tests/app/components/starter-wiring.test.tsx` (updated): the new announcement text, and that `applyStarter` calls `table.setTempo` and `project.setMix` exactly once per summon, with the previous Mix and tempo recoverable through Undo.
- `tests/app/engine/laneLoudness.test.ts` (new, small): calling `measureLoudness` twice on the same `AudioBuffer` and `beats` returns the same object or an equal result without a second pass (a spy on `beatEnergies` call count, proving the `WeakMap` cache works) — one example test is enough for a caching mechanism (not amenable to PBT per the workflow's guidance on side-effect/caching code).

**Minimum-iteration configuration**: every new property test uses `fc.assert(fc.property(...), { numRuns: 100 })`, matching the existing property tests in this repository (`P45`, `P55`, etc. already use 100).

### Part B: unit and snapshot-style tests (PBT not applicable)

The Section_Strip and Passage marks are presentational, pure-function-of-props React components rendering structured text and SVG/CSS layers; per the workflow's PBT-applicability guidance this is "UI rendering and layout," so PBT is skipped for Part B and the Correctness Properties section above does not include Part B properties. Testing instead uses:

- `tests/app/screens/SongPage/SectionStrip.test.tsx` (new): example tests for a Project with no Sections ("This song has no sections yet."), a Section naming its unmuted Lanes and "drums", a Section referring to a missing Scene ("empty scene", withheld style), and the `aria-current` highlight toggling with the playing Section — one unit test per Requirement 11 acceptance criterion (11.1-11.11), as the existing `DanceCard`/`Program` component tests already do for comparable read-only strips.
- `tests/app/screens/SongPage/PassageMarks.test.tsx` (new): a Scene with a `phrase` draws one labelled mark at the right position on the waveform's layer; a Scene with no `phrase` draws none and throws nothing (Requirement 12.1-12.6), following the same snapshot-free "render then assert on the tree" style as `tests/app/components/Polish.test.tsx`.
- `tests/app/screens/SongPage/SongPage.test.tsx` and `SongPageTable.test.tsx` (existing, extended): the Play/Stop/"Make your own"/"Why it's free" controls and the no-store-before-activation rule (Requirement 13.1-13.3) are already covered; new assertions confirm the Section_Strip and Passage marks appear without changing those existing behaviours.
- `scripts/check-browser.ts` gains the Song_Page at the three Viewport_Sizes (Requirement 13.4, 17.7), extending its existing size-sweep rather than adding a new script.

### Part C: unit tests (PBT not applicable)

The Shape_Panel is a disclosure (open/closed UI state) and the Simple_Arrange split is layout — both are the "UI rendering and layout" and "configuration/local state" categories the workflow marks as PBT-inapplicable, except for one pure function: the Shape_Flag's read function, which is a small parser of a stored string and does meet PBT's "for all inputs" bar.

- **One property test**, `tests/app/P152-shape-flag-strict-read.property.test.ts`: for any string value a malicious or stale localStorage might hold, the Shape_Flag read function returns "closed" for every value except the exact stored-open string, matching Requirement 15.11 exactly (this is the one Part C acceptance criterion with a genuine "for all inputs" shape; it becomes **Property 152**, documented here rather than in the main list above because it belongs to Part C's own increment and its own task list, not Part A's Friday deadline).
- `tests/app/lib/storageKeys.test.ts` (extended): the new `shapeFlagKey`/read/write functions round-trip through a fake storage, and return "closed" when storage throws (Requirement 15.4, 15.6).
- `tests/app/components/ShapePanel.test.tsx` (new): `aria-expanded`/`aria-controls`, tab-order removal while closed (Requirement 15.8), Enter/Space toggling when the header has focus (Requirement 17.4), and that it holds exactly the form buttons, Program and mix desk and nothing else (Requirement 15.2).
- `tests/app/screens/SeanceTable/arrange-simple.test.tsx` (new): the default body shows only the Song_Shelf, the primary button and "Share" (Requirement 14.1); an empty song shows "Summon a starter" and no "Play song"; a song with Sections shows "Play song" exactly once and no "Summon a starter" (Requirement 14.2, 14.3); and the Seance_Guide's "summon" step focuses "Summon a starter" when the song is empty and the shelf's "Write another take" otherwise, and opens the panel when a step's target is inside it (Requirement 16.1-16.5).
- `scripts/check-browser.ts` gains Simple_Arrange and the open panel at the three Viewport_Sizes (Requirement 17.1, 17.7).

## Part B design: the shared page shows the song (Requirements 11 to 13)

### Components

- **`src/app/screens/SongPage/sectionStripText.ts`** (pure): one function, `sectionStripCells(project: ProjectFile): readonly SectionCell[]`, where `SectionCell = { index: number; sceneName: string; bars: number; spirits: readonly string[]; hasDrums: boolean; missingScene: boolean }`. It applies a Section's `trackMutes` and solo rule (Requirement 11.3) to the Scene's `lanes`, using the same Stem_Kind label lookup `trackGlow.ts`/`sceneLabel.ts` already expose (no new label logic). This is the pure function Requirement 11.12 asks for.
- **`src/app/screens/SongPage/SectionStrip.tsx`** (presentational): renders `sectionStripCells(project)` as the dance-card-styled row (design-language's "dance card" motif, tokens only), highlighting the cell matching the live `sectionIndex` from `SongPlayerState` with `aria-current="true"`, and rendering "This song has no sections yet." when the list is empty (Requirement 11.10). It is read-only: no prop it accepts can mutate `project` (Requirement 11.11).
- **`src/app/screens/SongPage/PassageMarks.tsx`** (presentational): for each Lane's waveform (reusing `Lanes.tsx`'s existing `surfaceFor` slot, Research finding on `Lanes.tsx`'s per-lane overlay mechanism — no change to `Lanes.tsx` itself), draws a labelled band at the fraction of the waveform the Scene's `phrase` covers (using the existing `playheadFraction` maths from `src/app/audio/playhead.ts` for the position-to-fraction conversion, reused rather than reimplemented), coloured and labelled by the owning Scene's name; highlights the playing Section's mark while the song plays; draws nothing for a Scene with no `phrase` (Requirement 12.1-12.5).
- **`SongPageTable.tsx`** (changed): passes `surfaceFor={(lane) => <PassageMarks ... />}` to `Lanes`, and renders `<SectionStrip project={project} sectionIndex={songState.sectionIndex} playing={songState.playing} />` above or below the lanes, inside the existing `<section className="sp-table">` (no change to its read-only/no-audio-before-Play contract, Research finding on `SongPageTable.tsx`'s existing comment block explaining that contract).

### Data flow

No new data model: `sectionStripCells` and `PassageMarks` read only the already-loaded `ProjectFile` (`project.song`, `project.scenes`) and the already-existing `SongPlayerState.sectionIndex`/`.playing`. Nothing is fetched, stored or written; Part B is pure rendering of data Part A (or any earlier starter, or a hand-built Project) already produces.

## Part C design: a simpler Arrange (Requirements 14 to 18)

### Components

- **`src/app/lib/storageKeys.ts`** (extended): `shapeFlagKey(): string` returning the fixed key `"gramophantom.shape.open"` (shared across records, Requirement 15.7, unlike `projectKey`/`setAsideKey` which are per-record), plus `readShapeFlag(storage: StorageLike | null): boolean` and `writeShapeFlag(storage: StorageLike | null, open: boolean): void`, following the exact try/catch-and-default-closed shape `guideFlag.ts` already uses (Requirement 15.6).
- **`src/app/screens/SeanceTable/ShapePanel.tsx`** (new, presentational): a disclosure wrapping `FormBar`, `Program`, `SectionEditor` and `MixPanel` (today's existing components, unmoved, just re-parented), with `aria-expanded`/`aria-controls`, an `inert`/`hidden` attribute (or `display: none` via a token-based class) removing its contents from the tab order and accessibility tree while closed (Requirement 15.8), and the open/closed state lifted to `SeanceTable.tsx` so the Guide (below) can open it imperatively.
- **`src/app/screens/SeanceTable/SeanceTable.tsx`** (changed): the `st-arrange` block is split into the always-shown Simple_Arrange group (`SongShelf`, one primary button per Decision D7: "Summon a starter" (the existing starter flow) while the active song has no Section, otherwise "Play song" lifted out of `Program`'s `headerSlot`, so "Play song" appears once; and `ShareControl`) and a `<ShapePanel>` wrapping everything else that is in today's `st-arrange` body (`FormBar`, `Program`'s grid parts, `SectionEditor`, `MixPanel`). The `guideShown`/`GUIDE_TARGETS` mechanism gains one step: when `onGuideStep` resolves a target inside the closed panel, it calls the panel's open setter before the existing `requestAnimationFrame`-based focus code runs (Requirement 16.1), and does not call `writeShapeFlag` (Requirement 16.2 — only the user's own toggle persists). The "summon" step focuses the primary "Summon a starter" button while the song is empty, otherwise the Song_Shelf's "Write another take" button (Requirement 16.5).

### Decision D7 detail (resolved)

Simple_Arrange shows "Summon a starter" as its primary button only while the active song has no Section, and it runs the existing starter flow. Once the song has Sections, the primary button is "Play song" (the only "Play song" on the screen), and a new take comes from the Song_Shelf's own "Write another take", which makes a new song through `writeTakeNow`. Simple_Arrange has no replace-with-confirm button once a song exists, so `askProgramStarter` is not reachable from it. The Undo behaviour of the existing paths (Hear_Intent, `writeTakeNow`) is unchanged (Requirements 14.2 to 14.4).

## Risks and open questions

1. **Stretch_Ratio accuracy and loop drift (Research finding 2; tightened in Part A2).** Part A2 replaced the 3% window with a 1% span-tempo window and chooses the Session_Tempo first, so an unlocked loop's period stays within 1% of its Bars (Property 154, about 20 ms on a 2 s Bar). The text below describes the Part A window (0.97 to 1.03) and now applies only to its `mustStretch` part. Lanes are unlocked at rate 1 except for a `mustStretch` Role, so an unlocked loop plays the exact Passage and its period is the Passage's real duration. That duration differs slightly from `Bars × 4 × 60 / Session_Tempo` when the Passage's own tempo is not the Session_Tempo (ratio within 0.97 to 1.03 means up to 3% drift, about 60 ms on a 2 s Bar), and the picks script prints this drift per Passage. The remaining text of this item applies only to a `mustStretch` Role. The engine locks a Lane's stretch rate from the stem's *overall* `tempoBpm`, not a Passage's own local tempo. For a record whose tempo drifts, a Passage chosen because its own local Stretch_Ratio is near 1.0 may still play at the stem's overall rate, which can differ. This is flagged in Decision D7's neighbourhood as a known limitation, not fixed in Part A (fixing it would mean per-Passage rate scheduling in `tableCore.ts`, out of scope for "keep Part A as small as possible"); Requirement 3.6's "stretch it to the Session_Tempo" is implemented via the existing Lane-lock mechanism, which is the best available tool without an engine change.
2. **Timing of `measureLoudness` at summon time (user note 1).** If, once implemented, measuring a freshly-decoded Lane's loudness at the moment "Summon a starter" is pressed costs more than about 100 ms for a typical record (a few hundred thousand samples per Bar-width window), the eager "measure once per Lane when the lane finishes decoding" path should be added: a `useEffect` in `SeanceTable.tsx` watching `table.getBuffers()`/track status transitions to `"ready"`, calling `measureLoudness` early and relying on the same `WeakMap` cache so the later `starterLanes()` call is free. This design defers that addition until the timing is measured (via the same `better-songs-picks.ts` script, timed with `performance.now()`), to keep Part A's diff minimal; it is called out here so a slow first starter is not a surprise.
3. **`starterChords.ts`/`starterTake.ts` dead code (Decision D8).** Leaving `starterChords`, `bassPart`, `melodyPart` and `takePlan`'s lead/bass/melody/pad-pick fields in place but uncalled satisfies Requirement 10.3 without a wider diff, but leaves code that nothing exercises except `starterTake.test.ts`'s now-trimmed assertions. A follow-up cleanup task (outside this spec, consistent with "no unrequested refactors") can remove them once Part A has shipped and nothing regresses.
