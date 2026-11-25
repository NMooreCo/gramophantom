// Equal, beat and by-hand slices, and the zero-crossing snap (the-program R8, R9.5, R9.6). Pure.
import { MAX_CHOP_SLICES, MIN_STRETCH_S } from "./onsets.js";
import type { ChopSlice } from "./onsets.js";

export const MIN_SLICE_S = 0.03;
export const MAX_SLICES = MAX_CHOP_SLICES;
export const ZERO_SNAP_S = 0.005;

function validStretch(s: ChopSlice): boolean {
  return Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end - s.start >= MIN_STRETCH_S - 1e-9;
}

/** n slices of equal length across the stretch; neighbours share their boundary exactly. */
export function equalSlices(stretch: ChopSlice, n: 8 | 16): ChopSlice[] {
  if (!validStretch(stretch)) return [];
  const len = stretch.end - stretch.start;
  const at = (i: number): number => (i === n ? stretch.end : stretch.start + (len * i) / n);
  return Array.from({ length: n }, (_, i) => ({ start: at(i), end: at(i + 1) }));
}

/**
 * A boundary at each beat inside the stretch, using every 1st, 2nd, 4th or 8th beat, the first that
 * gives at most 16 slices. Fewer than 2 beats inside the stretch give no slices.
 */
export function beatSlices(stretch: ChopSlice, beats: readonly number[]): ChopSlice[] {
  if (!validStretch(stretch)) return [];
  const inside = beats.filter((b) => Number.isFinite(b) && b > stretch.start && b < stretch.end).sort((a, b) => a - b);
  if (inside.length < 2) return [];
  for (const every of [1, 2, 4, 8]) {
    const chosen = inside.filter((_, i) => i % every === 0);
    const bounds = [stretch.start, ...chosen, stretch.end];
    const out: ChopSlice[] = [];
    // A beat closer than 30 ms to the one before is skipped: a short slice merges into its neighbour.
    let from = bounds[0] as number;
    for (let i = 1; i < bounds.length; i++) {
      const b = bounds[i] as number;
      if (b - from >= MIN_SLICE_S - 1e-9) {
        out.push({ start: from, end: b });
        from = b;
      } else if (i === bounds.length - 1 && out.length > 0) (out[out.length - 1] as ChopSlice).end = b;
    }
    if (out.length <= MAX_SLICES) return out;
  }
  return equalSlices(stretch, 16);
}

/** Splits the slice that holds `at` in two, when both parts are at least 30 ms and fewer than 16 exist. */
export function addMarker(slices: readonly ChopSlice[], at: number): ChopSlice[] {
  if (slices.length >= MAX_SLICES || !Number.isFinite(at)) return [...slices];
  const i = slices.findIndex((s) => at > s.start && at < s.end);
  const s = slices[i];
  if (s === undefined || at - s.start < MIN_SLICE_S || s.end - at < MIN_SLICE_S) return [...slices];
  return [...slices.slice(0, i), { start: s.start, end: at }, { start: at, end: s.end }, ...slices.slice(i + 1)];
}

/** Removes the marker between slice `index` and `index + 1`: the two become one. */
export function removeMarker(slices: readonly ChopSlice[], index: number): ChopSlice[] {
  const a = slices[index];
  const b = slices[index + 1];
  if (!Number.isInteger(index) || a === undefined || b === undefined) return [...slices];
  return [...slices.slice(0, index), { start: a.start, end: b.end }, ...slices.slice(index + 2)];
}

/** Moves the marker between slice `index` and `index + 1` to `to`; refused (input returned) under 30 ms. */
export function moveMarker(slices: readonly ChopSlice[], index: number, to: number): ChopSlice[] {
  const a = slices[index];
  const b = slices[index + 1];
  if (!Number.isInteger(index) || a === undefined || b === undefined || !Number.isFinite(to)) return [...slices];
  if (a.end !== b.start) return [...slices];
  if (to - a.start < MIN_SLICE_S - 1e-9 || b.end - to < MIN_SLICE_S - 1e-9) return [...slices];
  return [...slices.slice(0, index), { start: a.start, end: to }, { start: to, end: b.end }, ...slices.slice(index + 2)];
}

function isCrossing(samples: ArrayLike<number>, i: number): boolean {
  if (i <= 0 || i >= samples.length) return false;
  const a = samples[i - 1] ?? 0;
  const b = samples[i] ?? 0;
  return b === 0 || (a < 0 && b > 0) || (a > 0 && b < 0);
}

