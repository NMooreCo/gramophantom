// Tone-arm geometry, in the turntable drawing's own units (a 420 by 400 box).
// The arm hangs from a pivot and turns by an angle in degrees. At angle 0 it points straight
// down; a positive angle swings the needle toward the record's centre.

export const PIVOT = { x: 365, y: 45 } as const;
export const ARM_LENGTH = 250;

/** Parked beside the platter. */
export const REST_ANGLE = -4;
/** The needle on the outermost groove, and on the innermost groove. */
export const OUTER_ANGLE = 14;
export const INNER_ANGLE = 30;
/** Past this angle, letting go of a dragged arm drops the needle. */
export const DROP_THRESHOLD = 10;

const MAX_DRAG = 34;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** The angle that points the arm at `point`, kept inside what the arm can reach. */
export function armAngleToward(point: { x: number; y: number }): number {
  const dx = point.x - PIVOT.x;
  const dy = point.y - PIVOT.y;
  if (dx === 0 && dy === 0) return REST_ANGLE;
  const degrees = (Math.atan2(-dx, dy) * 180) / Math.PI;
  return clamp(degrees, REST_ANGLE, MAX_DRAG);
}

/** Whether releasing the arm at this angle puts the needle on the record. */
export function dropsNeedle(angle: number): boolean {
  return angle >= DROP_THRESHOLD;
}

/** The resting angle of an arm with the needle down: it creeps inward as the record plays. */
export function playingAngle(progress: number): number {
  const p = Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
  return OUTER_ANGLE + (INNER_ANGLE - OUTER_ANGLE) * p;
}
