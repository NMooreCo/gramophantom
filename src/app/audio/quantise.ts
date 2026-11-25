// Pure: snaps a position, measured in Steps, to the nearest whole Step of a 16-step loop.

export const STEPS_PER_LOOP = 16;

/**
 * Nearest whole Step from 0 to 15. A tie goes up (2.5 -> 3). A position that
 * rounds to 16 (15.5 and above) is clamped to 15; wrapping that hit to the
 * next pass is `wrapStep` in padStepRow.ts. A non-finite input gives 0.
 */
export function quantiseToStep(positionSteps: number): number {
  if (!Number.isFinite(positionSteps)) return 0;
  const rounded = Math.floor(positionSteps + 0.5);
  return Math.min(STEPS_PER_LOOP - 1, Math.max(0, rounded));
}
