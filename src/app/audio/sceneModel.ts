// Scenes: a saved snapshot of the table. Pure: no I/O, no DOM, no clock, no Web Audio.
import { DRUM_VOICES, emptyPattern, STEPS } from "./grid.js";
import type { Pattern } from "./grid.js";
import { emptyPadStepRow } from "./padStepRow.js";
import type { PadRef, PadStepRow } from "./padStepRow.js";
import { validateSynthPart } from "./rollNotes.js";
import type { SynthPart } from "./rollNotes.js";

export const SCENE_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export const SCENE_SLOTS = SCENE_LETTERS.length;
/**
 * song-timing R2.9: the app's fixed form names (the starters' Scene names). Sharing keeps a Scene name only when it
 * is one of these, exactly; any other name is free text and is replaced by the Scene's letter.
 */
export const FORM_SCENE_NAMES = ["Intro", "Verse", "Chorus", "Break"] as const;
export type FormSceneName = (typeof FORM_SCENE_NAMES)[number];
export function isFormSceneName(name: unknown): name is FormSceneName {
  return typeof name === "string" && (FORM_SCENE_NAMES as readonly string[]).includes(name);
}
export const MAX_PARTS = 4;
export const MAX_NAME = 24;
/** Pads per phrase in schema version 1 (cells held 1..8). */
export const PAD_COUNT = 8;
export const BANK_PADS = 16;

export interface LaneSceneState {
  mute: boolean;
  solo: boolean;
  locked: boolean;
}

export interface ScenePhrase {
  kind: string;
  start: number;
  end: number;
}

export interface Scene {
  name: string;
  lanes: Record<string, LaneSceneState>;
  phrase: ScenePhrase | null;
  pattern: Pattern;
  padSteps: PadStepRow;
  parts: readonly SynthPart[];
}

/** The pitch range a melody lives in (MIDI 60 to 84). Re-exported by starter.ts. */
export const MELODY_RANGE = { min: 60, max: 84 } as const;

