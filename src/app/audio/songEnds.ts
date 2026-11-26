// Song endings: an Intro and an Ending for the whole Song, planned as pure data.
// Pure: no I/O, no DOM, no clock, no Math.random, no Web Audio. Imports only from src/app/audio/.
//
// Time conventions used by EndsPlan:
// - `warp` / `unwarp` work in "Bar 1 time": song seconds at the constant Song tempo (0 at the start of Bar 1 of
//   Section 1) map to wall seconds measured from the same origin. They never include the Lead_Time.
// - `events` and `gain` use render time: seconds from the very start of the render, Lead_Time included.
// - `totalSeconds` = leadTimeSeconds + warp(song seconds) + tailTimeSeconds.
import { chordNotes, chordsOf } from "./chords.js";
import type { Chord } from "./chords.js";
import { stepSeconds, STEPS } from "./grid.js";
import type { RecordKey } from "./recordKey.js";
import { DEFAULT_VELOCITY, MAX_PITCH, MIN_PITCH } from "./rollNotes.js";
import type { SynthPart } from "./rollNotes.js";
import { MELODY_RANGE, medianPitch } from "./sceneModel.js";
import { scaleRows } from "./scale.js";
import { totalBars } from "./songTimeline.js";
import type { Song } from "./songTimeline.js";

// ---------- types ----------

export type CountInSound = "sticks" | "woodblock" | "roll";
export const COUNT_IN_SOUNDS: readonly CountInSound[] = ["sticks", "woodblock", "roll"];
export type HoldEnd = "cymbal" | "roll";
export const HOLD_ENDS: readonly HoldEnd[] = ["cymbal", "roll"];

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

export type IntroKind = Intro["kind"];
export type EndingKind = Ending["kind"];
export const INTRO_KINDS: readonly IntroKind[] = ["none", "count-in", "pickup", "fade-in"];
export const ENDING_KINDS: readonly EndingKind[] = ["none", "hold", "ritardando", "hold-ritardando", "fade", "cold"];

export interface Ends {
  intro: Intro;
  ending: Ending;
}

export const DEFAULT_ENDS: Ends = { intro: { kind: "none" }, ending: { kind: "none" } };

/** Ranges of Requirement 1 (inclusive). */
export const ENDS_RANGES = {
  countInBars: { min: 1, max: 2 },
  pickupBeats: { min: 1, max: 3 },
  fadeInBars: { min: 1, max: 4 },
  holdBeats: { min: 1, max: 4 },
  ritardandoBars: { min: 1, max: 4 },
  endPercent: { min: 50, max: 95 },
  fadeBars: { min: 2, max: 8 },
} as const;

/** The defaults when a kind is chosen (Requirement 1.3). */
export const ENDS_DEFAULTS = {
  countInBars: 1,
  countInSound: "sticks",
  pickupBeats: 2,
  fadeInBars: 2,
  holdBeats: 2,
  holdEnd: "cymbal",
  ritardandoBars: 2,
  endPercent: 80,
  fadeBars: 4,
} as const;

/** The Intro a freshly chosen kind starts with. */
export function defaultIntro(kind: IntroKind): Intro {
  switch (kind) {
    case "count-in":
      return { kind, bars: ENDS_DEFAULTS.countInBars, sound: ENDS_DEFAULTS.countInSound };
    case "pickup":
      return { kind, beats: ENDS_DEFAULTS.pickupBeats };
    case "fade-in":
      return { kind, bars: ENDS_DEFAULTS.fadeInBars };
    default:
      return { kind: "none" };
  }
}

/** The Ending a freshly chosen kind starts with. */
export function defaultEnding(kind: EndingKind): Ending {
  switch (kind) {
    case "hold":
      return { kind, beats: ENDS_DEFAULTS.holdBeats, end: ENDS_DEFAULTS.holdEnd };
    case "ritardando":
      return { kind, bars: ENDS_DEFAULTS.ritardandoBars, endPercent: ENDS_DEFAULTS.endPercent };
    case "hold-ritardando":
      return {
        kind,
        beats: ENDS_DEFAULTS.holdBeats,
        end: ENDS_DEFAULTS.holdEnd,
        bars: ENDS_DEFAULTS.ritardandoBars,
        endPercent: ENDS_DEFAULTS.endPercent,
      };
    case "fade":
      return { kind, bars: ENDS_DEFAULTS.fadeBars };
    case "cold":
      return { kind };
    default:
      return { kind: "none" };
  }
}

