/**
 * The Mixing_Desk's data model: types, ranges, canonical form and typed-value parsing.
 * Pure: no AudioContext, no DOM, no I/O.
 */

export type RoomChoice = "off" | "parlour" | "dance-hall" | "picture-palace";

export type MixTrackId =
  | "original"
  | "drums"
  | `lane:${string}`
  | `bank:${string}`
  | `part:${number}`
  | `guest:${string}`;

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

export interface DeskStripEntry extends DeskStrip {
  id: MixTrackId;
}

export interface DeskMix {
  /** Only strips that differ from DEFAULT_STRIP, sorted by id (code unit order). */
  strips: readonly DeskStripEntry[];
  /** dB, as Level. */
  master: number;
  room: RoomChoice;
}

export const DEFAULT_STRIP: DeskStrip = { level: 0, pan: 0, send: 0, mute: false, solo: false };
export const DEFAULT_MIX: DeskMix = { strips: [], master: 0, room: "off" };

export const LEVEL_STEP = 0.5;
/** 133 finite stops from -60 to 6 in steps of 0.5 dB, plus minus infinity. */
export const LEVEL_STOPS = 134;
export const LEVEL_FLOOR = -60;
export const LEVEL_MAX = 6;
export const PAN_MIN = -100;
export const PAN_MAX = 100;
export const SEND_MIN = 0;
export const SEND_MAX = 100;
export const MAX_MIX_STRIPS = 64;

const ROOMS: readonly RoomChoice[] = ["off", "parlour", "dance-hall", "picture-palace"];

export function isDefaultStrip(s: DeskStrip): boolean {
  return (
    s.level === DEFAULT_STRIP.level &&
    s.pan === DEFAULT_STRIP.pan &&
    s.send === DEFAULT_STRIP.send &&
    s.mute === DEFAULT_STRIP.mute &&
    s.solo === DEFAULT_STRIP.solo
  );
}

export function isDefaultMix(mix: DeskMix): boolean {
  return mix.strips.length === 0 && mix.master === 0 && mix.room === "off";
}

/** The stored strip for an id, or the default values when none is stored. */
export function stripOf(mix: DeskMix, id: MixTrackId): DeskStrip {
  const found = mix.strips.find((s) => s.id === id);
  if (!found) return DEFAULT_STRIP;
  return { level: found.level, pan: found.pan, send: found.send, mute: found.mute, solo: found.solo };
}

function byId(a: DeskStripEntry, b: DeskStripEntry): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A new mix with the strip replaced, dropped when it becomes the default, order kept sorted. */
export function withStrip(mix: DeskMix, id: MixTrackId, patch: Partial<DeskStrip>): DeskMix {
  const next: DeskStrip = { ...stripOf(mix, id), ...patch };
  const others = mix.strips.filter((s) => s.id !== id);
  const strips = isDefaultStrip(next) ? others : [...others, { id, ...next }].sort(byId);
  return { strips, master: mix.master, room: mix.room };
}

function noNegZero(x: number): number {
  return x === 0 ? 0 : x;
}

/** Clamp to [min, max], then round to the nearest step, a tie going away from zero. */
function clampRound(value: number, step: number, min: number, max: number): number {
  const c = Math.min(max, Math.max(min, value));
  return noNegZero(Math.sign(c) * Math.round(Math.abs(c) / step) * step);
}

/** Level snap: -Infinity stays; NaN gives 0 dB; others clamp to -60..6 and round to 0.5 dB. */
export function snapLevel(db: number): number {
  if (Number.isNaN(db)) return 0;
  if (db === Number.NEGATIVE_INFINITY) return db;
  return clampRound(db, LEVEL_STEP, LEVEL_FLOOR, LEVEL_MAX);
}

/** Whole-number snap (Pan, Room_Send): NaN gives the clamped 0; others clamp then round. */
export function snapWhole(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return clampRound(0, 1, min, max);
  return clampRound(value, 1, min, max);
}

const NUMERAL = /^[+-]?\d+(\.\d+)?$/;

/** Typed Level text to a snapped Level, or null when refused (the stored value stays). */
export function parseLevelText(text: string): number | null {
  const t = text.trim();
  const lower = t.toLowerCase();
  if (lower === "-inf" || lower === "-infinity") return Number.NEGATIVE_INFINITY;
  if (!NUMERAL.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return snapLevel(n);
}

/** Typed whole-number text to a snapped value in [min, max], or null when refused. */
export function parseWholeText(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!NUMERAL.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return snapWhole(n, min, max);
}

function cleanStrip(s: DeskStrip): DeskStrip {
  return {
    level: snapLevel(s.level),
    pan: snapWhole(s.pan, PAN_MIN, PAN_MAX),
    send: snapWhole(s.send, SEND_MIN, SEND_MAX),
    mute: s.mute === true,
    solo: s.solo === true,
  };
}

/**
 * The canonical form: every value in range and on its step, default strips dropped,
 * one entry per id (the last wins), sorted by id. Strips for unknown tracks are kept.
 */
export function normalizeMix(mix: DeskMix): DeskMix {
  const byKey = new Map<MixTrackId, DeskStrip>();
  for (const e of mix.strips) byKey.set(e.id, cleanStrip(e));
  const strips: DeskStripEntry[] = [];
  for (const [id, s] of byKey) if (!isDefaultStrip(s)) strips.push({ id, ...s });
  strips.sort(byId);
  return {
    strips,
    master: snapLevel(mix.master),
    room: ROOMS.includes(mix.room) ? mix.room : "off",
  };
}
