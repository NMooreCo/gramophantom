/**
 * Loudness_Profile maths. Pure: plain numbers in, plain numbers out. No DOM, no clock, no random
 * value, no AudioContext or AudioBuffer.
 *
 * The profile is stored per beat interval (mean-square energy), so a Bar's RMS at any start beat
 * comes from four beat energies, whatever the downbeat phase of the record.
 */

/** Mean-square energy of each beat interval: index i covers [beats[i], beats[i+1]). Length beats.length - 1. */
export type BeatEnergies = readonly number[];

/** A Bar is four beats. */
const BEATS_PER_BAR = 4;

/** A Bar of the voice Lane is voiced when its RMS is at least this fraction of the Lane's 90th-percentile Bar RMS. */
export const VOICE_PRESENT_FRACTION = 0.35;

/**
 * Mean of the squared samples in each beat interval [beats[i], beats[i+1]) at `sampleRate`.
 * An interval that is empty, reversed, or lies outside the samples has energy 0.
 */
export function beatEnergies(
  samples: Float32Array,
  sampleRate: number,
  beats: readonly number[],
): BeatEnergies {
  const out: number[] = [];
  for (let i = 0; i + 1 < beats.length; i++) {
    const from = Math.max(0, Math.round((beats[i] ?? 0) * sampleRate));
    const to = Math.min(samples.length, Math.round((beats[i + 1] ?? 0) * sampleRate));
    if (!(to > from)) {
      out.push(0);
      continue;
    }
    let sum = 0;
    for (let s = from; s < to; s++) {
      const v = samples[s] ?? 0;
      sum += v * v;
    }
    out.push(sum / (to - from));
  }
  return out;
}

/** RMS of the four consecutive beat energies starting at `beatIndex`; 0 when the Bar does not fit. */
export function barRms(energies: BeatEnergies, beatIndex: number): number {
  if (!Number.isInteger(beatIndex) || beatIndex < 0 || beatIndex + BEATS_PER_BAR > energies.length) {
    return 0;
  }
  let sum = 0;
  for (let k = 0; k < BEATS_PER_BAR; k++) sum += energies[beatIndex + k] ?? 0;
  return Math.sqrt(sum / BEATS_PER_BAR);
}

/** The Loudness_Profile: `barRms` at every possible Bar start (beats.length - 4 entries). */
export function loudnessProfile(energies: BeatEnergies): readonly number[] {
  const count = Math.max(0, energies.length - BEATS_PER_BAR + 1);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(barRms(energies, i));
  return out;
}

/** 90th-percentile value (nearest rank) of a Loudness_Profile, or 0 for an empty profile. */
export function percentile90(profile: readonly number[]): number {
  if (profile.length === 0) return 0;
  const sorted = [...profile].sort((a, b) => a - b);
  return sorted[Math.ceil(0.9 * sorted.length) - 1] ?? 0;
}

/**
 * True when a Bar's RMS is at least VOICE_PRESENT_FRACTION times the voice Lane's 90th-percentile
 * Bar RMS. A silent Bar (RMS 0) is never voiced, even when the whole Lane is silent.
 */
export function isVoicedBar(barRmsValue: number, voiceP90: number): boolean {
  return barRmsValue > 0 && barRmsValue >= VOICE_PRESENT_FRACTION * voiceP90;
}
