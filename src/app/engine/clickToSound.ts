/**
 * Development-only click-to-sound measurement. Never reached from production code:
 * callers load it with `import.meta.env.DEV ? await import(...) : null`.
 * scripts/check-bundle.ts fails the build if the marker or the label below appears in a built file.
 */

export const __GRAMOPHANTOM_DEV_ONLY__ = "__GRAMOPHANTOM_DEV_ONLY__";

/** Visible label used by the readout. */
export const CLICK_TO_SOUND_LABEL = "Click to sound";

export interface LatencySource {
  readonly outputLatency?: number;
  readonly baseLatency?: number;
}

/** Reported output latency in milliseconds: outputLatency when supported, else baseLatency, else 0. */
export function reportedLatencyMs(ctx: LatencySource | null | undefined): number {
  if (!ctx) return 0;
  const out = ctx.outputLatency;
  if (typeof out === "number" && Number.isFinite(out) && out > 0) return out * 1000;
  const base = ctx.baseLatency;
  if (typeof base === "number" && Number.isFinite(base) && base > 0) return base * 1000;
  return 0;
}

/**
 * Whole milliseconds from the click to the estimated first sound.
 * estimate = max(tPlaying, tRunning) + output latency. All times share the performance.now() clock.
 */
export function clickToSoundMs(
  t0: number,
  tPlaying: number,
  tRunning: number,
  ctx: LatencySource | null | undefined,
): number {
  const estimate = Math.max(tPlaying, tRunning) + reportedLatencyMs(ctx);
  return Math.max(0, Math.round(estimate - t0));
}

type Listener = (ms: number | null) => void;

let t0: number | null = null;
let tPlaying: number | null = null;
let tRunning: number | null = null;
let latest: number | null = null;
let latencyCtx: LatencySource | null = null;
const listeners = new Set<Listener>();

function publish(): void {
  if (t0 === null || tPlaying === null || tRunning === null) return;
  latest = clickToSoundMs(t0, tPlaying, tRunning, latencyCtx);
  for (const fn of listeners) fn(latest);
}

/** Start a measurement. Pass `event.timeStamp` of the click, key or pointer-up that dropped the needle. */
export function beginMeasure(eventTimeStamp: number, ctx?: LatencySource | null): void {
  t0 = eventTimeStamp;
  tPlaying = null;
  tRunning = null;
  latencyCtx = ctx ?? null;
}

/** Call from the media element's `playing` listener. */
export function notePlaying(now: number = performance.now()): void {
  if (t0 === null || tPlaying !== null) return;
  tPlaying = now;
  publish();
}

/** Call when `ctx.resume()` resolves. Pass 0 if the context was already running. */
export function noteRunning(now: number = performance.now()): void {
  if (t0 === null || tRunning !== null) return;
  tRunning = now;
  publish();
}

/** The latest completed reading in whole milliseconds, or null. */
export function latestMs(): number | null {
  return latest;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
