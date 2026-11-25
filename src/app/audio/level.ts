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
