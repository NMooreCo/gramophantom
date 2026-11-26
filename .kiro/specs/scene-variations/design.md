# Design Document: Scene Variations

## Overview

Scene_Variations adds one pure module, `src/app/audio/variation.ts`, that turns a Source_Scene into a related but different Scene — a Variation — and three small UI surfaces that call it: a Variation_Panel on the Scene_Strip ("Write a variation", five Aspect checkboxes, a Strength group, "Another"), a "Vary the repeats" button in the Program_View, and the glue that writes the result into a Scene_Slot the same way `useScenes` already writes one.

A Variation is stored as an ordinary `Scene` (Requirement 6.1). Nothing about the Bounce, the live graph, the Project_File schema or `validateProject` changes: the module only ever produces values that the existing Scene and Project types already accept, so the whole feature is additive at the edges `useScenes`, `SceneStrip` and `Program` already expose.

Everything lives in the Seance_Chunk (Requirement 8): `variation.ts` is imported only from new screen files that are themselves reachable only from `SeanceTable.tsx`, matching the pattern mixing-desk used for `deskGraph.ts` and the Program used for its own audio modules.

## Architecture

```mermaid
flowchart TD
    subgraph Pure["src/app/audio/ (pure)"]
        VM[variation.ts]
        SM[sceneModel.ts]
        RN[rollNotes.ts]
        SC[scale.ts]
        ST[starterTake.ts tables]
        PL[patchLibrary.ts]
        PR[prng.ts]
    end
    subgraph Screen["src/app/screens/SeanceTable/ (impure glue + UI)"]
        UV[useVariations.ts]
        VP[VariationPanel.tsx]
        PB["Program.tsx (Vary the repeats button)"]
        US[useScenes.ts]
        UPJ[useProject.ts]
    end
    VM --> SM
    VM --> RN
    VM --> SC
    VM --> ST
    VM --> PL
    VM --> PR
    UV --> VM
    UV --> US
    UV --> UPJ
    VP --> UV
    PB --> UV
```

`variation.ts` imports only other files already under `src/app/audio/`: `sceneModel.ts` (Scene, SCENE_LETTERS, MAX_NAME, isEmptyScene), `rollNotes.ts` (SynthPart, RollNote, MIN_PITCH, MAX_PITCH, rollSteps), `scale.ts` (scaleRows, snapToScale), `grid.ts` (DRUM_VOICES, STEPS, emptyPattern), `padStepRow.ts` (PadStepRow, PadRef, resolvePadRef), `padBank.ts` (PadBank, FilledPad), `starter.ts` (BASS_RANGE, MELODY_RANGE), `starterTake.ts` (INTRO_PATTERNS, VERSE_PATTERNS, CHORUS_PATTERNS, DrumHits), `patchLibrary.ts` (LibraryEntry, libraryOf), `patchSchema.ts` (Patch), `recordKey.ts` (RecordKey) and `prng.ts` (hashSeed, mulberry32). It imports nothing from `src/app/engine/`, `src/rights/` or any screen file, and does no I/O, touches no clock and calls no `Math.random` (Requirement 3.1).

`useVariations.ts` is the only impure caller. It sits beside `useScenes.ts` at the same layer: it reads and writes Scene_Slots and the Song through the same setters `useScenes`/`useProject` already expose, and it owns the Variation_Panel's own Undo bookkeeping (Requirement 1.9, 4.5, 5.8) separately from `useScenes`'s existing Undo slot, because the two Undo stories (Scene actions vs. Variation actions) never need to replace each other mid-flight and keeping them apart avoids reworking the existing `UndoSlot` union and its five call sites.

## Components and Interfaces

### Pure module: `src/app/audio/variation.ts`

```ts
export type Aspect = "melody" | "bass" | "drums" | "pads" | "sound";
export const ASPECTS: readonly Aspect[] = ["melody", "bass", "drums", "pads", "sound"];

export type Strength = "subtle" | "clear" | "bold";
export const ASPECT_BUDGET: Readonly<Record<Strength, number>> = { subtle: 1, clear: 2, bold: 5 };

export interface VariationInput {
  readonly seed: number; // 0..4294967295
  readonly aspects: ReadonlySet<Aspect>; // the ticked Aspect_Choices
  readonly strength: Strength;
  readonly key: RecordKey | null; // null means the Effective_Key is C major
  readonly banks: readonly PadBank[];
  readonly library: readonly LibraryEntry[]; // the Patch_Library entries (the producer's saved Patches and the Factory_Presets); the Sound algorithm orders them itself, the producer's own saved Patches first and the Factory_Presets after, whatever order libraryOf returns
}

export type VariationOutcome =
  | { ok: true; scene: Scene; changed: ReadonlySet<Aspect>; usedPatches: ReadonlySet<string> }
  | { ok: false; reason: "no-change" };

/**
 * Tries the given seed, then up to seven more (seed, seed+1, ... mod 2^32 is not used; instead each
 * retry re-hashes with hashSeed("retry", seed, attempt) per Requirement 3.12) until one produces a
 * Scene that differs from `source`, or all eight are exhausted.
 */
export function writeVariation(source: Scene, input: VariationInput): VariationOutcome;

/** Requirement 1.4, 1.5: the next free name built from existing Scene names. */
export function nextVariationName(baseScene: Scene, existingNames: readonly string[]): string;

/** Requirement 3.14 helper, exposed for the property tests: which Aspects *can* change for this source/input. */
export function changeableAspects(source: Scene, input: Pick<VariationInput, "strength">): ReadonlySet<Aspect>;
```