/** One point of a Curve: `t` seconds (render time) and a value. */
export interface CurvePoint {
  readonly t: number;
  readonly v: number;
}

/**
 * A piecewise-linear curve through `points` (ascending `t`). Before the first point it holds the first value, after
 * the last point the last value. An empty curve is the constant 1.
 */
export interface Curve {
  readonly points: readonly CurvePoint[];
}

export type EndsEvent =
  | { readonly kind: "count-in-tick"; readonly atSeconds: number; readonly accent: boolean; readonly sound: CountInSound }
  | {
      readonly kind: "pickup-note";
      readonly atSeconds: number;
      readonly durationSeconds: number;
      readonly pitch: number;
      readonly velocity: number;
      /** The Melody_Part's index in its Scene. */
      readonly partIndex: number;
    }
  | {
      readonly kind: "hold-chord";
      readonly atSeconds: number;
      readonly durationSeconds: number;
      readonly pitches: readonly number[];
      readonly velocity: number;
      readonly partIndex: number;
    }
  | {
      /** `cymbal`: drum kit, no pitches, no partIndex. `roll`: one note of a rolled chord on `partIndex`. */
      readonly kind: "hold-end";
      readonly atSeconds: number;
      /** Seconds from `atSeconds` to the end of the Tail_Time: the sound is cut there. */
      readonly durationSeconds: number;
      readonly end: HoldEnd;
      readonly pitches: readonly number[];
      readonly partIndex?: number;
    }
  | {
      /** The kit hit has no partIndex and no pitches; each Synth_Part strikes its own voicing. */
      readonly kind: "band-hit";
      readonly atSeconds: number;
      readonly durationSeconds: number;
      readonly pitches: readonly number[];
      readonly partIndex?: number;
    };

export interface EndsPlan {
  readonly leadTimeSeconds: number;
  readonly tailTimeSeconds: number;
  /** Bar 1 time: song seconds at the Song tempo -> wall seconds along the Tempo_Curve. Monotonic, continuous. */
  readonly warp: (songSeconds: number) => number;
  /** Inverse of `warp`. */
  readonly unwarp: (wallSeconds: number) => number;
  /** Master gain over render time; an empty curve is the constant 1. */
  readonly gain: Curve;
  /** In render time, sorted by `atSeconds`. */
  readonly events: readonly EndsEvent[];
  readonly totalSeconds: number;
}

// ---------- small helpers ----------

const identity = (s: number): number => s;
const CONSTANT_GAIN: Curve = { points: [] };
const FADE_KNOTS = 64;
const C_MAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };
/** How many of the Melody_Part's first notes a Pickup looks at. */
const PICKUP_LOOKAHEAD = 8;
const CYMBAL_SECONDS = 0.5;
const ROLL_SECONDS = 0.4;
const ROLL_SPACING = 0.04;
/** Same value as BASS_RANGE.max in starter.ts (not imported, to keep this module light). */
const BASS_MAX_PITCH = 55;

function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v);
}

function inRange(v: unknown, r: { readonly min: number; readonly max: number }): v is number {
  return isInt(v) && v >= r.min && v <= r.max;
}

function clampInt(v: number, r: { readonly min: number; readonly max: number }): number {
  const n = Number.isFinite(v) ? Math.round(v) : r.min;
  return Math.min(r.max, Math.max(r.min, n));
}

