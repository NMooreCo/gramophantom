// Pure phrase selection: preselection on beats, drag clamping and the selection reducer.
// No clock, DOM or Web Audio use.

import { MIN_PHRASE_SECONDS, sliceSelection } from "./chop.js";
import type { PhraseSelection } from "./chop.js";

export interface Marks {
  beats?: readonly number[];
  loopPoints?: readonly { startSec: number; endSec: number }[];
}

export type Preselection =
  | { selection: PhraseSelection; source: "loop-point" | "beats" | "start-of-lane" }
  | { selection: null; reason: "too-short" };

/** Float slack for the 80 ms rule, the same as `validatePhrase` in chop.ts. */
const TOL = 1e-9;
const BEAT_SPAN = 8;
const FALLBACK_SECONDS = 2;

function isLongEnough(start: number, end: number): boolean {
  return end - start >= MIN_PHRASE_SECONDS - TOL;
}

/** Beats inside [0, duration], or null when fewer than 2 remain or the stored list is not strictly increasing. */
function usableBeats(beats: readonly number[] | undefined, duration: number): number[] | null {
  if (!Array.isArray(beats)) return null;
  let prev = -Infinity;
  for (const b of beats) {
    if (typeof b !== "number" || !Number.isFinite(b) || b <= prev) return null;
    prev = b;
  }
  const inside = beats.filter((b) => b >= 0 && b <= duration);
  return inside.length >= 2 ? inside : null;
}

/** The nearest beat to t; a tie goes to the earlier beat. `beats` is sorted ascending and not empty. */
function snapToBeat(beats: readonly number[], t: number): number {
  let best = beats[0]!;
  let bestD = Math.abs(t - best);
  for (let i = 1; i < beats.length; i += 1) {
    const d = Math.abs(t - beats[i]!);
    if (d < bestD) {
      best = beats[i]!;
      bestD = d;
    }
  }
  return best;
}

/** Blind preselection (no audio data): the first loop point snapped to beats, else 8 beats, else the lane start. */
export function preselectPhrase(marks: Marks, duration: number): Preselection {
  const dur = typeof duration === "number" && Number.isFinite(duration) ? duration : 0;
  const beats = usableBeats(marks.beats, dur);

  if (beats) {
    for (const lp of (marks.loopPoints ?? []).slice(0, 1)) {
      if (!lp || !Number.isFinite(lp.startSec) || !Number.isFinite(lp.endSec)) continue;
      const start = snapToBeat(beats, lp.startSec);
      const end = snapToBeat(beats, lp.endSec);
      if (!isLongEnough(start, end)) continue;
      return { selection: { start, end }, source: "loop-point" };
    }
    const start = beats[0]!;
    const end = beats[Math.min(BEAT_SPAN, beats.length - 1)]!;
    if (isLongEnough(start, end)) return { selection: { start, end }, source: "beats" };
  }

  if (isLongEnough(0, dur)) {
    return { selection: { start: 0, end: Math.min(FALLBACK_SECONDS, dur) }, source: "start-of-lane" };
  }
  return { selection: null, reason: "too-short" };
}

/** Peak above this counts as audible. */
export const AUDIBLE_SLICE_PEAK = 0.001;

export interface AcrossLane extends Marks {
  kind: string;
  /** "pending" = still loading (wait); "skip" = unavailable or failed; "ready" = `duration` and `peak` are set. */
  status: "ready" | "pending" | "skip";
  duration: number;
  /** Peak level over [start, end] seconds of this lane's audio. */
  peak: (start: number, end: number) => number;
}

export interface AcrossPick {
  lane: string;
  selection: PhraseSelection;
  source: Extract<Preselection, { selection: PhraseSelection }>["source"] | "audible-window" | "loudest-window";
}

/** The 8 pad slices of a window, as peaks. */
function windowPeaks(lane: AcrossLane, start: number, end: number): number[] {
  return sliceSelection({ start, end }).map((s) => lane.peak(s.start, s.end));
}

/** Every 8-beat window (start at beat i, end at beat i+8) on the usable beats that is at least 80 ms long. */
function beatWindows(lane: AcrossLane): PhraseSelection[] {
  const beats = usableBeats(lane.beats, lane.duration);
  if (!beats) return [];
  const out: PhraseSelection[] = [];
  for (let i = 0; i + BEAT_SPAN < beats.length; i += 1) {
    const start = beats[i]!;
    const end = beats[i + BEAT_SPAN]!;
    if (isLongEnough(start, end)) out.push({ start, end });
  }
  return out;
}

