// Peak meter arithmetic for the Mixing_Desk (R11.8, R11.9). Pure: the time comes in as a parameter.

import { LEVEL_FLOOR, LEVEL_MAX } from "./deskModel.js";

/** How long the "over" mark stays after the peak last passed 0 dBFS, in ms. */
export const OVER_HOLD_MS = 1000;

/** Meter state between frames. `lastOverMs` is the time of the last frame whose peak was above 0 dBFS, or null. */
export interface MeterState {
  readonly db: number;
  readonly over: boolean;
  readonly lastOverMs: number | null;
}

/** Silence: "-inf" dB, no over mark. Also the state after a stop or "Clear over". */
export const METER_CLEAR: MeterState = { db: Number.NEGATIVE_INFINITY, over: false, lastOverMs: null };

/** Linear peak to dBFS. 0, negative, NaN or any other non-finite value gives -Infinity. */
export function peakToDb(peak: number): number {
  if (!Number.isFinite(peak) || peak <= 0) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(peak);
}

/** dB to a bar fill from 0 (at -60 dB or below, or -Infinity) to 1 (at +6 dB or above). NaN gives 0. */
export function barFraction(db: number): number {
  if (Number.isNaN(db) || db <= LEVEL_FLOOR) return 0;
  if (db >= LEVEL_MAX) return 1;
  return (db - LEVEL_FLOOR) / (LEVEL_MAX - LEVEL_FLOOR);
}

/**
 * One frame. `peak` is linear. The mark is on when this peak is above 1, or when the last such peak was at most
 * OVER_HOLD_MS before `nowMs`. A clock that runs backwards keeps the mark on.
 */
export function meterStep(prev: MeterState, peak: number, nowMs: number): MeterState {
  const db = peakToDb(peak);
  const lastOverMs = Number.isFinite(peak) && peak > 1 ? nowMs : prev.lastOverMs;
  const over = lastOverMs !== null && nowMs - lastOverMs <= OVER_HOLD_MS;
  return { db, over, lastOverMs: over ? lastOverMs : null };
}

/** Stop or "Clear over". */
export function meterClear(): MeterState {
  return METER_CLEAR;
}