/** The value of a Curve at render time `t`. */
export function gainAt(curve: Curve, t: number): number {
  const p = curve.points;
  if (p.length === 0) return 1;
  const first = p[0] as CurvePoint;
  if (t <= first.t) return first.v;
  const last = p[p.length - 1] as CurvePoint;
  if (t >= last.t) return last.v;
  let lo = 0;
  let hi = p.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((p[mid] as CurvePoint).t <= t) lo = mid;
    else hi = mid;
  }
  const a = p[lo] as CurvePoint;
  const b = p[hi] as CurvePoint;
  if (b.t === a.t) return b.v;
  return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
}

/** True when the Curve is 1 everywhere (so no gain node is needed). */
export function isConstantGain(curve: Curve): boolean {
  return curve.points.every((p) => p.v === 1);
}

function fadeCurve(from: number, to: number, rising: boolean): CurvePoint[] {
  const out: CurvePoint[] = [];
  for (let i = 0; i <= FADE_KNOTS; i++) {
    const u = i / FADE_KNOTS;
    const t = from + (to - from) * u;
    let v = rising ? 0.5 * (1 - Math.cos(Math.PI * u)) : 0.5 * (1 + Math.cos(Math.PI * u));
    if (i === 0) v = rising ? 0 : 1;
    if (i === FADE_KNOTS) v = rising ? 1 : 0;
    out.push({ t: i === FADE_KNOTS ? to : t, v });
  }
  return out;
}

function multiplyCurves(a: Curve, b: Curve): Curve {
  if (a.points.length === 0) return b;
  if (b.points.length === 0) return a;
  const times = [...new Set([...a.points, ...b.points].map((p) => p.t))].sort((x, y) => x - y);
  return { points: times.map((t) => ({ t, v: gainAt(a, t) * gainAt(b, t) })) };
}

// ---------- offers (what the controls may show) ----------

export interface EndsContext {
  /** The Song has at least one Section. */
  readonly hasSections: boolean;
  /** Section 1's Scene has a Melody_Part. */
  readonly hasMelody: boolean;
  /** The last Section's Scene has at least one Synth_Part. */
  readonly lastSceneHasSynthPart: boolean;
}

export interface Offer {
  readonly offered: boolean;
  /** Plain text for a disabled choice, null when offered. */
  readonly reason: string | null;
}

const OFFERED: Offer = { offered: true, reason: null };
const NO_SECTIONS: Offer = { offered: false, reason: "Add a section first" };

export function introOffer(kind: IntroKind, ctx: EndsContext): Offer {
  if (!ctx.hasSections) return NO_SECTIONS;
  if (kind === "pickup" && !ctx.hasMelody) return { offered: false, reason: "The first scene has no melody part" };
  return OFFERED;
}

export function endingOffer(_kind: EndingKind, ctx: EndsContext): Offer {
  return ctx.hasSections ? OFFERED : NO_SECTIONS;
}

export function holdEndOffer(end: HoldEnd, ctx: EndsContext): Offer {
  if (!ctx.hasSections) return NO_SECTIONS;
  if (end === "roll" && !ctx.lastSceneHasSynthPart) return { offered: false, reason: "The last scene has no synth part" };
  return OFFERED;
}

// ---------- validation ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A clean Intro, or null when the value is not one (unknown kind, missing or non-integer or out-of-range parameter). */
export function validateIntro(value: unknown): Intro | null {
  if (!isRecord(value)) return null;
  switch (value["kind"]) {
    case "none":
      return { kind: "none" };
    case "count-in": {
      const { bars, sound } = value;
      if (!inRange(bars, ENDS_RANGES.countInBars)) return null;
      if (!COUNT_IN_SOUNDS.includes(sound as CountInSound)) return null;
      return { kind: "count-in", bars: bars as 1 | 2, sound: sound as CountInSound };
    }
    case "pickup": {
      const { beats } = value;
      if (!inRange(beats, ENDS_RANGES.pickupBeats)) return null;
      return { kind: "pickup", beats: beats as 1 | 2 | 3 };
    }
    case "fade-in": {
      const { bars } = value;
      if (!inRange(bars, ENDS_RANGES.fadeInBars)) return null;
      return { kind: "fade-in", bars: bars as 1 | 2 | 3 | 4 };
    }
    default:
      return null;
  }
}

