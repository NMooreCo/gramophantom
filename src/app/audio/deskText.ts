/**
 * The Mixing_Desk's display and spoken text. Pure: no AudioContext, no DOM, no I/O.
 * Display forms go in the number fields and readouts; spoken forms go in `aria-valuetext`.
 */

import type { RoomChoice } from "./deskModel.js";
import type { SilentReason } from "./mixParams.js";

/** The Room_Choice labels, in the order the control offers them. */
export const ROOM_LABELS: Readonly<Record<RoomChoice, string>> = {
  off: "Off",
  parlour: "Parlour",
  "dance-hall": "Dance hall",
  "picture-palace": "Picture palace",
};

function noNegZero(x: number): number {
  return x === 0 ? 0 : x;
}

/** Display form of a Level or Master_Level: "-3.5 dB", "0.0 dB", "3.0 dB", "-inf". */
export function formatLevel(db: number): string {
  if (db === Number.NEGATIVE_INFINITY) return "-inf";
  const text = noNegZero(db).toFixed(1);
  return `${text === "-0.0" ? "0.0" : text} dB`;
}

/** Display form of a Pan: "C", "L 40", "R 100". */
export function formatPan(pan: number): string {
  const p = noNegZero(pan);
  if (p === 0) return "C";
  return p < 0 ? `L ${-p}` : `R ${p}`;
}

/** Display form of a Room_Send: "30%". */
export function formatSend(send: number): string {
  return `${noNegZero(send)}%`;
}

/** Spoken form of a Level: "minus 3.5 decibels", "0 decibels", "plus 3 decibels", "minus infinity decibels". */
export function levelWords(db: number): string {
  if (db === Number.NEGATIVE_INFINITY) return "minus infinity decibels";
  if (db < 0) return `minus ${-db} decibels`;
  if (db > 0) return `plus ${db} decibels`;
  return "0 decibels";
}

/** Spoken form of a Pan: "centre", "40 left", "100 right". */
export function panWords(pan: number): string {
  if (pan < 0) return `${-pan} left`;
  if (pan > 0) return `${pan} right`;
  return "centre";
}

/** Spoken form of a Room_Send: "30 percent". */
export function sendWords(send: number): string {
  return `${noNegZero(send)} percent`;
}

/** The Live_Region statement for a completed gesture: "Voice level minus 3.5 decibels". */
export function announceText(name: string, control: string, spoken: string): string {
  return `${name} ${control} ${spoken}`;
}

/** The `aria-valuetext` of a control (R13.9): "Voice level, minus 3.5 decibels". */
export function valueText(name: string, control: string, spoken: string): string {
  return `${name} ${control}, ${spoken}`;
}

/** The plain-text reason a Track is skipped by a mixed Stem_Bounce. */
export function skipReasonText(reason: SilentReason): string {
  switch (reason) {
    case "muted":
      return "muted";
    case "solo-elsewhere":
      return "solo on another strip";
    case "level-off":
      return "level at minus infinity";
  }
}
