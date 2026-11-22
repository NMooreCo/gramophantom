// Pure bar arithmetic for the tempo lock. No clock, DOM or Web Audio use.

const BEATS_PER_BAR = 4;
const SECONDS_PER_MINUTE = 60;

/** Length of one bar of 4/4 at `tempo` BPM, in seconds (240 / tempo). */
export function barSeconds(tempo: number): number {
  return (BEATS_PER_BAR * SECONDS_PER_MINUTE) / tempo;
}

/** Length of a source of `sourceSeconds` after stretching by `rate` (sourceSeconds / rate). */
export function stretchedSeconds(sourceSeconds: number, rate: number): number {
  return sourceSeconds / rate;
}

/**
 * Scheduled playback length of `bars` bars of a Stem: the n-bar length at the
 * folded tempo, divided by the stretch rate.
 */
export function scheduledPlaybackSeconds(bars: number, foldedTempo: number, rate: number): number {
  return stretchedSeconds(bars * barSeconds(foldedTempo), rate);
}
