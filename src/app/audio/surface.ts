// Pure helpers for the lane surface: pointer-to-time and key-to-event. No DOM, clock or Web Audio use.

import type { PhraseEvent } from "./phrase.js";

function fin(x: number): number {
  return Number.isFinite(x) ? x : 0;
}

/** Pointer x to seconds, not clamped: the reducer measures a click before clamping. A bad width gives 0. */
export function pointerToRawTime(clientX: number, left: number, width: number, duration: number): number {
  if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(duration)) return 0;
  return ((fin(clientX) - fin(left)) / width) * duration + 0;
}

/** Pointer x to seconds, clamped to [0, duration]. */
export function pointerToTime(clientX: number, left: number, width: number, duration: number): number {
  const dur = Math.max(0, fin(duration));
  return Math.min(dur, Math.max(0, pointerToRawTime(clientX, left, width, dur))) + 0;
}

export interface KeyInput {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
}

export const NUDGE_SECONDS = 0.01;
export const NUDGE_SHIFT_SECONDS = 0.1;

/**
 * The reducer event for a key on a lane that holds the selection, or null for any other key.
 * Left and Right: move by 10 ms (Shift 100 ms); Alt moves the start only; Alt and Shift moves the end only (10 ms).
 * `[` and `]` set the start and the end at the Playhead.
 */
export function keyToPhraseEvent(k: KeyInput, playheadSeconds: number, duration: number): PhraseEvent | null {
  if (k.key === "[") return { type: "bracket", edge: "start", at: playheadSeconds, duration };
  if (k.key === "]") return { type: "bracket", edge: "end", at: playheadSeconds, duration };
  if (k.key !== "ArrowLeft" && k.key !== "ArrowRight") return null;
  const sign = k.key === "ArrowLeft" ? -1 : 1;
  if (k.altKey && k.shiftKey) return { type: "nudge", mode: "end", delta: sign * NUDGE_SECONDS, duration };
  if (k.altKey) return { type: "nudge", mode: "start", delta: sign * NUDGE_SECONDS, duration };
  return { type: "nudge", mode: "move", delta: sign * (k.shiftKey ? NUDGE_SHIFT_SECONDS : NUDGE_SECONDS), duration };
}

/** Three decimals, for the start, end and length readout. */
export function seconds3(x: number): string {
  return (Number.isFinite(x) ? x : 0).toFixed(3);
}