/** The median pitch of a part's notes (lower median), or null when it has none. */
export function medianPitch(part: SynthPart): number | null {
  if (part.notes.length === 0) return null;
  const sorted = part.notes.map((n) => n.pitch).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

/** Index of the Melody_Part: the first part whose median pitch is at least MELODY_RANGE.min, or -1. */
export function melodyPartIndex(parts: readonly SynthPart[]): number {
  return parts.findIndex((p) => {
    const m = medianPitch(p);
    return m !== null && m >= MELODY_RANGE.min;
  });
}

/** One of the 8 slots; null is an empty slot. */
export type SceneSlot = Scene | null;

export function emptyScene(name: string): Scene {
  return {
    name,
    lanes: {},
    phrase: null,
    pattern: emptyPattern(),
    padSteps: emptyPadStepRow(),
    parts: [],
  };
}

function copyPart(part: SynthPart): SynthPart {
  return { ...part, notes: part.notes.map((n) => ({ ...n })) };
}

function copyLanes(lanes: Record<string, LaneSceneState>): Record<string, LaneSceneState> {
  const out: Record<string, LaneSceneState> = {};
  for (const k of Object.keys(lanes)) {
    const l = lanes[k] as LaneSceneState;
    out[k] = { mute: l.mute, solo: l.solo, locked: l.locked };
  }
  return out;
}

/** A deep copy of the given table state as a Scene. */
export function snapshotScene(
  name: string,
  lanes: Record<string, LaneSceneState>,
  phrase: ScenePhrase | null,
  pattern: Pattern,
  padSteps: PadStepRow,
  parts: readonly SynthPart[],
): Scene {
  return {
    name,
    lanes: copyLanes(lanes),
    phrase: phrase === null ? null : { kind: phrase.kind, start: phrase.start, end: phrase.end },
    pattern: pattern.map((row) => [...row]),
    padSteps: padSteps.map((c) => (c === null ? null : { bank: c.bank, pad: c.pad })),
    parts: parts.slice(0, MAX_PARTS).map(copyPart),
  };
}

/** A deep copy with the same name. */
export function duplicateScene(scene: Scene): Scene {
  return snapshotScene(scene.name, scene.lanes, scene.phrase, scene.pattern, scene.padSteps, scene.parts);
}

/** Empties everything but the name. */
export function clearScene(scene: Scene): Scene {
  return emptyScene(scene.name);
}

export type RenameRefusal = "too-long" | "empty";

export function renameScene(
  scene: Scene,
  name: string,
): { ok: true; scene: Scene } | { ok: false; reason: RenameRefusal } {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty" };
  if (trimmed.length > MAX_NAME) return { ok: false, reason: "too-long" };
  return { ok: true, scene: { ...scene, name: trimmed } };
}

/** True when the Scene holds nothing but a name: no phrase, hits, steps, parts, or lane settings. */
export function isEmptyScene(scene: Scene): boolean {
  if (scene.phrase !== null) return false;
  if (scene.parts.length > 0) return false;
  if (scene.padSteps.some((c) => c !== null)) return false;
  if (scene.pattern.some((row) => row.some((on) => on))) return false;
  return Object.values(scene.lanes).every((l) => !l.mute && !l.solo && !l.locked);
}

/** Index of the first slot that is null or holds an empty Scene, or -1 when all 8 are in use. */
export function firstEmptySlot(slots: readonly SceneSlot[]): number {
  for (let i = 0; i < SCENE_SLOTS; i++) {
    const s = slots[i] ?? null;
    if (s === null || isEmptyScene(s)) return i;
  }
  return -1;
}

/** Length in bars: the longest part, at least 1. */
export function sceneLengthBars(scene: Scene): number {
  return scene.parts.reduce((max, p) => Math.max(max, p.bars), 1);
}

export function addPart(
  scene: Scene,
  part: SynthPart,
): { ok: true; scene: Scene } | { ok: false; reason: "too-many-parts" } {
  if (scene.parts.length >= MAX_PARTS) return { ok: false, reason: "too-many-parts" };
  return { ok: true, scene: { ...scene, parts: [...scene.parts, part] } };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validLanes(v: unknown): Record<string, LaneSceneState> | null {
  if (!isRecord(v)) return null;
  const out: Record<string, LaneSceneState> = {};
  for (const k of Object.keys(v)) {
    const l = v[k];
    if (!isRecord(l)) return null;
    const { mute, solo, locked } = l;
    if (typeof mute !== "boolean" || typeof solo !== "boolean" || typeof locked !== "boolean") return null;
    out[k] = { mute, solo, locked };
  }
  return out;
}

function validPhrase(v: unknown): ScenePhrase | null | undefined {
  if (v === null) return null;
  if (!isRecord(v)) return undefined;
  const { kind, start, end } = v;
  if (typeof kind !== "string" || typeof start !== "number" || typeof end !== "number") return undefined;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return undefined;
  return { kind, start, end };
}

function validPattern(v: unknown): Pattern | null {
  if (!Array.isArray(v) || v.length !== DRUM_VOICES.length) return null;
  const out: boolean[][] = [];
  for (const row of v as unknown[]) {
    if (!Array.isArray(row) || row.length !== STEPS) return null;
    if (!(row as unknown[]).every((c) => typeof c === "boolean")) return null;
    out.push([...(row as boolean[])]);
  }
  return out;
}

function validPadSteps(v: unknown): PadStepRow | null {
  if (!Array.isArray(v) || v.length !== STEPS) return null;
  const out: (PadRef | null)[] = [];
  for (const c of v as unknown[]) {
    if (c === null) {
      out.push(null);
      continue;
    }
    if (!isRecord(c) || Object.keys(c).length !== 2) return null;
    const { bank, pad } = c;
    if (typeof bank !== "string" || bank.length === 0 || bank.length > 16) return null;
    if (typeof pad !== "number" || !Number.isInteger(pad) || pad < 0 || pad >= BANK_PADS) return null;
    out.push({ bank, pad });
  }
  return out;
}

/** Schema version 1 cells: a pad number 1..8 or null. */
function validPadStepsV1(v: unknown): (number | null)[] | null {
  if (!Array.isArray(v) || v.length !== STEPS) return null;
  const out: (number | null)[] = [];
  for (const c of v as unknown[]) {
    if (c === null) out.push(null);
    else if (typeof c === "number" && Number.isInteger(c) && c >= 1 && c <= PAD_COUNT) out.push(c);
    else return null;
  }
  return out;
}

/** A schema version 1 Scene: its cells hold pad numbers 1..8. */
export interface SceneV1 extends Omit<Scene, "padSteps"> {
  padSteps: readonly (number | null)[];
}

/** Check an unknown value as a schema version 1 Scene. Never throws. */
export function validateSceneV1(value: unknown): SceneV1 | null {
  try {
    if (!isRecord(value)) return null;
    const cells = validPadStepsV1(value["padSteps"]);
    if (cells === null) return null;
    const rest = validateScene({ ...value, padSteps: Array.from({ length: STEPS }, () => null) });
    if (rest === null) return null;
    return { ...rest, padSteps: cells };
  } catch {
    return null;
  }
}

/** Check an unknown value as a Scene. Returns a clean copy, or null. Never throws. */
export function validateScene(value: unknown): Scene | null {
  try {
    if (!isRecord(value)) return null;
    const { name, lanes, phrase, pattern, padSteps, parts } = value;
    if (typeof name !== "string" || name !== name.trim() || name.length < 1 || name.length > MAX_NAME) {
      return null;
    }
    const l = validLanes(lanes);
    if (l === null) return null;
    const ph = validPhrase(phrase);
    if (ph === undefined) return null;
    const pat = validPattern(pattern);
    if (pat === null) return null;
    const ps = validPadSteps(padSteps);
    if (ps === null) return null;
    if (!Array.isArray(parts) || parts.length > MAX_PARTS) return null;
    const outParts: SynthPart[] = [];
    for (const p of parts as unknown[]) {
      const vp = validateSynthPart(p);
      if (vp === null) return null;
      outParts.push(vp);
    }
    return { name, lanes: l, phrase: ph, pattern: pat, padSteps: ps, parts: outParts };
  } catch {
    return null;
  }
}
