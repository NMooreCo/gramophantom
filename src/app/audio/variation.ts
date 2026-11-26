// Scene variations: turn a Scene into a related but different Scene.
// Pure: no I/O, no DOM, no clock, no Math.random, no Web Audio.
import { DRUM_VOICES, STEPS } from "./grid.js";
import type { Pattern } from "./grid.js";
import type { PadBank } from "./padBank.js";
import type { PadRef, PadStepRow } from "./padStepRow.js";
import { resolvePadRef } from "./padStepRow.js";
import type { LibraryEntry } from "./patchLibrary.js";
import { hashSeed, mulberry32 } from "./prng.js";
import type { RecordKey } from "./recordKey.js";
import { MAX_PITCH, MIN_PITCH, rollSteps } from "./rollNotes.js";
import type { RollNote, SynthPart } from "./rollNotes.js";
import { scaleRows } from "./scale.js";
import { isEmptyScene, MAX_NAME, SCENE_LETTERS, SCENE_SLOTS, snapshotScene } from "./sceneModel.js";
import type { Scene, SceneSlot } from "./sceneModel.js";
import type { Song } from "./songTimeline.js";
import { BASS_RANGE, MELODY_RANGE } from "./starter.js";
import { CHORUS_PATTERNS, INTRO_PATTERNS, VERSE_PATTERNS } from "./starterTake.js";
import type { DrumHits } from "./starterTake.js";

export type Aspect = "melody" | "bass" | "drums" | "pads" | "sound";
export const ASPECTS: readonly Aspect[] = ["melody", "bass", "drums", "pads", "sound"];

export type Strength = "subtle" | "clear" | "bold";
export const ASPECT_BUDGET: Readonly<Record<Strength, number>> = { subtle: 1, clear: 2, bold: 5 };

export interface VariationInput {
  readonly seed: number; // 0..4294967295
  readonly aspects: ReadonlySet<Aspect>;
  readonly strength: Strength;
  /** null means the Effective_Key is C major. */
  readonly key: RecordKey | null;
  readonly banks: readonly PadBank[];
  /** Patch_Library entries in any order; Sound tries the producer's own Patches first, then the Factory_Presets. */
  readonly library: readonly LibraryEntry[];
}

export type VariationOutcome =
  | { ok: true; scene: Scene; changed: ReadonlySet<Aspect>; usedPatches: ReadonlySet<string> }
  | { ok: false; reason: "no-change" };

const MAX_ATTEMPTS = 8;
const C_MAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };

// ---------- seeds ----------

function sceneText(scene: Scene): string {
  const s = snapshotScene(scene.name, scene.lanes, scene.phrase, scene.pattern, scene.padSteps, scene.parts);
  return JSON.stringify(s);
}

/** First Seed for a fresh "Write a variation". */
export function firstSeed(source: Scene, recordId: string, visitCounter: number): number {
  return hashSeed("variation", recordId, visitCounter, sceneText(source));
}

/** "Another": a function of the previous Seed and the press count. */
export function anotherSeed(previousSeed: number, pressCount: number): number {
  return hashSeed("another", previousSeed, pressCount);
}

/** Repeat_Pass seed for one repeated Section. */
export function repeatSeed(sourceScene: Scene, sectionIndex: number, recordId: string): number {
  return hashSeed("repeat", recordId, sectionIndex, sceneText(sourceScene));
}

function streamFor(seed: number, aspect: Aspect): () => number {
  return mulberry32(hashSeed("aspect", seed, aspect));
}

function pick(rng: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(rng() * n));
}

// ---------- naming ----------

/** The next free name built from the Scene's name and the names already used. */
export function nextVariationName(baseScene: Scene, existingNames: readonly string[]): string {
  let base = baseScene.name.replace(/[\s\d]+$/u, "");
  if (base.length === 0) base = "Scene";
  const isLetter = (SCENE_LETTERS as readonly string[]).includes(base);
  for (let n = 2; ; n++) {
    const suffix = isLetter ? String(n) : ` ${n}`;
    const room = Math.max(1, MAX_NAME - suffix.length);
    const cutBase = base.length + suffix.length > MAX_NAME ? base.slice(0, room).trimEnd() : base;
    const candidate = `${cutBase}${suffix}`;
    if (!existingNames.includes(candidate)) return candidate;
  }
}

