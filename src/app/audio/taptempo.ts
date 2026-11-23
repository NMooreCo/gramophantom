// Pure tap tempo. The caller reads the clock and passes the time in milliseconds.

import { clampSessionTempo } from "./tempo.js";

export const TAP_GAP_MS = 2000;
const TAPS_USED = 4;

/** Add a tap; more than 2 seconds after the last tap (or a time before it) starts a new sequence. */
export function addTap(taps: readonly number[], nowMs: number): number[] {
  const last = taps[taps.length - 1];
  if (last === undefined || nowMs - last > TAP_GAP_MS || nowMs < last) return [nowMs];
  return [...taps, nowMs];
}

/** Tempo from the latest 4 taps (mean interval), rounded and clamped to 60..180; null below 4 taps. */
export function tapTempo(taps: readonly number[]): number | null {
  if (taps.length < TAPS_USED) return null;
  const latest = taps.slice(-TAPS_USED);
  const mean = (latest[TAPS_USED - 1]! - latest[0]!) / (TAPS_USED - 1);
  const bpm = 60000 / mean;
  if (Number.isNaN(bpm)) return null;
  return clampSessionTempo(bpm);
}
