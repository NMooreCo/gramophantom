// Pure playhead maths. No clock, DOM or Web Audio use.

const COLUMNS = 16;

/** floor(position * tempo / 60 * 4) mod 16, always an integer in 0..15 and never negative zero. */
export function stepColumn(positionSeconds: number, tempo: number): number {
  if (!Number.isFinite(positionSeconds) || !Number.isFinite(tempo)) return 0;
  const n = Math.floor(((positionSeconds * tempo) / 60) * 4);
  if (!Number.isFinite(n)) return 0;
  const r = ((n % COLUMNS) + COLUMNS) % COLUMNS;
  return r + 0;
}

/** Position over duration, clamped to 0..1; 0 for a bad duration or position. */
export function playheadFraction(positionSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || !(durationSeconds > 0)) return 0;
  if (!Number.isFinite(positionSeconds)) return 0;
  return Math.min(1, Math.max(0, positionSeconds / durationSeconds)) + 0;
}