// ---------- helpers ----------

function medianPitch(part: SynthPart): number | null {
  if (part.notes.length === 0) return null;
  const sorted = part.notes.map((n) => n.pitch).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

function melodyPartIndex(parts: readonly SynthPart[]): number {
  return parts.findIndex((p) => {
    const m = medianPitch(p);
    return m !== null && m >= MELODY_RANGE.min;
  });
}

function bassPartIndex(parts: readonly SynthPart[], melodyIndex: number): number {
  return parts.findIndex((p, i) => {
    if (i === melodyIndex) return false;
    const m = medianPitch(p);
    return m !== null && m <= BASS_RANGE.max;
  });
}

function rowsIn(key: RecordKey, min: number, max: number): number[] {
  const lo = Math.max(min, MIN_PITCH);
  const hi = Math.min(max, MAX_PITCH);
  return scaleRows(key).filter((r) => r >= lo && r <= hi);
}

function nearestIndex(rows: readonly number[], pitch: number): number {
  let best = 0;
  let bestDist = Math.abs(pitch - (rows[0] as number));
  rows.forEach((r, i) => {
    const d = Math.abs(pitch - r);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

function patternOfHits(hits: DrumHits): Pattern {
  return DRUM_VOICES.map((_, v) => {
    const row = Array.from({ length: STEPS }, () => false);
    for (const s of hits[v] ?? []) row[s] = true;
    return row;
  });
}

const ALL_DRUM_PATTERNS: readonly Pattern[] = [...INTRO_PATTERNS, ...VERSE_PATTERNS, ...CHORUS_PATTERNS].map(
  patternOfHits,
);

function hitCount(p: Pattern): number {
  return p.reduce((n, row) => n + row.filter(Boolean).length, 0);
}

function samePattern(a: Pattern, b: Pattern): boolean {
  return a.every((row, v) => row.every((on, s) => on === b[v]?.[s]));
}

function hasHits(p: Pattern): boolean {
  return hitCount(p) > 0;
}

// ---------- per-Aspect candidates ----------

const MOVES = [-2, -1, 1, 2] as const;
const WALK_OFFSETS = [0, 2, 4, 0] as const;

function melodyNotes(part: SynthPart, key: RecordKey, rng: () => number, subtle: boolean): readonly RollNote[] {
  const rows = rowsIn(key, MELODY_RANGE.min, MELODY_RANGE.max);
  const total = rollSteps(part.bars);
  const wantRerhythm = rng() < 0.5; // always drawn so the stream's later draws do not depend on Strength
  const rerhythm = wantRerhythm && !subtle && part.notes.length <= total;
  let idx = nearestIndex(rows, (part.notes[0] as RollNote).pitch);
  const pitches: number[] = [];
  for (let i = 0; i < part.notes.length; i++) {
    pitches.push(rows[idx] as number);
    idx = Math.min(rows.length - 1, Math.max(0, idx + (MOVES[pick(rng, MOVES.length)] as number)));
  }
  if (!rerhythm) return part.notes.map((n, i) => ({ ...n, pitch: pitches[i] as number }));
  // Draw notes.length distinct steps (partial Fisher-Yates), then sort them.
  const pool = Array.from({ length: total }, (_, i) => i);
  const steps: number[] = [];
  for (let i = 0; i < part.notes.length; i++) {
    const j = i + pick(rng, total - i);
    const t = pool[i] as number;
    pool[i] = pool[j] as number;
    pool[j] = t;
    steps.push(pool[i] as number);
  }
  steps.sort((a, b) => a - b);
  return part.notes.map((n, i) => {
    const step = steps[i] as number;
    const length = Math.max(1, Math.min(total - step, 1 + Math.floor(rng() * 3)));
    return { pitch: pitches[i] as number, step, length, velocity: n.velocity };
  });
}

function bassNotes(part: SynthPart, key: RecordKey, rng: () => number): readonly RollNote[] {
  const rows = rowsIn(key, BASS_RANGE.min, BASS_RANGE.max);
  const found = rows.findIndex((r) => r % 12 === key.tonic);
  const rootIdx = found < 0 ? 0 : found;
  const at = (offset: number): number => rows[Math.min(rows.length - 1, rootIdx + offset)] as number;
  const shape = pick(rng, 3); // 0 root and fifth, 1 walking, 2 pedal
  return part.notes.map((n, i) => {
    let offset = 0;
    if (shape === 0) offset = i % 2 === 0 ? 0 : 4;
    else if (shape === 1) offset = i % 2 === 0 ? 0 : (WALK_OFFSETS[pick(rng, WALK_OFFSETS.length)] as number);
    return { ...n, pitch: at(offset) };
  });
}

function drumsPattern(source: Scene, rng: () => number): Pattern | null {
  const rule = pick(rng, 3); // 0 same, 1 lighter, 2 busier
  const have = hitCount(source.pattern);
  const pool = ALL_DRUM_PATTERNS.filter((p) => {
    if (samePattern(p, source.pattern)) return false;
    const c = hitCount(p);
    return rule === 0 ? c === have : rule === 1 ? c < have : c > have;
  });
  if (pool.length === 0) return null;
  return (pool[pick(rng, pool.length)] as Pattern).map((row) => [...row]);
}

function padsRow(source: Scene, banks: readonly PadBank[], rng: () => number): PadStepRow {
  return source.padSteps.map((cell): PadRef | null => {
    if (cell === null) return null;
    const bank = banks.find((b) => b.id === cell.bank);
    if (bank === undefined || resolvePadRef(banks, cell) === null) return { bank: cell.bank, pad: cell.pad };
    const others: number[] = [];
    bank.pads.forEach((p, i) => {
      if (p !== null && i !== cell.pad) others.push(i);
    });
    if (others.length === 0) return { bank: cell.bank, pad: cell.pad };
    return { bank: cell.bank, pad: others[pick(rng, others.length)] as number };
  });
}

function soundPicks(source: Scene, library: readonly LibraryEntry[], rng: () => number): Map<number, string> {
  const order = source.parts.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = pick(rng, i + 1);
    const t = order[i] as number;
    order[i] = order[j] as number;
    order[j] = t;
  }
  const out = new Map<number, string>();
  for (const i of order) {
    if (out.size >= 2) break;
    const part = source.parts[i] as SynthPart;
    const current = library.find((e) => e.id === part.patchId);
    if (current === undefined) continue;
    const same = library.filter((e) => e.patch.engine === current.patch.engine && e.id !== part.patchId);
    const own = same.filter((e) => !e.factory);
    const group = own.length > 0 ? own : same.filter((e) => e.factory);
    if (group.length === 0) continue;
    out.set(i, (group[pick(rng, group.length)] as LibraryEntry).id);
  }
  return out;
}

// ---------- changeable ----------

/**
 * Which Aspects can change for this source, ignoring the Aspect_Budget and the ticks.
 * `banks` and `library` are optional: when absent, Pads needs only a filled cell and Sound only a part.
 */
export function changeableAspects(
  source: Scene,
  input: Pick<VariationInput, "strength"> & Partial<Pick<VariationInput, "banks" | "library">>,
): ReadonlySet<Aspect> {
  const out = new Set<Aspect>();
  const mi = melodyPartIndex(source.parts);
  if (mi >= 0) out.add("melody");
  if (bassPartIndex(source.parts, mi) >= 0) out.add("bass");
  if (input.strength !== "subtle" && hasHits(source.pattern)) {
    if (ALL_DRUM_PATTERNS.some((p) => !samePattern(p, source.pattern))) out.add("drums");
  }
  const banks = input.banks;
  const padOk = source.padSteps.some((cell) => {
    if (cell === null) return false;
    if (banks === undefined) return true;
    const bank = banks.find((b) => b.id === cell.bank);
    return (
      resolvePadRef(banks, cell) !== null && bank !== undefined && bank.pads.some((p, i) => p !== null && i !== cell.pad)
    );
  });
  if (padOk) out.add("pads");
  const library = input.library;
  const soundOk = source.parts.some((part) => {
    if (library === undefined) return true;
    const current = library.find((e) => e.id === part.patchId);
    return current !== undefined && library.some((e) => e.patch.engine === current.patch.engine && e.id !== part.patchId);
  });
  if (soundOk) out.add("sound");
  return out;
}

// ---------- build ----------

interface Candidates {
  melody?: { index: number; notes: readonly RollNote[] };
  bass?: { index: number; notes: readonly RollNote[] };
  drums?: Pattern;
  pads?: PadStepRow;
  sound?: Map<number, string>;
}

function notesText(notes: readonly RollNote[]): string {
  return JSON.stringify(notes);
}

function buildVariation(
  source: Scene,
  input: VariationInput,
): { scene: Scene; changed: Set<Aspect>; usedPatches: Set<string> } {
  const key = input.key ?? C_MAJOR;
  const subtle = input.strength === "subtle";
  const cand: Candidates = {};
  const real = new Set<Aspect>(); // ticked Aspects whose candidate really differs from the source

  const mi = melodyPartIndex(source.parts);
  const bi = bassPartIndex(source.parts, mi);
  if (input.aspects.has("melody") && mi >= 0) {
    const part = source.parts[mi] as SynthPart;
    const notes = melodyNotes(part, key, streamFor(input.seed, "melody"), subtle);
    cand.melody = { index: mi, notes };
    if (notesText(notes) !== notesText(part.notes)) real.add("melody");
  }
  if (input.aspects.has("bass") && bi >= 0) {
    const part = source.parts[bi] as SynthPart;
    const notes = bassNotes(part, key, streamFor(input.seed, "bass"));
    cand.bass = { index: bi, notes };
    if (notesText(notes) !== notesText(part.notes)) real.add("bass");
  }
  if (input.aspects.has("drums") && !subtle && hasHits(source.pattern)) {
    const p = drumsPattern(source, streamFor(input.seed, "drums"));
    if (p !== null) {
      cand.drums = p;
      real.add("drums");
    }
  }
  if (input.aspects.has("pads")) {
    const row = padsRow(source, input.banks, streamFor(input.seed, "pads"));
    cand.pads = row;
    if (JSON.stringify(row) !== JSON.stringify(source.padSteps)) real.add("pads");
  }
  if (input.aspects.has("sound")) {
    const picks = soundPicks(source, input.library, streamFor(input.seed, "sound"));
    if (picks.size > 0) {
      cand.sound = picks;
      real.add("sound");
    }
  }

  // Aspect_Budget: keep at most `budget` of the Aspects that can change, drawn from the Seed.
  const budget = ASPECT_BUDGET[input.strength];
  const pool = ASPECTS.filter((a) => real.has(a));
  if (pool.length > budget) {
    const rng = mulberry32(hashSeed("budget", input.seed));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = pick(rng, i + 1);
      const t = pool[i] as Aspect;
      pool[i] = pool[j] as Aspect;
      pool[j] = t;
    }
    pool.length = budget;
  }
  const chosen = new Set<Aspect>(pool);

  const parts: SynthPart[] = source.parts.map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n })) }));
  const usedPatches = new Set<string>();
  if (chosen.has("melody") && cand.melody !== undefined) {
    parts[cand.melody.index] = { ...(parts[cand.melody.index] as SynthPart), notes: cand.melody.notes.map((n) => ({ ...n })) };
  }
  if (chosen.has("bass") && cand.bass !== undefined) {
    parts[cand.bass.index] = { ...(parts[cand.bass.index] as SynthPart), notes: cand.bass.notes.map((n) => ({ ...n })) };
  }
  if (chosen.has("sound") && cand.sound !== undefined) {
    for (const [i, id] of cand.sound) {
      parts[i] = { ...(parts[i] as SynthPart), patchId: id };
      usedPatches.add(id);
    }
  }
  const pattern = chosen.has("drums") && cand.drums !== undefined ? cand.drums : source.pattern;
  const padSteps = chosen.has("pads") && cand.pads !== undefined ? cand.pads : source.padSteps;
  const scene = snapshotScene(source.name, source.lanes, source.phrase, pattern, padSteps, parts);
  return { scene, changed: chosen, usedPatches };
}

