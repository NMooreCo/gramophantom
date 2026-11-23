// Pure loop maths. The engine reads the clock and passes times in.

/** Bars (4 beats each) needed to hold `longestSeconds` at the tempo: rounded up, at least 1. */
export function loopBars(longestSeconds: number, sessionTempo: number): number {
  if (!Number.isFinite(longestSeconds) || !Number.isFinite(sessionTempo) || !(sessionTempo > 0) || !(longestSeconds > 0)) {
    return 1;
  }
  let bars = Math.max(1, Math.ceil((longestSeconds * sessionTempo) / 240));
  // Guard against float error so the loop always holds the whole stem.
  while (loopSeconds(bars, sessionTempo) < longestSeconds) bars += 1;
  return bars;
}

/** Length in seconds of `bars` bars at the tempo. */
export function loopSeconds(bars: number, sessionTempo: number): number {
  return (bars * 240) / sessionTempo;
}

/**
 * The earliest loop boundary `startAt + k * period` (k >= 1) that is at or after `now`
 * and no later than `now + ahead`, or null when none falls in that window.
 * After scheduling a boundary the caller passes it as the new `startAt`.
 */
export function nextBoundary(startAt: number, period: number, now: number, ahead: number): number | null {
  if (![startAt, period, now, ahead].every(Number.isFinite) || !(period > 0)) return null;
  let k = Math.max(1, Math.ceil((now - startAt) / period));
  let b = startAt + k * period;
  while (b < now) {
    k += 1;
    b = startAt + k * period;
  }
  return b <= now + ahead ? b : null;
}