/** A clean Ending, or null when the value is not one. */
export function validateEnding(value: unknown): Ending | null {
  if (!isRecord(value)) return null;
  switch (value["kind"]) {
    case "none":
      return { kind: "none" };
    case "cold":
      return { kind: "cold" };
    case "hold": {
      const { beats, end } = value;
      if (!inRange(beats, ENDS_RANGES.holdBeats)) return null;
      if (!HOLD_ENDS.includes(end as HoldEnd)) return null;
      return { kind: "hold", beats: beats as 1 | 2 | 3 | 4, end: end as HoldEnd };
    }
    case "ritardando": {
      const { bars, endPercent } = value;
      if (!inRange(bars, ENDS_RANGES.ritardandoBars)) return null;
      if (!inRange(endPercent, ENDS_RANGES.endPercent)) return null;
      return { kind: "ritardando", bars: bars as 1 | 2 | 3 | 4, endPercent };
    }
    case "hold-ritardando": {
      const { beats, end, bars, endPercent } = value;
      if (!inRange(beats, ENDS_RANGES.holdBeats)) return null;
      if (!HOLD_ENDS.includes(end as HoldEnd)) return null;
      if (!inRange(bars, ENDS_RANGES.ritardandoBars)) return null;
      if (!inRange(endPercent, ENDS_RANGES.endPercent)) return null;
      return {
        kind: "hold-ritardando",
        beats: beats as 1 | 2 | 3 | 4,
        end: end as HoldEnd,
        bars: bars as 1 | 2 | 3 | 4,
        endPercent,
      };
    }
    case "fade": {
      const { bars } = value;
      if (!inRange(bars, ENDS_RANGES.fadeBars)) return null;
      return { kind: "fade", bars: bars as 2 | 3 | 4 | 5 | 6 | 7 | 8 };
    }
    default:
      return null;
  }
}

/** A clean Ends, or null. Refuses out-of-range values; never clamps. Never throws. */
export function validateEnds(value: unknown): Ends | null {
  try {
    if (!isRecord(value)) return null;
    const intro = validateIntro(value["intro"]);
    const ending = validateEnding(value["ending"]);
    if (intro === null || ending === null) return null;
    return { intro, ending };
  } catch {
    return null;
  }
}

// ---------- tempo curve ----------

/** Wall seconds the last `bars` Bars take when they slow linearly (per beat) from `tempo` to `endPercent` of it. */
export function ritardandoSeconds(bars: number, tempo: number, endPercent: number): number {
  const te = (tempo * endPercent) / 100;
  const beats = 4 * bars;
  if (te === tempo) return (beats * 60) / tempo;
  return ((60 * beats) / (te - tempo)) * Math.log(te / tempo);
}

interface Warp {
  warp: (s: number) => number;
  unwarp: (w: number) => number;
}

/**
 * Tempo is linear in beat position over the last `bars` Bars, from `tempo` to `tempo * endPercent / 100`, then stays
 * at the end tempo. Wall time is the integral of 60 / bpm over beats, in closed form.
 */
function buildWarp(totalBarCount: number, tempo: number, bars: number, endPercent: number): Warp {
  const te = (tempo * endPercent) / 100;
  const beats = 4 * bars;
  const b0 = 4 * (totalBarCount - bars);
  const s0 = (b0 * 60) / tempo;
  const w1 = s0 + ritardandoSeconds(bars, tempo, endPercent);
  const k = (60 * beats) / (te - tempo);
  const warp = (s: number): number => {
    if (s <= s0) return s;
    const b = (s * tempo) / 60;
    if (b <= b0 + beats) {
      const bpm = tempo + ((te - tempo) * (b - b0)) / beats;
      return s0 + k * Math.log(bpm / tempo);
    }
    return w1 + ((b - (b0 + beats)) * 60) / te;
  };
  const unwarp = (w: number): number => {
    if (w <= s0) return w;
    if (w <= w1) {
      const bpm = tempo * Math.exp(((w - s0) * (te - tempo)) / (60 * beats));
      const b = b0 + ((bpm - tempo) * beats) / (te - tempo);
      return (b * 60) / tempo;
    }
    const b = b0 + beats + ((w - w1) * te) / 60;
    return (b * 60) / tempo;
  };
  return { warp, unwarp };
}

