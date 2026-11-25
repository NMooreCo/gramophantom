// Pure level helpers over sample data. No clock, DOM or Web Audio use.

/** Largest absolute sample; non-finite samples are ignored; 0 for no samples. */
export function peakOf(samples: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.abs(samples[i]!);
    if (v > peak && Number.isFinite(v)) peak = v;
  }
  return peak;
}

/** Peak of each slice over all its channels. `data[slice][channel]` holds the samples. */
export function sliceLevels(data: readonly (readonly ArrayLike<number>[])[]): number[] {
  return data.map((channels) => channels.reduce((p, ch) => Math.max(p, peakOf(ch)), 0));
}

/** Peak over the span [start, end] seconds of all channels, clamped to the samples held. */
export function spanPeak(
  channels: readonly ArrayLike<number>[],
  sampleRate: number,
  start: number,
  end: number,
): number {
  if (!Number.isFinite(sampleRate) || !(sampleRate > 0) || !Number.isFinite(start) || !Number.isFinite(end)) return 0;
  let peak = 0;
  for (const ch of channels) {
    const from = Math.max(0, Math.floor(start * sampleRate));
    const to = Math.min(ch.length, Math.ceil(end * sampleRate));
    for (let i = from; i < to; i += 1) {
      const v = Math.abs(ch[i]!);
      if (v > peak && Number.isFinite(v)) peak = v;
    }
  }
  return peak;
}

/**
 * Attenuate-only peak guard. Returns a copy of `samples` scaled by a single gain of 1 or less so
 * the peak does not pass `ceilingDb` (dBFS, default -1). Never boosts: quiet audio is returned
 * unchanged with `gainDb` 0. Non-finite samples become 0.
 */
export function peakGuard(
  samples: ArrayLike<number>,
  ceilingDb = -1,
): { samples: Float32Array; gainDb: number } {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i]!;
    out[i] = Number.isFinite(v) ? v : 0;
  }
  const ceiling = Number.isFinite(ceilingDb) ? 10 ** (ceilingDb / 20) : 10 ** (-1 / 20);
  const peak = peakOf(out);
  if (!(peak > ceiling)) return { samples: out, gainDb: 0 };
  // Scale a hair under the ceiling so Float32 rounding cannot land above it.
  const gain = Math.min(1, (ceiling / peak) * (1 - 1e-7));
  for (let i = 0; i < out.length; i += 1) out[i] = out[i]! * gain;
  return { samples: out, gainDb: 20 * Math.log10(gain) };
}

// ---- Mixing desk level functions (appended; the functions above are unchanged) ----

import { LEVEL_FLOOR, LEVEL_MAX } from "./deskModel.js";

/** Lowest finite fader Level, dB. Same value as `LEVEL_FLOOR` in deskModel.ts. */
export const LEVEL_FLOOR_DB: number = LEVEL_FLOOR;
/** Highest fader Level, dB. Same value as `LEVEL_MAX` in deskModel.ts. */
export const LEVEL_MAX_DB: number = LEVEL_MAX;

/** dB to linear. -Infinity gives 0. NaN gives 1 (0 dB). Finite values clamp to [-60, 6]; +Infinity clamps to 6. */
export function levelToGain(db: number): number {
  if (Number.isNaN(db)) return 1;
  if (db === Number.NEGATIVE_INFINITY) return 0;
  return 10 ** (Math.min(LEVEL_MAX_DB, Math.max(LEVEL_FLOOR_DB, db)) / 20);
}

/** Linear to dB for the fader. gain <= 0 gives -Infinity. NaN gives 0. Clamps to [-60, 6]. */
export function gainToLevel(gain: number): number {
  if (Number.isNaN(gain)) return 0;
  if (gain <= 0) return Number.NEGATIVE_INFINITY;
  if (gain === Number.POSITIVE_INFINITY) return LEVEL_MAX_DB;
  return Math.min(LEVEL_MAX_DB, Math.max(LEVEL_FLOOR_DB, 20 * Math.log10(gain)));
}

/**
 * Attenuate-only peak guard over several channels with ONE common gain, so the left to right
 * ratio is kept. Same formula as `peakGuard`; with one channel the result is the same.
 */
export function peakGuardCommon(
  channels: readonly ArrayLike<number>[],
  ceilingDb = -1,
): { channels: Float32Array[]; gainDb: number } {
  const out = channels.map((ch) => {
    const copy = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i += 1) {
      const v = ch[i]!;
      copy[i] = Number.isFinite(v) ? v : 0;
    }
    return copy;
  });
  const ceiling = Number.isFinite(ceilingDb) ? 10 ** (ceilingDb / 20) : 10 ** (-1 / 20);
  const peak = out.reduce((p, ch) => Math.max(p, peakOf(ch)), 0);
  if (!(peak > ceiling)) return { channels: out, gainDb: 0 };
  const gain = Math.min(1, (ceiling / peak) * (1 - 1e-7));
  for (const ch of out) for (let i = 0; i < ch.length; i += 1) ch[i] = ch[i]! * gain;
  return { channels: out, gainDb: 20 * Math.log10(gain) };
}
