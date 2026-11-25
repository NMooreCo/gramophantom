// Melodic roll notes and synth parts. Pure: no I/O, no DOM, no clock, no Web Audio.
import type { RecordKey } from "./recordKey.js";
import { scaleRows, snapToScale } from "./scale.js";

export const STEPS_PER_BAR = 16;
export const MIN_PITCH = 24;
export const MAX_PITCH = 108;
export const DEFAULT_LENGTH = 1;
export const DEFAULT_VELOCITY = 96;

export type SnapMode = "scale" | "chromatic";
export type Bars = 1 | 2 | 3 | 4;

export interface RollNote {
  pitch: number; // MIDI note, 24..108
  step: number; // 0 .. bars*16-1
  length: number; // in steps, >= 1
  velocity: number; // 1..127
}

export interface SynthPart {
  patchId: string;
  volume: number; // 0..100
  mute: boolean;
  snapMode: SnapMode;
  bars: Bars;
  notes: readonly RollNote[];
  /** the-program R17: shift notes by each Bar's Chord. Absent means off. */
  followChords?: boolean;
}

/** What a caller supplies to place a note; length and velocity have defaults. */
export interface NoteInput {
  pitch: number;
  step: number;
  length?: number;
  velocity?: number;
}

export function rollSteps(bars: number): number {
  return bars * STEPS_PER_BAR;
}

function clampInt(n: number, lo: number, hi: number): number {
  const v = Number.isFinite(n) ? Math.round(n) : lo;
  return Math.min(hi, Math.max(lo, v));
}

/** Snap a pitch to the key's scale, staying within 24..108. */
function snapInRange(pitch: number, key: RecordKey): number {
  const s = snapToScale(clampInt(pitch, MIN_PITCH, MAX_PITCH), key);
  if (s >= MIN_PITCH && s <= MAX_PITCH) return s;
  const rows = scaleRows(key).filter((r) => r >= MIN_PITCH && r <= MAX_PITCH);
  return s < MIN_PITCH ? (rows[0] as number) : (rows[rows.length - 1] as number);
}

function pitchFor(pitch: number, mode: SnapMode, key: RecordKey | null): number {
  if (mode === "scale" && key !== null) return snapInRange(pitch, key);
  return clampInt(pitch, MIN_PITCH, MAX_PITCH);
}

/** Cut a note so it ends no later than endStep. Null when it starts at or after endStep. */
export function cutAtEnd(note: RollNote, endStep: number): RollNote | null {
  if (note.step >= endStep) return null;
  const length = Math.min(note.length, endStep - note.step);
  return length === note.length ? note : { ...note, length };
}

/** Place a note (snapped when the part is in scale mode and a key is given). Replaces a note at the same step and pitch. */
export function placeNote(part: SynthPart, input: NoteInput, key: RecordKey | null): SynthPart {
  const total = rollSteps(part.bars);
  const step = clampInt(input.step, 0, total - 1);
  const pitch = pitchFor(input.pitch, part.snapMode, key);
  const length = clampInt(input.length ?? DEFAULT_LENGTH, 1, total - step);
  const velocity = clampInt(input.velocity ?? DEFAULT_VELOCITY, 1, 127);
  const kept = part.notes.filter((n) => !(n.step === step && n.pitch === pitch));
  return { ...part, notes: [...kept, { pitch, step, length, velocity }] };
}

/** Remove the note that starts at this step and pitch, if any. */
export function removeNote(part: SynthPart, step: number, pitch: number): SynthPart {
  return { ...part, notes: part.notes.filter((n) => !(n.step === step && n.pitch === pitch)) };
}

/** Change the roll length: drop notes starting past the new end, cut notes crossing it. */
export function resizeRoll(part: SynthPart, bars: Bars): SynthPart {
  const end = rollSteps(bars);
  const notes: RollNote[] = [];
  for (const n of part.notes) {
    const cut = cutAtEnd(n, end);
    if (cut !== null) notes.push(cut);
  }
  return { ...part, bars, notes };
}

/** Set the velocity (clamped to 1..127) of the note at this step and pitch. */
export function setVelocity(part: SynthPart, step: number, pitch: number, velocity: number): SynthPart {
  const v = clampInt(velocity, 1, 127);
  return {
    ...part,
    notes: part.notes.map((n) => (n.step === step && n.pitch === pitch ? { ...n, velocity: v } : n)),
  };
}

/** Snap every note to the key's scale. `moved` counts notes whose pitch changed. Notes that land on the same step and pitch merge. */
export function snapAll(part: SynthPart, key: RecordKey): { part: SynthPart; moved: number } {
  let moved = 0;
  const seen = new Set<string>();
  const notes: RollNote[] = [];
  for (const n of part.notes) {
    const pitch = snapInRange(n.pitch, key);
    if (pitch !== n.pitch) moved++;
    const id = `${n.step}:${pitch}`;
    if (seen.has(id)) continue;
    seen.add(id);
    notes.push(pitch === n.pitch ? n : { ...n, pitch });
  }
  return { part: { ...part, notes }, moved };
}

/**
 * Change the snap mode. Turning to chromatic keeps every note. Turning to scale
 * snaps every note when a key exists (an ordinary edit, not undoable); with no key it changes nothing else.
 */
export function setSnapMode(
  part: SynthPart,
  mode: SnapMode,
  key: RecordKey | null,
): { part: SynthPart; moved: number } {
  const next: SynthPart = { ...part, snapMode: mode };
  if (mode === "scale" && key !== null) return snapAll(next, key);
  return { part: next, moved: 0 };
}

function isInt(v: unknown, lo: number, hi: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
}

function validateNote(value: unknown, total: number): RollNote | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (!isInt(o["pitch"], MIN_PITCH, MAX_PITCH)) return null;
  if (!isInt(o["step"], 0, total - 1)) return null;
  if (!isInt(o["velocity"], 1, 127)) return null;
  if (!isInt(o["length"], 1, total - o["step"])) return null;
  return { pitch: o["pitch"], step: o["step"], length: o["length"], velocity: o["velocity"] };
}

/** Check an unknown value as a SynthPart. Returns a clean copy, or null. Never throws. */
export function validateSynthPart(value: unknown): SynthPart | null {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const o = value as Record<string, unknown>;
    const { patchId, volume, mute, snapMode, bars, notes, followChords } = o;
    if (followChords !== undefined && typeof followChords !== "boolean") return null;
    if (typeof patchId !== "string" || patchId.length === 0) return null;
    if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 100) return null;
    if (typeof mute !== "boolean") return null;
    if (snapMode !== "scale" && snapMode !== "chromatic") return null;
    if (!isInt(bars, 1, 4)) return null;
    if (!Array.isArray(notes)) return null;
    const total = rollSteps(bars);
    const out: RollNote[] = [];
    for (const item of notes as unknown[]) {
      const n = validateNote(item, total);
      if (n === null) return null;
      out.push(n);
    }
    const part: SynthPart = { patchId, volume, mute, snapMode, bars: bars as Bars, notes: out };
    return followChords === undefined ? part : { ...part, followChords };
  } catch {
    return null;
  }
}