function sameContent(a: Scene, b: Scene): boolean {
  return (
    JSON.stringify(a.parts) === JSON.stringify(b.parts) &&
    JSON.stringify(a.pattern) === JSON.stringify(b.pattern) &&
    JSON.stringify(a.padSteps) === JSON.stringify(b.padSteps)
  );
}

/**
 * Tries the given seed, then seven re-hashed seeds (hashSeed("retry", seed, attempt) for attempt 1 to 7),
 * and returns the first Scene whose parts, drum roll or pad row differ from the source.
 * The returned Scene keeps the source's name; the caller names it with nextVariationName.
 */
export function writeVariation(source: Scene, input: VariationInput): VariationOutcome {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = attempt === 0 ? input.seed : hashSeed("retry", input.seed, attempt);
    const built = buildVariation(source, { ...input, seed });
    if (!sameContent(built.scene, source) && built.changed.size > 0) {
      return { ok: true, scene: built.scene, changed: built.changed, usedPatches: built.usedPatches };
    }
  }
  return { ok: false, reason: "no-change" };
}

// ---------- Repeat_Pass planner ----------

/** Indexes of the Repeated_Sections: Sections whose Scene is also the Scene of an earlier Section. */
export function repeatedSections(song: Song): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  song.forEach((s, i) => {
    if (seen.has(s.sceneIndex)) out.push(i);
    else seen.add(s.sceneIndex);
  });
  return out;
}