`writeVariation` is a thin wrapper: it builds a candidate with `buildVariation(source, input)`, and if the candidate's `parts`/`pattern`/`padSteps` all equal the source's (by the same deep-equality the "no-change" check in Requirement 1.11 needs), it retries with a re-hashed seed, up to eight tries total, then returns `{ ok: false, reason: "no-change" }` per Requirement 3.13. `buildVariation` itself is the pure, total function; `writeVariation` adds only the retry loop and the "which Aspects actually changed" bookkeeping used for Requirement 2.12–2.13's Aspect_Budget check and the P117 property.

```ts
// internal, not exported
function buildVariation(source: Scene, input: VariationInput): { scene: Scene; changed: Set<Aspect> };
```

#### Seed derivation and per-Aspect streams (Requirement 3.2, 3.14)

```ts
/** First Seed for a fresh "Write a variation" (Requirement 3.2). */
export function firstSeed(source: Scene, recordId: string, visitCounter: number): number {
  return hashSeed("variation", recordId, visitCounter, JSON.stringify(serializableScene(source)));
}

/** "Another" (Requirement 4.8): a deterministic function of the previous Seed and the press count. */
export function anotherSeed(previousSeed: number, pressCount: number): number {
  return hashSeed("another", previousSeed, pressCount);
}

/** Repeat_Pass (Requirement 5.4). */
export function repeatSeed(sourceScene: Scene, sectionIndex: number, recordId: string): number {
  return hashSeed("repeat", recordId, sectionIndex, JSON.stringify(serializableScene(sourceScene)));
}
```

`serializableScene` is `snapshotScene`'s shape re-used as a plain object (the same fields `sceneModel.ts` already round-trips through JSON in `useScenes.ts`'s `keyOf`), so the hash is stable and cheap. Inside `buildVariation`, each Aspect draws from its own PRNG stream, derived the same way every other seeded module in this codebase derives a sub-stream (`hashSeed(seed, aspectName)` fed to `mulberry32`), so ticking "Bass" off never changes what "Melody" would have drawn for the same seed (Requirement 3.14):

```ts
function streamFor(seed: number, aspect: Aspect): () => number {
  return mulberry32(hashSeed("aspect", seed, aspect));
}
```

A retry re-hashes the *whole* seed (`hashSeed("retry", seed, attempt)`), so a retry still draws fresh, independent streams for every Aspect rather than nudging one Aspect's draw and leaving the others identical to a Variation that was just rejected as unchanged.

#### Per-Aspect algorithms

All five algorithms read `input.aspects.has(aspect)` to decide whether to touch their part(s) at all, and all are skipped by `buildVariation` before the Aspect_Budget selection step whenever `changeableAspects` says the Aspect cannot change (Requirement 2.12). The Aspect_Budget step itself: `buildVariation` computes `changeableAspects(source, input) ∩ input.aspects`; if that set's size is over the Strength's budget, it draws `size − budget` Aspects to drop using the "sound"-stream pattern above (a stream named `hashSeed("budget", seed)` shuffles the candidate list with a Fisher–Yates draw and drops the tail), matching Requirement 2.13's "chosen from the Seed".

**Melody** (Requirement 2.2, 2.11). `melodyPartIndex(source.parts)` picks the first `SynthPart` whose notes have median pitch ≥ `MELODY_RANGE.min` (ties in "median" use the lower of the two middle values, matching `Array.prototype.sort` ascending and `Math.floor((n-1)/2)` as the index — documented once here since no existing module defines "median" and this design is the first to need it). With no such part, or an empty one, Melody counts as not changeable. The stream for `"melody"` first draws one bit to choose option (a) "re-pitch in place" or (b) "re-rhythm, keep Bars and Chords" (Requirement 2.2). Both use a shared "seeded contour": a short walk `[-2,-1,1,2]` (same alphabet `starter.ts`'s `melodyPart` already uses) applied to an index into `scaleRows(effectiveKey)`, starting from the existing first note's pitch's nearest scale index. Option (a) keeps every `step`/`length` and only overwrites `pitch` by snapping each walk value into `MELODY_RANGE` (reusing the existing `snapInRange`-style clamp — `variation.ts` can only reach the exported `scaleRows`/`snapToScale`, so it re-derives the MELODY_RANGE clamp locally, a four-line function, rather than reaching into `rollNotes.ts`'s unexported `snapInRange`). Option (b) keeps the source's note *count* and the contour's pitches, but redraws `step` as a sorted, deduplicated set of `notes.length` steps inside `rollSteps(part.bars)` (drawn uniformly by the aspect stream, with a minimum spacing of 1 step enforced by sorting then nudging forward any collision) and `length` as `min(remaining room, 1 + floor(stream()*3))`, so every note still ends inside the roll (Requirement 3.6). `followChords`, `bars`, `volume`, `mute`, `snapMode` and `patchId` are untouched by Melody (Requirement 2.10).

