// Pure waveform peak reduction. No DOM or Web Audio use.

/**
 * Reduce `samples` to `buckets` peak values in [0, 1]. Each value is the
 * largest absolute sample in its bucket, clamped to 1. Silence, empty input
 * and non-finite samples give 0. A bucket count that is not a positive
 * integer gives an empty array. Deterministic.
 */
export function peaksOf(samples: ArrayLike<number>, buckets: number): number[] {
  if (!Number.isInteger(buckets) || buckets <= 0) return [];
  const peaks = new Array<number>(buckets).fill(0);
  const length = samples.length;
  if (length === 0) return peaks;

  for (let b = 0; b < buckets; b++) {
    const start = Math.floor((b * length) / buckets);
    // Every bucket covers at least one sample when length < buckets.
    const end = Math.max(start + 1, Math.floor(((b + 1) * length) / buckets));
    let max = 0;
    for (let i = start; i < end && i < length; i++) {
      const v = Math.abs(samples[i] as number);
      if (Number.isFinite(v) && v > max) max = v;
    }
    peaks[b] = Math.min(1, max);
  }
  return peaks;
}