/**
 * The slots a Repeat_Pass may write: empty at the start (null or an empty Scene), in ascending order, and not
 * played by any Section, so that writing one cannot change what a Section plays.
 */
export function repeatFreeSlots(slots: readonly SceneSlot[], song: Song): number[] {
  const played = new Set(song.map((s) => s.sceneIndex));
  const out: number[] = [];
  for (let i = 0; i < SCENE_SLOTS; i++) {
    const s = slots[i] ?? null;
    if ((s === null || isEmptyScene(s)) && !played.has(i)) out.push(i);
  }
  return out;
}

export interface RepeatPassBase {
  readonly aspects: ReadonlySet<Aspect>;
  readonly key: RecordKey | null;
  readonly banks: readonly PadBank[];
  readonly library: readonly LibraryEntry[];
}

export interface RepeatPlan {
  /** Always SCENE_SLOTS long. Only slots listed in `written` differ from the input. */
  readonly slots: SceneSlot[];
  readonly song: Song;
  /** Slot indexes written, in Song order. */
  readonly written: readonly number[];
  readonly varied: number;
  /** The number of Repeated_Sections in the Song. */
  readonly repeats: number;
  readonly usedPatches: ReadonlySet<string>;
}

/**
 * Plans one Repeat_Pass: each Repeated_Section, in Song order, gets a Clear-strength Variation of its Scene in the
 * lowest free slot (free as at the start of the pass, each used once). A Section whose Scene is empty or cannot
 * be varied is left alone and uses no slot. Bars, chords and overrides of every Section are kept.
 */