**Bass** (Requirement 2.3, 2.11). `bassPartIndex(source.parts)` picks the first part whose notes have median pitch ≤ `BASS_RANGE.max` and is not already chosen as the Melody part (a part can be both only when it has no notes at all, in which case it is neither per the Glossary, so the two selections never actually collide). The stream draws one of three shapes — "root and fifth" (alternating `root`, `root+7 semitones mapped through scaleRows`), "walking" (the same step/offsets table `starter.ts`'s `bassPart` uses: `[0, 2, 4, 0]` scale-degree offsets from the root), or "pedal" (every note the root) — and rewrites `notes` keeping the source's note count, each pitch pushed through `scaleRows(effectiveKey)` and clamped into `BASS_RANGE` the same way Melody clamps into its range. When the Strength is Subtle, only shapes that reuse the source's exact `step`/`length` per note are offered (Requirement 2.14) — in practice all three shapes are defined to keep the source's rhythm already, since Bass never introduces new note timing in this design; Subtle therefore never needs to special-case Bass.

**Drums** (Requirement 2.4, 2.5). The three pattern tables (`INTRO_PATTERNS`, `VERSE_PATTERNS`, `CHORUS_PATTERNS`, 4 entries each, 12 total) are flattened into one list of `DrumHits`. The stream first draws a density rule — "same", "lighter", "busier" — then filters the 12 patterns (minus the one equal to the source's own roll, by hit count and position) to those whose total hit count is `=`, `<`, or `>` the source's count respectively, and draws one uniformly from the filtered list. An empty filtered list (Requirement 2.5) leaves the roll untouched and Drums is reported as not changed by this call, which `changeableAspects` also reports up front by running the same filter. Subtle never offers Drums at all (Requirement 2.14), which `changeableAspects` encodes as `strength === "subtle" ? false : …`.

**Pads** (Requirement 2.6). For each non-null cell in `source.padSteps`, `resolvePadRef(banks, cell)` finds its bank; the stream draws a different *filled* Pad index (0–15) of that same bank, excluding the cell's current pad, keeping the cell's bank fixed. A bank with no other filled Pad leaves that cell unchanged (and does not, by itself, make Pads "not changeable" — Pads is changeable as long as at least one cell has an alternative).

**Sound** (Requirement 2.7, 2.9). The stream draws up to two part indices (distinct, order drawn without replacement) from `source.parts`. For each, the candidates are the `library` entries whose `patch.engine` equals the current Patch's engine, excluding the current `patchId`. If any of the producer's own saved Patches qualify, one is drawn uniformly from those. Only when none qualify is one drawn uniformly from the qualifying Factory_Presets. If neither group has a candidate, the part is left unchanged and does not count toward Sound's two-part budget use. `writeVariation`'s caller (`useVariations.ts`) embeds any newly-used non-factory Patch into the Project exactly the way `embedUsed` in `lib/projectState.ts` already does (Requirement 2.8); if that embedding would fail — the only failure mode `embedUsed` has is "Patch id not resolvable", which cannot happen here because every candidate comes from the already-resolved `library` the caller passed in — Sound is left unchanged for that part (Requirement 2.9). Because `variation.ts` itself never touches the Project, "the Project's embedded Patches as they were before" (Requirement 2.9) is trivially true for the pure module; the caller only ever calls `embedUsed` after `writeVariation` returns `ok: true`, and `embedUsed` is itself total and cannot partially fail.

### Name rule (Requirement 1.4, 1.5)

```ts
export function nextVariationName(baseScene: Scene, existingNames: readonly string[]): string {
  const base = baseScene.name.replace(/[\s\d]+$/u, "");
  const isLetter = (SCENE_LETTERS as readonly string[]).includes(base);
  for (let n = 2; ; n++) {
    const candidate = isLetter ? `${base}${n}` : `${base} ${n}`;
    const cut = candidate.length > MAX_NAME
      ? (isLetter ? `${base.slice(0, MAX_NAME - String(n).length)}${n}` : `${base.slice(0, MAX_NAME - 1 - String(n).length)} ${n}`)
      : candidate;
    if (!existingNames.includes(cut)) return cut;
  }
}
```

The loop terminates because `existingNames` has at most `SCENE_SLOTS` (8) entries, so `n` never needs to exceed 9 to find a free name (Requirement 1.4). Cutting always removes from the end of `base`, never from the number (Requirement 1.5).

### Glue: `src/app/screens/SeanceTable/useVariations.ts`

```ts
export interface UseVariationsInput {
  scenes: UseScenes; // the existing hook's return value
  project: UseProject;
  recordId: string;
  song: Song;
  setSong: (song: Song) => void;
}

export interface UseVariations {
  aspects: ReadonlySet<Aspect>;
  setAspects(next: ReadonlySet<Aspect>): void;
  strength: Strength;
  setStrength(next: Strength): void;
  /** Requirement 1.6, 1.7, 2.15: why "Write a variation" is disabled, or "". */
  writeDisabledReason: string;
  onWrite(): void;
  /** Requirement 4.7: why "Another" is disabled, or "". */
  anotherDisabledReason: string;
  canAnother: boolean;
  onAnother(): void;
  /** Requirement 5.6, 5.7: why "Vary the repeats" is disabled, or "". */
  repeatDisabledReason: string;
  onRepeatPass(): void;
}

export function useVariations(input: UseVariationsInput): UseVariations;
```

`useVariations` keeps three pieces of page state that Requirement 2.16 forbids storing anywhere else: `aspects` (defaults to all five ticked), `strength` (defaults `"clear"`), and a small record of the last-written Variation's identity — `{ sceneIndex, seed, pressCount, fingerprint }` where `fingerprint` is the same JSON snapshot `firstSeed`/`anotherSeed` hash over, captured right after the write. "Another" is enabled only while the slot at `sceneIndex` still deep-equals that fingerprint *and* the Source_Scene (read from `scenes.slots[sourceIndex]`, with `sourceIndex` also kept in the record) still deep-equals the fingerprint taken of it at write time — this is exactly Requirement 4.7's "a variation you have not edited yet" condition, and it piggybacks on the same `keyOf`-style JSON comparison `useScenes.ts` already uses for its own change detection, so no new deep-equality helper is written.

A single Variation_Undo lives in `useVariations`'s own state as `{ sceneIndex: number; before: SceneSlot } | { kind: "repeat"; scenes: readonly SceneSlot[]; song: Song } | null` (the first shape covers "Write a variation" and "Another", which only ever touch one slot; the second covers a Repeat_Pass, which can touch several slots and the Song at once). `onUndo` for this hook is exposed to `SceneStrip`/`VariationPanel` the same way `useScenes.onUndo` is already exposed to `SceneStrip` today — as its own button, not merged into the existing Undo slot, so a Scene action's Undo and a Variation action's Undo never fight over one entry. (The two Undo stacks necessarily coexist: Requirement 1.9/4.5/5.8 describe a Variation-scoped Undo, and `useScenes`'s existing Undo is documented as a single level already spoken for by Duplicate/Rename/Clear/Delete/the starter/the Mix. Giving Variations their own single-level slot, shown next to "Another" in the Variation_Panel rather than in `SceneStrip`'s own Undo button, keeps both promises literally true without widening `UndoSlot`.)

`onWrite`:
1. Refuses silently (button already `aria-disabled`) if `scenes.slots` has no empty-or-null slot, the Source_Scene is empty, or (Subtle + only Drums ticked) — these three reasons are computed as `writeDisabledReason` and reused for the `aria-disabled` state and the visible reason line (Requirement 1.6, 1.7, 2.15).
2. Builds `VariationInput` from current `aspects`/`strength`/`project.library`/`project.banks`/the record's key (read the same way `SeanceTable.tsx` already reads `recordKey` for the Program and the Starter) and `firstSeed(source, recordId, visitCounter)`, where `visitCounter` is a `useRef` that counts writes this Visit, starting at 0.
3. Calls `writeVariation(source, input)`. On `{ ok: false }` it announces and shows Requirement 1.11's refusal text and changes nothing. On `{ ok: true }` it embeds any new Patches via `embedUsed`-style logic folded into `project.setScenes`/the existing `setParts` path (concretely: the written Scene's `parts` already carry the final `patchId`s; `useVariations` calls `project` setters so that the next autosave's `build()` → `embedUsed()` picks them up, exactly as editing a part's Patch today already does — no new embedding code path is needed), writes the Scene into `firstEmptySlot(scenes.slots)` via `scenes` setters at the same granularity `onDuplicateInto` uses, selects it, moves focus to its tab, and announces Requirement 1.3's sentence.

`onAnother` repeats steps 2–3 with `anotherSeed(previousSeed, pressCount)` and overwrites the same slot instead of finding a new one, replacing the single Undo entry (Requirement 4.5) with `{ sceneIndex, before: <the Variation as it was just before this press> }`.

`onRepeatPass` (Requirement 5): walks `input.song` in order, and for each Section, tracks whether its `sceneIndex` has already been seen earlier in the Song (a `Set<number>` built by one forward pass). For a Section whose Scene was seen before — a Repeated_Section — it computes `repeatSeed(sourceScene, sectionIndexInSong, recordId)`, fixes `strength = "clear"` and `aspects` to the current page-state ticks (Requirement 5.3), calls `writeVariation`, and on success writes the result into the lowest-numbered free slot *at the time this pass started* (slots freed by this same pass are not reused by a later Section in the same pass, so two Repeated_Sections in one pass never contend for the same slot) and rewrites that Section's `sceneIndex` to point at it, leaving `bars`/`chords`/`overrides` untouched (Requirement 5.9). When free slots run out before every Repeated_Section is handled, the earliest-in-Song-order ones that fit are varied and the rest are left pointing at their original Scene (Requirement 5.5); the whole pass's Scene writes and the Song's new `sceneIndex` values are applied in one `scenes`/`project` update batch and recorded as one Variation_Undo entry of the `{ kind: "repeat", scenes, song }" shape above (Requirement 5.8).

### Panel component: `src/app/screens/SeanceTable/VariationPanel.tsx`

A presentational component, parallel to `SceneStrip.tsx`'s own style: it receives `useVariations`'s whole return value plus `sourceLabel` (the accessible Scene+section name, built with `sceneLabel` the same way `SceneStrip` already labels tabs) as props and renders:

- Five `<input type="checkbox">`s in a `role="group"` labelled "What changes", each `aria-label` reading e.g. "Melody" with the group itself named by the panel heading (Requirement 7.4's "such as" example is produced by the *button*, not the checkbox, since only the button names the Scene and section it acts on).
- A Strength `role="radiogroup"` of three `role="radio"` buttons, one Tab stop, Arrow-key roving selection (the same pattern `ModeBar.tsx` already implements for its tablist, adapted to `radio` semantics per Requirement 7.3).
- "Write a variation of Scene A, Verse" as the accessible name of the write button, built from `sourceLabel`.
- A reason line with a reserved line-height (`min-height: var(--text-small-line-height)`-equivalent token math, matching `SceneStrip.tsx`'s `.ss-note` which already reserves no height — this panel's reason line instead always renders an element, empty or not, so the box never collapses, satisfying Requirement 1.8/2.15's "reserved whether or not a reason is shown" and Requirement 7.9's "no layout shift") that is also wired as the write button's `aria-describedby`.
- "Another", enabled per `canAnother`, with its own reason line wired the same way (Requirement 4.7).

It is rendered from `SeanceTable.tsx` next to the existing `<SceneStrip>` block (inside the same `mode === "play"` guard, since both act on the selected Scene and both need `hasStems`), as a sibling `<VariationPanel ... />` immediately after `<SceneStrip>`. No Design_Token today covers a dedicated "variation" surface; the panel reuses `--surface-1`, `--line-control`, `--parchment`, `--amber`/`--amber-wash` for the checked/selected states and `--oxblood-text` for the disabled-reason text, matching `scenestrip.css`'s existing `.ss-warn`/`.ss-note` pattern exactly, so Requirement 7.2's "add a token first" branch is not needed: every colour this panel needs already has a token.

### "Vary the repeats": `Program.tsx`

`Program.tsx` already takes a `headerSlot` prop (used today for play/stop/bounce buttons beside "Summon a starter"). "Vary the repeats" is passed in from `SeanceTable.tsx` as one more button in that same `headerSlot` fragment, with its `disabled`/reason driven by `useVariations().repeatDisabledReason` — this avoids adding a new prop to `ProgramProps` and keeps `Program.tsx` itself unaware that Variations exist, matching the existing separation where `Program.tsx` never imports `sceneModel.ts`'s Scene-editing functions directly.

### Lazy-load boundary (Requirement 8)

`variation.ts`, `useVariations.ts` and `VariationPanel.tsx` are new files reachable only via `SeanceTable.tsx`'s own import graph, exactly like `deskGraph.ts`/`MixPanel.tsx` before them. No change to `App.tsx`'s `lazyScreen(loadSeance, ...)` wiring is needed — the existing Seance_Chunk boundary already covers every file `SeanceTable.tsx` imports, transitively. `tests/app/build/` (the existing eager-chunk leak scan the-program and mixing-desk added markers to) gets no new marker constant, because none of these three files needs a dev-only or route marker string — they are ordinary Seance-only code, the same category as `SceneStrip.tsx` or `DanceCard.tsx`, which already prove today that Seance-only screen files stay out of the entry chunk with no marker of their own. `scripts/check-bundle.ts`'s `ENTRY_GZIP_BUDGET` is read, not written, by this spec (Requirement 8.2): the implementation re-runs `npm run check:bundle` after the change and must see the same budget value pass, because nothing new is imported from the entry chunk's own module graph (`App.tsx`, `main.tsx`, the shop floor, the turntable).

## Data Models

### No schema change (Requirement 6.1, 6.2)

A Variation is stored as a `Scene` — the same `name`, `lanes`, `phrase`, `pattern`, `padSteps` and `parts` fields every Scene already has, written into an ordinary `ProjectFile.scenes` slot. The Seed, the Aspect_Choices and the Strength are never written to disk (Requirement 6.1); they exist only as `useVariations`'s in-memory record of the *last* Variation action, which is lost on reload (Requirement 3.3 only promises that an *existing* Variation's notes/fields stay unchanged on reload — it does not promise "Another" or Undo survive a reload, and neither the requirements nor this design need them to).

Why no field is missing: every requirement ultimately produces values of fields `Scene` and `SynthPart` already carry (`pitch`, `step`, `length`, `velocity`, `patchId`, `padSteps` cells, `pattern` rows) within their existing ranges (`MIN_PITCH`–`MAX_PITCH`, `BASS_RANGE`, `MELODY_RANGE`, 0–15 pad index, the fixed five-voice sixteen-step grid). There is no new concept — "this Scene is a variation of that one", "this was written with Strength Bold" — that the Project needs to remember after the fact, because Requirement 3.3's reload guarantee is about the Scene's *content*, not its history, and Requirement 6.1 explicitly forbids storing the history. The schema therefore needs no new field, no bumped `PROJECT_SCHEMA_VERSION`, and `validateProject`/`validateScene` need no edit (Requirement 3.9's property is that the *existing* validators keep passing, not that they gain new checks).

### Variation-only in-memory types

```ts
// src/app/audio/variation.ts — pure, see Components and Interfaces above
export type Aspect = "melody" | "bass" | "drums" | "pads" | "sound";
export type Strength = "subtle" | "clear" | "bold";
export interface VariationInput { seed: number; aspects: ReadonlySet<Aspect>; strength: Strength; key: RecordKey | null; banks: readonly PadBank[]; library: readonly LibraryEntry[]; }
export type VariationOutcome = { ok: true; scene: Scene; changed: ReadonlySet<Aspect>; usedPatches: ReadonlySet<string> } | { ok: false; reason: "no-change" };

// src/app/screens/SeanceTable/useVariations.ts — impure glue, held in page state only
interface LastWritten { sceneIndex: number; sourceIndex: number; seed: number; pressCount: number; fingerprint: string; sourceFingerprint: string; }
type VariationUndo = { kind: "scene"; sceneIndex: number; before: SceneSlot } | { kind: "repeat"; scenes: readonly SceneSlot[]; song: Song } | null;
```

### Bounce, Stem_Bounce and Provenance (Requirement 6.3–6.8)

No file under `src/app/audio/bounce*.ts`, `mixTracks.ts`, `trackPlan.ts`, `wav.ts` or `provenanceCompose.ts` is touched. A Variation Scene plays and bounces through exactly the code that already renders any other Scene, because it is, structurally, just another Scene — `bounceSchedule.ts` and `mixTracks.ts` read `Scene.pattern`/`padSteps`/`parts` the same way regardless of how those fields came to hold their values. P103 (the Frozen_Reference's byte-for-byte default-mix check) is unaffected because it bounces a fixed Project that contains no Variation, built before this feature existed; adding `variation.ts` to the repository changes no byte that P103 reads. The Provenance_File's text is built by `provenanceCompose.ts` from the record's own evidence fields and the Scene's audible content only (never from a Scene's name or any "is this a variation" flag), so a Bounce of a Project that happens to contain a Variation writes a Provenance_File identical to one from a Project whose Scene B was instead hand-built to contain the same notes (Requirement 6.6).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 112: Deterministic (P112)

For all Source_Scenes and Variation_Inputs, calling `buildVariation(source, input)` twice with deep-cloned-but-equal arguments produces two Scenes that serialize (via `JSON.stringify` through `snapshotScene`'s shape) to the same text.

**Validates: Requirements 3.1**

### Property 113: Source untouched (P113)

For all Source_Scenes and Variation_Inputs, after calling `writeVariation(source, input)`, `source` is deep-equal to a clone of itself taken before the call, and the slot index the Source_Scene occupied in a Scene_Slots array is never the index `writeVariation`'s caller writes the result into (checked at the `useVariations` level: the target index is always `firstEmptySlot`'s result, which by construction differs from the Source_Scene's own index whenever the Source_Scene holds content).

**Validates: Requirements 3.4**

### Property 114: In key and in range (P114)

For all Source_Scenes with at least one Melody_Part or Bass_Part, Variation_Inputs and Effective_Keys, every `RollNote` the Variation's melody-changed or bass-changed parts hold has: a `pitch` on `scaleRows(effectiveKey)`, inside `MIN_PITCH`–`MAX_PITCH`, and inside `MELODY_RANGE` for a part identified as the Melody_Part or `BASS_RANGE` for the Bass_Part; a `step` inside `[0, rollSteps(part.bars))`; a `length` of at least 1 that satisfies `step + length <= rollSteps(part.bars)`; and a `velocity` from 1 to 127.

**Validates: Requirements 3.5, 3.6, 3.7**

### Property 115: Only known Lanes, Pad_Banks and Guest_Entries (P115)

For all Source_Scenes, Variation_Inputs and Projects the Source_Scene belongs to, the Variation's `lanes` keys are a subset of the Source_Scene's `lanes` keys, and every non-null `padSteps` cell's `bank` names a `PadBank` already in `input.banks`, and (when that bank's referenced Pad borrows from a Guest_Entry) that Guest_Entry is already one the Project holds — the Variation never introduces a `lane`, `PadBank`, `Pad` or `GuestEntry` id absent from its inputs.

**Validates: Requirements 3.8**

### Property 116: Valid Project (P116)

For all Projects that pass `validateProject` and any Scene_Slot index chosen as the write target, replacing that slot with a Variation of a content-holding Scene elsewhere in the Project yields a Project that still passes `validateProject`, whose written Scene passes `validateScene`, whose name is 1 to 24 characters, whose every `PadRef` resolves to a filled Pad via `resolvePadRef`, whose every `patchId` resolves through the Project's `patches` plus `FACTORY_PRESETS`, and whose every Section's `sceneIndex` and overrides-referenced part index stay inside range.

**Validates: Requirements 3.9**

### Property 117: Aspect_Budget (P117)

For all Source_Scenes, Variation_Inputs and Strengths, the number of Aspects for which the written Variation's corresponding field(s) differ from the Source_Scene's is at most `ASPECT_BUDGET[strength]`.

**Validates: Requirements 3.10, 2.12, 2.13**

### Property 118: Subtle keeps the Rhythm (P118)

For all Source_Scenes and Variation_Inputs with `strength === "subtle"`, the written Variation's Rhythm — the set of `(voice, step)` drum hits, the set of filled `padSteps` indices, and each Synth_Part's set of `(step, length)` pairs in part order — equals the Source_Scene's Rhythm.

**Validates: Requirements 3.11, 2.14**

### Property 119: Repeat_Pass writes only free slots and keeps the Song valid (P119)

For all Songs and Scene_Slots arrays, running a Repeat_Pass changes no Scene_Slot that held content before the pass, writes only into slots that were empty or held an empty Scene before the pass, leaves the Song's Section count and every Section's `bars` unchanged, and yields a Project that passes `validateProject`.

**Validates: Requirements 5.10**

## Error Handling

| Situation | Behaviour |
|---|---|
| `firstEmptySlot` is -1 when "Write a variation" is pressed | Button already `aria-disabled`; press is a no-op; reason line already shows "All 8 scenes are in use..." (R1.6) |
| Source_Scene is empty when "Write a variation" is pressed | Button already `aria-disabled`; reason line already shows "This scene is empty..." (R1.7) |
| Strength is Subtle and only "Drums" is ticked | Button already `aria-disabled`; reason line shows the R2.15 sentence |
| All eight Seed attempts give a Scene equal to the source | `writeVariation` returns `{ ok: false, reason: "no-change" }`; nothing is written; the R1.11 sentence is shown and announced; the Undo entry is untouched |
| "Another" pressed after the slot or the Source_Scene changed since the last write | Button already disabled via `canAnother`; reason line shows the R4.7 sentence |
| "Another" write itself fails (the underlying `writeVariation` call returns `no-change`, the only failure `writeVariation` has) | Slot, selection and Undo history left exactly as before the press; an error message is shown; "Another" stays enabled (R4.6) |
| "Vary the repeats" pressed with no Repeated_Section | Button already disabled; reason shows "No scene repeats in this song." (R5.6) |
| "Vary the repeats" pressed with a Repeated_Section but no free slot | Button already disabled; reason shows "All 8 scenes are in use..." (R5.7) |
| A Repeat_Pass has fewer free slots than Repeated_Sections | Earliest-fitting Repeated_Sections are varied; the rest keep pointing at their Scene; the R5.5 "Varied n of m repeats" sentence is announced |
| A Patch a Variation wants to use cannot be embedded | That part's Patch is left unchanged for this write; Sound is not counted as changed for that part (R2.9) — in this design `embedUsed` cannot itself fail, so this path is reached only if a future change to `embedUsed` introduces a failure mode; `useVariations` checks `embedUsed`'s result and falls back by simply not rewriting that part's `patchId` before treating the write as a Sound change |
| Seance_Chunk fails to load | Unaffected by this feature: the existing `RouteBoundary`/`Suspense` fallback in `App.tsx` already shows a retry control and keeps the shop floor and turntable usable; this spec adds no new failure mode here (R8.5) |
| `writeVariation` called with a Source_Scene that fails `validateScene` | Not a real path: every caller only ever passes a Scene already read from `scenes.slots`, which is only ever populated by `validateScene`-checked or `emptyScene`-built values; `buildVariation` does not re-validate its input, matching every other pure audio module in this codebase (`rollNotes.ts`, `sceneModel.ts`) which also trust their typed inputs |

## Testing Strategy

**Dual approach.** Unit/example tests cover the naming rule, each disabled reason, "Another", the Requirement 1.11 refusal, and the untouched Default_Mix Bounce (Requirement 9.5), matching this spec's own enumerated example-test list. Property tests (P112–P119) cover the universal invariants above, each run at least 100 times via `fast-check`, in `tests/app/P<N>-<slug>.property.test.ts`:

- `tests/app/P112-deterministic.property.test.ts`
- `tests/app/P113-source-untouched.property.test.ts`
- `tests/app/P114-in-key-and-in-range.property.test.ts`
- `tests/app/P115-only-known-lanes-pad-banks-and-guest-entries.property.test.ts`
- `tests/app/P116-valid-project.property.test.ts`
- `tests/app/P117-aspect-budget.property.test.ts`
- `tests/app/P118-subtle-keeps-the-rhythm.property.test.ts`
- `tests/app/P119-repeat-pass-writes-only-free-slots-and-keeps-the-song-valid.property.test.ts`

Each test file tags its property-based test with a comment: `// Feature: scene-variations, Property <N>: <property text>`.

**Shared generators**: one new file, `tests/app/variation-generators.ts`, holding `fcScene()` (a Scene generator that, across a 100-case run, includes empty-`parts` Scenes, parts with a median pitch in neither `MELODY_RANGE` nor `BASS_RANGE`, `padSteps` cells into banks with exactly one filled Pad, Synth_Parts of every `EngineKind`, and Guest_Entry-backed Pads — composed from the existing `tests/app/generators.ts` scene/part/bank generators rather than duplicating them), `fcVariationInput()`, `fcRecordKey()` (including `null`), and `fcSong()` built to sometimes contain Repeated_Sections (needed for P119). Every generated value is filtered or shrunk to pass the App's own validators (`validateScene`, `validateProject`) before use, per Requirement 9.4.

**Why PBT applies here**: `variation.ts` is a pure, total function over a large structured input space (Scenes, Seeds, Aspect sets, Strengths, keys, bank layouts) with exactly the properties PBT is suited for — invariants (P114, P115, P117, P118), a determinism/round-trip-shaped property (P112), and a "stays valid under this operation" property (P116, P119). No part of this feature is IaC, pure UI layout, or simple CRUD, so no Correctness Property is skipped on those grounds.

**Non-PBT areas**: the Variation_Panel's rendering, keyboard behaviour, the a11y scan, the look-v2 token check, and the browser scenario use example/component tests and the existing scanners (`tests/app/a11y/scan.ts`, `tests/app/colour.test.ts`, `scripts/scene-variations-checks.ts`), matching how `SceneStrip.tsx` and the Program's own panels are tested today.

## Browser Scenario Design

`scripts/scene-variations-checks.ts`, output to `scene-variations/` under the Checks_Folder, follows the existing shape of `scripts/check-desk-scenario.ts` and `scripts/song-shelf-checks.ts`: it opens only `http://localhost:5173` (aborting requests to any other origin), waits up to 5 seconds for the Dev_Server and stops to ask the owner if it does not answer, and keeps all scratch files in `%TEMP%`. Its steps, each a hard assertion that fails the script on mismatch:

1. Load a record, summon stems, write a Variation of a Scene with content; assert the new Scene is selected in the next free slot with the name `nextVariationName` would produce.
2. Bounce the Source_Scene and the Variation as Scene Bounces (reusing the existing single-Scene bounce path `SceneStrip`'s "Bounce scene" button already drives); assert the Variation's WAV has a peak amplitude above 0 and is not byte-equal to the Source_Scene's WAV.
3. Press "Another"; assert the slot's content changed and the Source_Scene (read back from the Project state) is still byte-equal to its pre-press JSON.
4. Press Undo once; assert the slot equals the pre-"Another" Variation.
5. Press Undo again; assert the slot is empty.
6. Summon a Starter song (which repeats Scenes across Sections by construction), press "Vary the repeats"; assert each later repeated Section's `sceneIndex` differs from the first Section that plays that Scene, and the first occurrence still points at the original.
7. Bounce the Song; assert the WAV is not silent.
8. Capture an element screenshot (never full-page) of the Variation_Panel at 1280×800, 768×1024 and 360×780.
9. At each of those three sizes, measure the first Scene tab's top/left position before and after a write and assert it moved by 0 px (Requirement 10.6).

## Notes on Scope

No change touches `src/rights/`, `tests/rights/`, the Frozen_Reference, its fixtures, `exportFileName`, `runExport`, the Provenance_File's text builder, the Mix, the Default_Mix, Mix validation, Guest_Entry creation, Pad_Bank creation, or Lane creation. No new runtime dependency is added: `variation.ts` reuses `prng.ts`, `scale.ts`, `rollNotes.ts`, `starterTake.ts`'s pattern tables and `patchLibrary.ts`, all already in the repository. No git commit is made by this design phase.
