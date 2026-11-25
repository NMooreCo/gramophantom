// Tune-to-record: detune a frequency by a number of cents. Pure.

export function detune(freq: number, cents: number): number {
  return freq * Math.pow(2, cents / 1200);
}
