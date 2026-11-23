// Pure mini-waveform data for the pads: 32 peaks for each of the 8 slices of a phrase.
// No clock, DOM or Web Audio use.

import { sliceSelection } from "./chop.js";
import type { PhraseSelection } from "./chop.js";
import { peaksOf } from "./peaks.js";

export const PAD_WAVE_BUCKETS = 32;

/**
 * Peaks (0 to 1) of each of the 8 slices of `selection`, read from `samples` at `sampleRate`.
 * A slice outside the samples, or a bad rate, gives 32 zeros. Always returns 8 arrays of 32.
 */
export function slicePeaks(
  samples: Float32Array,
  sampleRate: number,
  selection: PhraseSelection,
  buckets: number = PAD_WAVE_BUCKETS,
): number[][] {
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 0;
  return sliceSelection(selection).map((s) => {
    if (rate === 0) return peaksOf([], buckets);
    const from = Math.max(0, Math.min(samples.length, Math.floor(s.start * rate)));
    const to = Math.max(from, Math.min(samples.length, Math.ceil(s.end * rate)));
    return peaksOf(samples.subarray(from, to), buckets);
  });
}
