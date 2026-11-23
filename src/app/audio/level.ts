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
