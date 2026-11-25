// Carrying a lane's selection to a pad with a real pointer (first-visit R5). Pure: no DOM, no clock.
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far outside the lane the pointer must go before the drag becomes a carry to the pads. */
export const CARRY_SLOP = 16;

/** True when the pointer has left the lane's box by more than the slop (so it is carrying, not re-selecting). */
export function leftLane(x: number, y: number, box: Box, slop: number = CARRY_SLOP): boolean {
  return y < box.top - slop || y > box.bottom + slop || x < box.left - slop || x > box.right + slop;
}

/** True when the press began inside the lane's held selection (a time in seconds). */
export function pressedInside(t: number, selection: { start: number; end: number } | null): boolean {
  return selection !== null && t >= selection.start && t <= selection.end;
}

/** The pad index named by a `data-pad-index` value, or null for anything else. */
export function padIndexOf(value: string | undefined | null, pads: number): number | null {
  if (value === undefined || value === null || !/^\d{1,2}$/.test(value)) return null;
  const n = Number(value);
  return n >= 0 && n < pads ? n : null;
}
/** Pixels the page should scroll per frame while a carried selection is near the top or bottom edge (negative is up). */
export function edgeScroll(y: number, viewportHeight: number, edge: number = 64, speed: number = 18): number {
  if (y > viewportHeight - edge) return Math.ceil((speed * Math.min(edge, y - (viewportHeight - edge))) / edge);
  if (y < edge) return -Math.ceil((speed * Math.min(edge, edge - y)) / edge);
  return 0;
}