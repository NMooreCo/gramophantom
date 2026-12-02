import { beatEnergies, type BeatEnergies } from '../audio/loudness';

export interface MeasuredLoudness {
  energies: BeatEnergies;
}

interface CacheEntry {
  beats: readonly number[];
  result: MeasuredLoudness;
}

const cache = new WeakMap<AudioBuffer, CacheEntry>();

function sameBeats(a: readonly number[], b: readonly number[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Measures beat energies for one Lane's buffer against one Beat_Map, once per buffer.
 * The cache is keyed by the AudioBuffer and re-measures when the beats differ in content.
 * Reads channel 0 only; touches no AudioContext.
 */
export function measureLoudness(buffer: AudioBuffer, beats: readonly number[]): MeasuredLoudness {
  const hit = cache.get(buffer);
  if (hit && sameBeats(hit.beats, beats)) return hit.result;
  const result: MeasuredLoudness = {
    energies: beatEnergies(buffer.getChannelData(0), buffer.sampleRate, beats),
  };
  cache.set(buffer, { beats: [...beats], result });
  return result;
}
