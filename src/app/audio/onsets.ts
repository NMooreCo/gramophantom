// Onset detection for the Chop panel (the-program R9). Pure: no I/O, no DOM, no clock, no state.
// An energy detector, enough for 78 transfers: a 5 ms RMS envelope in dB, its positive first
// difference, a threshold at the median plus 3 median absolute deviations (and at least 1.5 dB),
// peak picking with a 30 ms minimum gap, and the 16 strongest onsets kept in time order.

export interface ChopSlice {
  start: number;
  end: number;
}

export const ONSET_HOP_S = 0.005;
export const ONSET_MIN_GAP_S = 0.03;
export const MIN_STRETCH_S = 0.08;
export const MAX_CHOP_SLICES = 16;
const FLOOR_DB = -100;
const SILENCE_DB = -60;
const MIN_RISE_DB = 1.5;

function median(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const m = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[m] as number) : ((sorted[m - 1] as number) + (sorted[m] as number)) / 2;
}

/** The stretch clamped to the samples, or null when it is shorter than 80 ms or not finite. */
export function clampStretch(length: number, sampleRate: number, stretch: ChopSlice): ChopSlice | null {
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate) || !Number.isFinite(stretch.start) || !Number.isFinite(stretch.end)) return null;
  const dur = length / sampleRate;
  const start = Math.max(0, Math.min(stretch.start, dur));
  const end = Math.max(0, Math.min(stretch.end, dur));
  return end - start >= MIN_STRETCH_S - 1e-9 ? { start, end } : null;
}

/**
 * Slices that start at the onsets found inside the stretch, each ending at the next onset (or the
 * stretch end). Ordered, non-overlapping, inside the stretch, at most `max` (and never more than 16),
 * each at least 30 ms. Silence, an empty or constant buffer, or a stretch under 80 ms give [].
 */
export function findOnsets(samples: ArrayLike<number>, sampleRate: number, stretch: ChopSlice, max: number = MAX_CHOP_SLICES): ChopSlice[] {
  const limit = Math.max(0, Math.min(MAX_CHOP_SLICES, Math.floor(Number.isFinite(max) ? max : 0)));
  const s = clampStretch(samples.length, sampleRate, stretch);
  if (s === null || limit === 0) return [];
  const hop = Math.max(1, Math.round(ONSET_HOP_S * sampleRate));
  const first = Math.floor(s.start * sampleRate);
  const last = Math.min(samples.length, Math.ceil(s.end * sampleRate));
  const frames = Math.floor((last - first) / hop);
  if (frames < 3) return [];
  const env = new Float64Array(frames);
  for (let k = 0; k < frames; k++) {
    let sum = 0;
    for (let i = first + k * hop, e = i + hop; i < e; i++) {
      const v = samples[i] ?? 0;
      const x = Number.isFinite(v) ? v : 0;
      sum += x * x;
    }
    const rms = Math.sqrt(sum / hop);
    env[k] = rms > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(rms)) : FLOOR_DB;
  }
  const diff = new Float64Array(frames);
  for (let k = 1; k < frames; k++) diff[k] = Math.max(0, (env[k] as number) - (env[k - 1] as number));
  const sorted = Array.from(diff).sort((a, b) => a - b);
  const med = median(sorted);
  const mad = median(sorted.map((d) => Math.abs(d - med)).sort((a, b) => a - b));
  const threshold = Math.max(MIN_RISE_DB, med + 3 * mad);
  const candidates: { k: number; strength: number }[] = [];
  for (let k = 1; k < frames; k++) {
    const d = diff[k] as number;
    if (d <= threshold || (env[k] as number) < SILENCE_DB) continue;
    if (d < (diff[k - 1] as number) || d < (k + 1 < frames ? (diff[k + 1] as number) : 0)) continue;
    candidates.push({ k, strength: d });
  }
  candidates.sort((a, b) => b.strength - a.strength || a.k - b.k);
  const gap = ONSET_MIN_GAP_S * sampleRate;
  const kept: number[] = [];
  for (const c of candidates) {
    if (kept.length >= limit) break;
    const at = first + c.k * hop;
    if (kept.every((o) => Math.abs(o - at) >= gap)) kept.push(at);
  }
  kept.sort((a, b) => a - b);
  const times = kept.map((i) => i / sampleRate).filter((t) => t >= s.start && t < s.end);
  const out: ChopSlice[] = [];
  times.forEach((t, i) => {
    const end = i + 1 < times.length ? (times[i + 1] as number) : s.end;
    if (end - t >= ONSET_MIN_GAP_S - 1e-9) out.push({ start: t, end });
    else if (out.length > 0) (out[out.length - 1] as ChopSlice).end = end; // a short last slice merges back
  });
  return out;
}