// ---------- chord voicing ----------

function voicing(part: SynthPart, chord: Chord, key: RecordKey | null): number[] {
  const pcs = chordNotes(chord, key);
  const median = medianPitch(part);
  const base = median ?? (MELODY_RANGE.min + MELODY_RANGE.max) / 2;
  const centre = Math.round(base);
  const bass = median !== null && median <= BASS_MAX_PITCH; // a bass part holds the root alone
  const wanted = bass ? pcs.slice(0, 1) : pcs;
  const out: number[] = [];
  for (const pc of wanted) {
    let d = (((pc - (centre % 12)) % 12) + 12) % 12;
    if (d > 6) d -= 12;
    let p = centre + d;
    while (p > MAX_PITCH) p -= 12;
    while (p < MIN_PITCH) p += 12;
    if (!out.includes(p)) out.push(p);
  }
  return out.sort((a, b) => a - b);
}

// ---------- planEnds ----------

function emptyPlan(totalSeconds: number): EndsPlan {
  return {
    leadTimeSeconds: 0,
    tailTimeSeconds: 0,
    warp: identity,
    unwarp: identity,
    gain: CONSTANT_GAIN,
    events: [],
    totalSeconds,
  };
}

function keySet(key: RecordKey | null): ReadonlySet<number> {
  return new Set(scaleRows(key ?? C_MAJOR).map((n) => n % 12));
}

/**
 * The plan for a Song's Intro and Ending. Pure and total: equal inputs give equal results, nothing throws.
 *
 * - `melody`: Section 1's Melody_Part and its index in that Scene, or null.
 * - `key`: the record's key, or null (C major).
 * - `lastParts`: the Synth_Parts of the last Section's Scene (default none). The held Chord and the Band_Hit sound on
 *   every one of them; with none, a Hold ends on the cymbal alone and a Cold ending is the kit hit alone.
 *
 * With Default_Ends every branch falls out as `none`: no lead, no tail, identity warp, constant gain, no events.
 */
