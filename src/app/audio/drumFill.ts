// Pure drum fill: a 16-step Drum_Roll for the last bar of a Section.
// No I/O, no clock, no Math.random. Uses only the voices of grid.ts.

import { DRUM_VOICES, STEPS, type Pattern } from "./grid";
import { mulberry32 } from "./prng";

const FILL_START = 8;
const GUARD_START = 12;
const SNARE = DRUM_VOICES.indexOf("snare");
const CLAP = DRUM_VOICES.indexOf("clap");

/**
 * Returns a new 16-step pattern of the known voices. Steps 0 to 7 follow the
 * source pattern (so the kick stays on Step 0 when it has one). Steps 8 to 15
 * are drawn from mulberry32(seed): snare hits, with clap hits on some steps.
 * At least one hit always lands in Steps 12 to 15. Never mutates the input.
 */
export function makeFill(pattern: Pattern, seed: number): Pattern {
  const out = DRUM_VOICES.map((_, v) =>
    Array.from({ length: STEPS }, (_, s) => s < FILL_START && pattern[v]?.[s] === true),
  );
  // Fixed draw order so the result depends only on the seed.
  const rand = mulberry32(seed);
  for (let s = FILL_START; s < STEPS; s++) {
    // Denser towards the end of the bar.
    const chance = s < GUARD_START ? 0.5 : 0.75;
    if (rand() < chance) out[SNARE]![s] = true;
    if (rand() < 0.25) out[CLAP]![s] = true;
  }
  let guard = false;
  for (let s = GUARD_START; s < STEPS; s++) {
    for (let v = 0; v < DRUM_VOICES.length; v++) if (out[v]![s]) guard = true;
  }
  if (!guard) {
    const pick = GUARD_START + Math.min(STEPS - GUARD_START - 1, Math.floor(rand() * (STEPS - GUARD_START)));
    out[SNARE]![pick] = true;
  }
  return out;
}
