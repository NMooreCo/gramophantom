// Tempo lock: pure maths for folding a Stem's tempo to the session tempo.
// No clock, DOM or Web Audio use, and no imports.

export type Fold = "none" | "half time" | "double time";
/** Name used by the design document; same type as `Fold`. */
export type FoldName = Fold;

export interface Lock {
  k: number;
  fold: Fold;
  stemTempo: number;
  foldedTempo: number;
  rate: number;
}

export type ParsedTempo =
  | { ok: true; value: number; clamped: boolean }
  | { ok: false };

export const SESSION_MIN = 60;
export const SESSION_MAX = 180;
export const DEFAULT_SESSION_TEMPO = 90;

/** A usable stem tempo is a finite number greater than 0; anything else is null. */
export function normalizeStemTempo(x: unknown): number | null {
  return typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null;
}

/**
 * Fold the stem tempo by whole octaves so the stretch rate is as close to 1
 * as possible. Returns null when the Stem has no usable tempo or the ratio
 * is not finite and positive.
 */
export function lockFor(stemTempo: unknown, sessionTempo: number): Lock | null {
  const stem = normalizeStemTempo(stemTempo);
  if (stem === null) return null;
  if (!Number.isFinite(sessionTempo) || !(sessionTempo > 0)) return null;
  const ratio = sessionTempo / stem;
  if (!Number.isFinite(ratio) || !(ratio > 0)) return null;
  const k0 = Math.round(Math.log2(ratio));
  if (!Number.isFinite(k0)) return null;

  let bestK = k0 - 1;
  let bestM = Infinity;
  for (let k = k0 - 1; k <= k0 + 1; k += 1) {
    const m = Math.abs(Math.log2(sessionTempo / (stem * 2 ** k)));
    if (m < bestM) {
      bestM = m;
      bestK = k;
    }
  }
  const foldedTempo = stem * 2 ** bestK;
  const rate = sessionTempo / foldedTempo;
  if (!Number.isFinite(foldedTempo) || !(foldedTempo > 0) || !Number.isFinite(rate) || !(rate > 0)) {
    return null;
  }
  const fold: Fold = bestK === 0 ? "none" : bestK > 0 ? "double time" : "half time";
  return { k: bestK, fold, stemTempo: stem, foldedTempo, rate };
}

/** At most one decimal, no trailing ".0". */
function bpm(n: number): string {
  return String(Math.round(n * 10) / 10);
}

export function describeLock(lock: Lock, sessionTempo: number): { tempo: string; rate: string } {
  const tempo =
    lock.fold === "none"
      ? `${bpm(lock.foldedTempo)} BPM`
      : `${bpm(lock.stemTempo)} \u2192 ${bpm(lock.foldedTempo)} BPM, ${lock.fold}`;
  const rate = `Stretch ${lock.rate.toFixed(3)}, Session ${bpm(sessionTempo)} BPM`;
  return { tempo, rate };
}

/** Round half up, then clamp to 60..180. */
export function clampSessionTempo(n: number): number {
  if (Number.isNaN(n)) return DEFAULT_SESSION_TEMPO;
  const rounded = Math.floor(n + 0.5);
  return Math.min(SESSION_MAX, Math.max(SESSION_MIN, rounded));
}

const PLAIN_DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

export function parseSessionTempo(input: string): ParsedTempo {
  const text = input.trim();
  if (!PLAIN_DECIMAL.test(text)) return { ok: false };
  const x = Number(text);
  if (!Number.isFinite(x)) return { ok: false };
  const rounded = Math.floor(x + 0.5);
  const value = clampSessionTempo(x);
  return { ok: true, value, clamped: value !== rounded };
}