function nearestCrossing(samples: ArrayLike<number>, sampleRate: number, t: number, windowS: number): number | null {
  const centre = Math.round(t * sampleRate);
  const reach = Math.floor(windowS * sampleRate);
  for (let d = 0; d <= reach; d++) {
    if (isCrossing(samples, centre - d)) return (centre - d) / sampleRate;
    if (d > 0 && isCrossing(samples, centre + d)) return (centre + d) / sampleRate;
  }
  return null;
}

/**
 * Moves each slice boundary to the nearest zero crossing within 5 ms. A move that would break the
 * order, the 30 ms floor or the stretch is not made. Shared boundaries move together, and a second
 * call changes nothing (the result is a fixed point).
 */
export function snapToZeroCrossings(
  samples: ArrayLike<number>,
  sampleRate: number,
  stretch: ChopSlice,
  slices: readonly ChopSlice[],
  windowS: number = ZERO_SNAP_S,
): ChopSlice[] {
  if (slices.length === 0 || !(sampleRate > 0)) return slices.map((s) => ({ ...s }));
  // The distinct points in order, and whether each pair of neighbours is a slice (>= 30 ms) or a gap (>= 0).
  const points: number[] = [];
  const isSlice: boolean[] = [];
  const startIx: number[] = [];
  const endIx: number[] = [];
  for (const s of slices) {
    if (points.length === 0 || (points[points.length - 1] as number) !== s.start) {
      if (points.length > 0) isSlice.push(false);
      points.push(s.start);
    }
    startIx.push(points.length - 1);
    points.push(s.end);
    isSlice.push(true);
    endIx.push(points.length - 1);
  }
  const ok = (j: number, v: number): boolean => {
    if (v < stretch.start - 1e-12 || v > stretch.end + 1e-12) return false;
    if (j > 0 && v - (points[j - 1] as number) < (isSlice[j - 1] ? MIN_SLICE_S : 0) - 1e-12) return false;
    if (j + 1 < points.length && (points[j + 1] as number) - v < (isSlice[j] ? MIN_SLICE_S : 0) - 1e-12) return false;
    return true;
  };
  for (let pass = 0; pass <= points.length; pass++) {
    let moved = false;
    for (let j = 0; j < points.length; j++) {
      const v = points[j] as number;
      const c = nearestCrossing(samples, sampleRate, v, windowS);
      if (c === null || c === v || !ok(j, c)) continue;
      points[j] = c;
      moved = true;
    }
    if (!moved) break;
  }
  return slices.map((_, i) => ({ start: points[startIx[i] as number] as number, end: points[endIx[i] as number] as number }));
}

export type ChopMethod = "equal-8" | "equal-16" | "transients" | "beats" | "by-hand";
export const CHOP_METHODS: readonly ChopMethod[] = ["equal-8", "equal-16", "transients", "beats", "by-hand"];

export interface ChopInput {
  method: ChopMethod;
  stretch: ChopSlice;
  /** The Lane's decoded mono samples, or null while it is not decoded. */
  samples: ArrayLike<number> | null;
  sampleRate: number;
  beats: readonly number[];
  /** The slices By hand edits (kept from the last method), used only for "by-hand". */
  byHand: readonly ChopSlice[];
  snap: boolean;
}

export type ChopOutcome =
  | { ok: true; slices: ChopSlice[] }
  | { ok: false; reason: "no-stretch" | "not-decoded" | "no-beats" | "no-transients" };

/** The Chop_Panel's slices for a method, snapped to zero crossings when asked (the-program R8, R9). */
export function chopSlices(input: ChopInput, findOnsets: (s: ArrayLike<number>, sr: number, st: ChopSlice) => ChopSlice[]): ChopOutcome {
  const { stretch } = input;
  if (!validStretch(stretch)) return { ok: false, reason: "no-stretch" };
  let slices: ChopSlice[];
  switch (input.method) {
    case "equal-8":
      slices = equalSlices(stretch, 8);
      break;
    case "equal-16":
      slices = equalSlices(stretch, 16);
      break;
    case "beats":
      slices = beatSlices(stretch, input.beats);
      if (slices.length === 0) return { ok: false, reason: "no-beats" };
      break;
    case "transients":
      if (input.samples === null) return { ok: false, reason: "not-decoded" };
      slices = findOnsets(input.samples, input.sampleRate, stretch);
      if (slices.length === 0) return { ok: false, reason: "no-transients" };
      break;
    default:
      slices = input.byHand.length > 0 ? input.byHand.map((s) => ({ ...s })) : [{ start: stretch.start, end: stretch.end }];
  }
  if (input.snap && input.samples !== null) slices = snapToZeroCrossings(input.samples, input.sampleRate, stretch, slices);
  return { ok: true, slices };
}