/**
 * Preselection across lanes, in the order given (Lane order, Reference lane left out by the caller).
 * Per lane, the first 8-beat window whose 8 pad slices all peak above 0.001 wins. If a lane has none,
 * the next lane is tried. If a lane before the winner is still pending, the answer is "wait". If no lane
 * qualifies, the fallback is the loudest 8-beat window of the first usable lane: the highest minimum
 * slice peak, then the highest sum of slice peaks, then the earliest. A lane with no 8-beat window
 * falls back to `preselectPhrase`. Returns null when there is no ready lane. Deterministic.
 */
export function preselectAcross(lanes: readonly AcrossLane[]): AcrossPick | "wait" | null {
  const usable = lanes.filter((l) => l.status !== "skip");
  for (const lane of usable) {
    if (lane.status === "pending") return "wait";
    for (const w of beatWindows(lane)) {
      if (windowPeaks(lane, w.start, w.end).every((p) => p > AUDIBLE_SLICE_PEAK)) {
        return { lane: lane.kind, selection: w, source: "audible-window" };
      }
    }
  }
  const first = usable[0];
  if (!first) return null;
  let best: { w: PhraseSelection; min: number; sum: number } | null = null;
  for (const w of beatWindows(first)) {
    const peaks = windowPeaks(first, w.start, w.end);
    const min = Math.min(...peaks);
    const sum = peaks.reduce((a, b) => a + b, 0);
    if (best === null || min > best.min || (min === best.min && sum > best.sum)) best = { w, min, sum };
  }
  if (best) return { lane: first.kind, selection: best.w, source: "loudest-window" };
  const blind = preselectPhrase(first, first.duration);
  return blind.selection === null ? null : { lane: first.kind, selection: blind.selection, source: blind.source };
}

export interface PhraseModel {
  selection: PhraseSelection | null;
  lane: string | null;
}

export type PhraseEvent =
  | { type: "drag"; lane: string; fromTime: number; toTime: number; duration: number }
  | { type: "nudge"; mode: "move" | "start" | "end"; delta: number; duration: number }
  | { type: "bracket"; edge: "start" | "end"; at: number; duration: number }
  | { type: "preselect"; lane: string; selection: PhraseSelection }
  | { type: "cancel" };

export type PhraseNote = "too-short" | "outside-track" | null;

function num(x: number): number {
  return Number.isFinite(x) ? x : 0;
}

/** Clamp both ends to [0, duration] and order them. */
export function dragSelection(fromTime: number, toTime: number, duration: number): PhraseSelection {
  const dur = Math.max(0, num(duration));
  const clamp = (t: number): number => Math.min(dur, Math.max(0, num(t))) + 0;
  const a = clamp(fromTime);
  const b = clamp(toTime);
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/** True when the pointer moved less than 80 ms of audio time; measured before clamping. */
export function isClick(fromTime: number, toTime: number): boolean {
  return Math.abs(toTime - fromTime) < MIN_PHRASE_SECONDS - TOL;
}

/** Accept a new range only when it is inside the track and long enough; otherwise keep the model and name the broken rule. */
function tryRange(
  m: PhraseModel,
  start: number,
  end: number,
  duration: number,
): { model: PhraseModel; note: PhraseNote } {
  const dur = Math.max(0, num(duration));
  const s = Math.abs(start) < TOL ? 0 : start;
  const e = Math.abs(end - dur) < TOL ? dur : end;
  if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > dur) return { model: m, note: "outside-track" };
  if (!isLongEnough(s, e)) return { model: m, note: "too-short" };
  return { model: { selection: { start: s, end: e }, lane: m.lane }, note: null };
}

export function phraseReducer(m: PhraseModel, e: PhraseEvent): { model: PhraseModel; note: PhraseNote } {
  switch (e.type) {
    case "drag": {
      if (isClick(e.fromTime, e.toTime)) return { model: m, note: null };
      const sel = dragSelection(e.fromTime, e.toTime, e.duration);
      if (!isLongEnough(sel.start, sel.end)) return { model: m, note: "too-short" };
      return { model: { selection: sel, lane: e.lane }, note: null };
    }
    case "nudge": {
      const sel = m.selection;
      if (!sel || !Number.isFinite(e.delta)) return { model: m, note: null };
      const start = e.mode === "end" ? sel.start : sel.start + e.delta;
      const end = e.mode === "start" ? sel.end : sel.end + e.delta;
      return tryRange(m, start, end, e.duration);
    }
    case "bracket": {
      const sel = m.selection;
      if (!sel) return { model: m, note: null };
      return e.edge === "start" ? tryRange(m, e.at, sel.end, e.duration) : tryRange(m, sel.start, e.at, e.duration);
    }
    case "preselect":
      if (m.selection) return { model: m, note: null };
      return { model: { selection: e.selection, lane: e.lane }, note: null };
    case "cancel":
      return { model: m, note: null };
  }
}
