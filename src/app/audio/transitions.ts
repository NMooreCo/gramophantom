// Transitions between Sections (the-program R19, R20): pure schedule data that the live table and
// the bounce both build their nodes from. No I/O, no clock, no Math.random.
import { STEPS, stepSeconds } from "./grid.js";
import { mulberry32 } from "./prng.js";
import { setSectionOverrides } from "./songTimeline.js";
import type { Section, SectionOverrides, Song, TransitionKind } from "./songTimeline.js";

export type TransitionChoice = "none" | "fill" | TransitionKind;
export const TRANSITION_CHOICES: readonly TransitionChoice[] = ["none", "fill", "riser", "drop", "tape-stop"];
export const TRANSITION_TEXT: Record<TransitionChoice, string> = {
  none: "None",
  fill: "Fill",
  riser: "Riser",
  drop: "Drop",
  "tape-stop": "Tape stop",
};

/** Riser level below full scale of the loudest Track, in dB (R20.1: at most 12 dB below). */
export const RISER_LEVEL_DB = -12;
/** Fade at the end of a riser and of the tape stop's wet path (at least 10 ms). */
export const EFFECT_FADE_S = 0.015;
/** Crossfade into the tape stop's delay path (the delay is 0 there, so both paths are the same signal). */
export const TAPE_CROSSFADE_S = 0.01;
export const TAPE_CURVE_POINTS = 64;
export const RISER_CUTOFF = { from: 300, to: 9000 } as const;

export interface Point {
  t: number;
  v: number;
}

export type TransitionEffect =
  | { kind: "riser"; sectionIndex: number; startSeconds: number; endSeconds: number; levelDb: number; gain: readonly Point[]; cutoff: readonly Point[]; seed: number }
  | { kind: "drop"; sectionIndex: number; startSeconds: number; endSeconds: number; keep: string }
  | { kind: "tape-stop"; sectionIndex: number; startSeconds: number; endSeconds: number };

export function transitionOf(section: Section | undefined): TransitionChoice {
  const o = section?.overrides;
  if (o?.fill !== undefined) return "fill";
  return o?.transition ?? "none";
}

/** The one setter (R19.1, R19.3): a Section holds at most one Transition. A new fill uses `seed`. */
export function setTransition(song: Song, index: number, choice: TransitionChoice, seed: number): Song {
  const section = song[index];
  if (section === undefined) return song;
  const { fill, transition: _t, ...rest } = section.overrides ?? {};
  let next: SectionOverrides = rest;
  if (choice === "fill") next = { ...rest, fill: fill ?? seed >>> 0 };
  else if (choice !== "none") next = { ...rest, transition: choice };
  return setSectionOverrides(song, index, next);
}

/** Drop needs a live voice Lane and a Section after it (R19.4). */
export function dropOffered(song: Song, index: number, voiceLane: string | null): boolean {
  return voiceLane !== null && index < song.length - 1;
}

/** Delay times for a tape stop over one beat of `beatS` seconds: d(u) = T (u + (1-u)^3/3 - 1/3). */
export function tapeStopDelayCurve(beatS: number, points: number = TAPE_CURVE_POINTS): Float32Array {
  const out = new Float32Array(Math.max(2, points));
  for (let i = 0; i < out.length; i++) {
    const u = i / (out.length - 1);
    out[i] = beatS * (u + (1 - u) ** 3 / 3 - 1 / 3);
  }
  return out;
}

/** Seeded white noise, -1..1. */
export function noiseSamples(seed: number, length: number): Float32Array {
  const rnd = mulberry32(seed >>> 0);
  const out = new Float32Array(Math.max(0, Math.floor(length)));
  for (let i = 0; i < out.length; i++) out[i] = rnd() * 2 - 1;
  return out;
}

/**
 * Every effect of the Song, in time order. A Riser and a Tape stop sit at the end of their Section;
 * a Drop is the first Bar of the Section after (or that whole Section when it is 1 Bar).
 */
export function scheduleTransitions(song: Song, tempo: number, opts: { voiceLane: string | null }): TransitionEffect[] {
  if (!Number.isFinite(tempo) || tempo <= 0) return [];
  const secs = stepSeconds(tempo);
  const bar = STEPS * secs;
  const beat = 4 * secs;
  const out: TransitionEffect[] = [];
  let cursor = 0;
  song.forEach((s, i) => {
    const start = cursor;
    const end = cursor + s.bars * bar;
    cursor = end;
    const t = s.overrides?.fill === undefined ? s.overrides?.transition : undefined;
    if (t === "riser") {
      const from = Math.max(start, end - bar);
      const len = end - from;
      out.push({
        kind: "riser",
        sectionIndex: i,
        startSeconds: from,
        endSeconds: end,
        levelDb: RISER_LEVEL_DB,
        gain: [
          { t: 0, v: 0 },
          { t: Math.max(0, len - EFFECT_FADE_S), v: 1 },
          { t: len, v: 0 },
        ],
        cutoff: [
          { t: 0, v: RISER_CUTOFF.from },
          { t: len, v: RISER_CUTOFF.to },
        ],
        seed: (i * 2654435761) >>> 0,
      });
    } else if (t === "tape-stop") {
      out.push({ kind: "tape-stop", sectionIndex: i, startSeconds: Math.max(start, end - beat), endSeconds: end });
    } else if (t === "drop" && opts.voiceLane !== null) {
      const nextSection = song[i + 1];
      if (nextSection !== undefined) {
        out.push({ kind: "drop", sectionIndex: i + 1, startSeconds: end, endSeconds: end + Math.min(1, nextSection.bars) * bar, keep: opts.voiceLane });
      }
    }
  });
  return out.sort((a, b) => a.startSeconds - b.startSeconds);
}

/** True when Bar `bar` of Section `index` is a Drop bar (the Section before it holds a Drop). */
export function isDropBar(song: Song, index: number, bar: number, voiceLane: string | null): boolean {
  return bar === 0 && index > 0 && voiceLane !== null && transitionOf(song[index - 1]) === "drop";
}