export function planEnds(
  song: Song,
  tempo: number,
  ends: Ends,
  melody: { part: SynthPart; partIndex: number } | null,
  key: RecordKey | null,
  lastParts: readonly SynthPart[] = [],
): EndsPlan {
  if (!Number.isFinite(tempo) || tempo <= 0) return emptyPlan(0);
  const bars = totalBars(song);
  const songSeconds = bars * STEPS * stepSeconds(tempo);
  if (song.length === 0 || bars === 0) return emptyPlan(songSeconds);

  const beatSec = 60 / tempo;
  const barSec = STEPS * stepSeconds(tempo);
  const intro = ends.intro;
  const ending = ends.ending;
  const events: EndsEvent[] = [];

  // ----- Intro: Lead_Time and its events -----
  let lead = 0;
  let fadeInBars = 0;
  if (intro.kind === "count-in") {
    const n = clampInt(intro.bars, ENDS_RANGES.countInBars);
    lead = n * 4 * beatSec;
    const sound = COUNT_IN_SOUNDS.includes(intro.sound) ? intro.sound : ENDS_DEFAULTS.countInSound;
    for (let i = 0; i < n * 4; i++) {
      events.push({ kind: "count-in-tick", atSeconds: i * beatSec, accent: i % 4 === 0, sound });
    }
  } else if (intro.kind === "pickup" && melody !== null) {
    const beats = clampInt(intro.beats, ENDS_RANGES.pickupBeats);
    const inKey = keySet(key);
    const first = [...melody.part.notes]
      .sort((a, b) => a.step - b.step || a.pitch - b.pitch)
      .slice(0, PICKUP_LOOKAHEAD)
      .filter((n) => inKey.has(((n.pitch % 12) + 12) % 12))
      .slice(0, beats);
    if (first.length > 0) {
      lead = beats * beatSec;
      const firstBeat = beats - first.length; // right-aligned: the last note leads into Bar 1
      first.forEach((n, i) => {
        let pitch = n.pitch;
        while (pitch < MELODY_RANGE.min) pitch += 12;
        while (pitch > MELODY_RANGE.max) pitch -= 12;
        events.push({
          kind: "pickup-note",
          atSeconds: (firstBeat + i) * beatSec,
          durationSeconds: beatSec * 0.9,
          pitch,
          velocity: n.velocity,
          partIndex: melody.partIndex,
        });
      });
    }
  } else if (intro.kind === "fade-in") {
    fadeInBars = Math.min(clampInt(intro.bars, ENDS_RANGES.fadeInBars), bars);
  }

  // ----- Ending: tempo curve, tail, gain -----
  let rit: { bars: number; endPercent: number } | null = null;
  let holdBeats = 0;
  let holdEnd: HoldEnd = "cymbal";
  let cold = false;
  let fadeBars = 0;
  if (ending.kind === "ritardando" || ending.kind === "hold-ritardando") {
    rit = {
      bars: Math.min(clampInt(ending.bars, ENDS_RANGES.ritardandoBars), bars),
      endPercent: clampInt(ending.endPercent, ENDS_RANGES.endPercent),
    };
  }
  if (ending.kind === "hold" || ending.kind === "hold-ritardando") {
    holdBeats = clampInt(ending.beats, ENDS_RANGES.holdBeats);
    holdEnd = HOLD_ENDS.includes(ending.end) ? ending.end : ENDS_DEFAULTS.holdEnd;
  }
  if (ending.kind === "cold") cold = true;
  if (ending.kind === "fade") fadeBars = Math.min(clampInt(ending.bars, ENDS_RANGES.fadeBars), bars);

  const w: Warp = rit === null ? { warp: identity, unwarp: identity } : buildWarp(bars, tempo, rit.bars, rit.endPercent);
  const endTempo = rit === null ? tempo : (tempo * rit.endPercent) / 100;
  const bodySeconds = rit === null ? songSeconds : w.warp(songSeconds);
  const holdStart = lead + bodySeconds;

  let tail = 0;
  if (holdBeats > 0) tail = (holdBeats * 60) / endTempo;
  else if (cold) tail = beatSec;

  if (tail > 0) {
    const lastSection = song[song.length - 1];
    const chord: Chord = lastSection === undefined ? "1" : (chordsOf(lastSection).slice(-1)[0] ?? "1");
    const tailEnd = holdStart + tail;
    const parts = lastParts.map((part, index) => ({ part, index }));
    if (holdBeats > 0) {
      for (const { part, index } of parts) {
        events.push({
          kind: "hold-chord",
          atSeconds: holdStart,
          durationSeconds: tail,
          pitches: voicing(part, chord, key),
          velocity: DEFAULT_VELOCITY,
          partIndex: index,
        });
      }
      if (holdEnd === "roll" && parts.length > 0) {
        const span = Math.min(tail, ROLL_SECONDS);
        const start = tailEnd - span;
        for (const { part, index } of parts) {
          const pitches = voicing(part, chord, key);
          const spacing = Math.min(ROLL_SPACING, span / (pitches.length + 1));
          pitches.forEach((pitch, i) => {
            const at = start + i * spacing;
            events.push({ kind: "hold-end", atSeconds: at, durationSeconds: tailEnd - at, end: "roll", pitches: [pitch], partIndex: index });
          });
        }
      } else {
        const span = Math.min(tail, CYMBAL_SECONDS);
        events.push({ kind: "hold-end", atSeconds: tailEnd - span, durationSeconds: span, end: "cymbal", pitches: [] });
      }
    } else {
      events.push({ kind: "band-hit", atSeconds: holdStart, durationSeconds: tail, pitches: [] });
      for (const { part, index } of parts) {
        events.push({ kind: "band-hit", atSeconds: holdStart, durationSeconds: tail, pitches: voicing(part, chord, key), partIndex: index });
      }
    }
  }

  // ----- Gain_Curve -----
  let gain: Curve = CONSTANT_GAIN;
  if (fadeInBars > 0) {
    gain = multiplyCurves(gain, { points: fadeCurve(lead, lead + w.warp(fadeInBars * barSec), true) });
  }
  if (fadeBars > 0) {
    const from = lead + w.warp((bars - fadeBars) * barSec);
    gain = multiplyCurves(gain, { points: fadeCurve(from, lead + w.warp(songSeconds), false) });
  }

  events.sort((a, b) => a.atSeconds - b.atSeconds);
  return {
    leadTimeSeconds: lead,
    tailTimeSeconds: tail,
    warp: w.warp,
    unwarp: w.unwarp,
    gain,
    events,
    totalSeconds: lead + bodySeconds + tail,
  };
}

