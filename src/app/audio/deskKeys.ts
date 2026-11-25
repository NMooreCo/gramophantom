/**
 * The Mixing_Desk's keyboard step function (Requirement 13).
 * Pure: no AudioContext, no DOM, no I/O.
 */

import {
  LEVEL_FLOOR,
  LEVEL_MAX,
  LEVEL_STEP,
  PAN_MAX,
  PAN_MIN,
  SEND_MAX,
  SEND_MIN,
  snapLevel,
  snapWhole,
} from "./deskModel.js";

export type DeskControl = "level" | "pan" | "send";

/** The virtual dB value of the minus infinity stop, one step below the Level_Floor. */
const LEVEL_VIRTUAL_MINUS_INF = LEVEL_FLOOR - LEVEL_STEP;
const LEVEL_PAGE = 6;
const WHOLE_ARROW = 1;
const WHOLE_PAGE = 10;

function direction(key: string): { sign: 1 | -1; page: boolean } | null {
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return { sign: 1, page: false };
    case "ArrowDown":
    case "ArrowLeft":
      return { sign: -1, page: false };
    case "PageUp":
      return { sign: 1, page: true };
    case "PageDown":
      return { sign: -1, page: true };
    default:
      return null;
  }
}

/** The value after one key, or null when the key does nothing for this control. */
export function stepValue(control: DeskControl, value: number, key: string): number | null {
  if (control === "level") {
    if (key === "Home") return 0;
    if (key === "End") return Number.NEGATIVE_INFINITY;
    const d = direction(key);
    if (!d) return null;
    const v = value === Number.NEGATIVE_INFINITY ? LEVEL_VIRTUAL_MINUS_INF : value;
    const next = Math.min(LEVEL_MAX, v + d.sign * (d.page ? LEVEL_PAGE : LEVEL_STEP));
    if (next < LEVEL_FLOOR) return Number.NEGATIVE_INFINITY;
    return snapLevel(next);
  }
  const min = control === "pan" ? PAN_MIN : SEND_MIN;
  const max = control === "pan" ? PAN_MAX : SEND_MAX;
  if (key === "Home") return 0;
  if (key === "End") return null;
  const d = direction(key);
  if (!d) return null;
  return snapWhole(value + d.sign * (d.page ? WHOLE_PAGE : WHOLE_ARROW), min, max);
}