export function planRepeatPass(
  slots: readonly SceneSlot[],
  song: Song,
  base: RepeatPassBase,
  recordId: string,
): RepeatPlan {
  const out: SceneSlot[] = [];
  for (let i = 0; i < SCENE_SLOTS; i++) out.push(slots[i] ?? null);
  const free = repeatFreeSlots(slots, song);
  const repeated = repeatedSections(song);
  const nextSong = [...song];
  const written: number[] = [];
  const used = new Set<string>();
  let varied = 0;
  for (const index of repeated) {
    if (free.length === 0) break;
    const section = song[index];
    if (section === undefined) continue;
    const source = slots[section.sceneIndex] ?? null;
    if (source === null || isEmptyScene(source)) continue;
    const outcome = writeVariation(source, {
      seed: repeatSeed(source, index, recordId),
      aspects: base.aspects,
      strength: "clear",
      key: base.key,
      banks: base.banks,
      library: base.library,
    });
    if (!outcome.ok) continue;
    const slot = free.shift() as number;
    const names = out.flatMap((s) => (s === null ? [] : [s.name]));
    out[slot] = { ...outcome.scene, name: nextVariationName(source, names) };
    nextSong[index] = { ...section, sceneIndex: slot };
    written.push(slot);
    for (const id of outcome.usedPatches) used.add(id);
    varied += 1;
  }
  return { slots: out, song: nextSong, written, varied, repeats: repeated.length, usedPatches: used };
}