// ---------- summary text ----------

export interface SummaryLine {
  /** For example "Count-in, 2 bars, woodblock" or "Hold, 2 beats". */
  readonly text: string;
  /** Seconds this choice adds to the Song's length. */
  readonly addedSeconds: number;
  /** For example "adds 4.0 s". */
  readonly addedText: string;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function line(text: string, addedSeconds: number): SummaryLine {
  return { text, addedSeconds, addedText: `adds ${addedSeconds.toFixed(1)} s` };
}

function holdText(beats: number, end: HoldEnd): string {
  return end === "roll" ? `Hold, ${plural(beats, "beat")}, rolled chord` : `Hold, ${plural(beats, "beat")}`;
}

/** The Intro's one-line text and the seconds it adds at `tempo`. */
export function introSummary(intro: Intro, tempo: number): SummaryLine {
  const beat = Number.isFinite(tempo) && tempo > 0 ? 60 / tempo : 0;
  switch (intro.kind) {
    case "count-in":
      return line(`Count-in, ${plural(intro.bars, "bar")}, ${intro.sound === "roll" ? "piano roll" : intro.sound}`, intro.bars * 4 * beat);
    case "pickup":
      return line(`Pickup, ${plural(intro.beats, "beat")}`, intro.beats * beat);
    case "fade-in":
      return line(`Fade in, ${plural(intro.bars, "bar")}`, 0);
    default:
      return line("None", 0);
  }
}

/**
 * The Ending's one-line text and the seconds it adds at `tempo`. A Ritardando adds the extra time its Bars take
 * compared with the Song tempo (assuming the Song has at least that many Bars).
 */
export function endingSummary(ending: Ending, tempo: number): SummaryLine {
  const ok = Number.isFinite(tempo) && tempo > 0;
  const beat = ok ? 60 / tempo : 0;
  const ritExtra = (bars: number, pct: number): number => (ok ? ritardandoSeconds(bars, tempo, pct) - (bars * 240) / tempo : 0);
  switch (ending.kind) {
    case "hold":
      return line(holdText(ending.beats, ending.end), ending.beats * beat);
    case "ritardando":
      return line(`Ritardando, ${plural(ending.bars, "bar")} to ${ending.endPercent}%`, ritExtra(ending.bars, ending.endPercent));
    case "hold-ritardando": {
      const endTempo = (tempo * ending.endPercent) / 100;
      const hold = ok ? (ending.beats * 60) / endTempo : 0;
      return line(
        `${holdText(ending.beats, ending.end)}, ritardando ${plural(ending.bars, "bar")} to ${ending.endPercent}%`,
        ritExtra(ending.bars, ending.endPercent) + hold,
      );
    }
    case "fade":
      return line(`Fade, ${plural(ending.bars, "bar")}`, 0);
    case "cold":
      return line("Cold, one hit", beat);
    default:
      return line("None", 0);
  }
}

/** Both one-line summaries and their added seconds. */
export function endsSummary(ends: Ends, tempo: number): { intro: SummaryLine; ending: SummaryLine } {
  return { intro: introSummary(ends.intro, tempo), ending: endingSummary(ends.ending, tempo) };
}
