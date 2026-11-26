// Shared fast-check arbitraries for a valid Intro, Ending and Ends (spec: song-endings, task 2.1).
// Kept apart from tests/app/ends-generators.ts so tests/app/generators.ts can draw the Ends of a Project
// without importing a module that itself imports generators.ts. This file imports nothing from the tests.
// No generator here holds a slur or offensive string.
import fc from "fast-check";
import { COUNT_IN_SOUNDS, ENDS_RANGES, HOLD_ENDS } from "../../src/app/audio/songEnds.js";
import type { Ending, Ends, Intro } from "../../src/app/audio/songEnds.js";

const int = (r: { readonly min: number; readonly max: number }): fc.Arbitrary<number> => fc.integer({ min: r.min, max: r.max });

// ---------- Intros and Endings inside the ranges of Requirement 1 ----------

export const introNone = (): fc.Arbitrary<Intro> => fc.constant({ kind: "none" } as const);

export const introCountIn = (): fc.Arbitrary<Intro> =>
  fc.record({
    kind: fc.constant("count-in" as const),
    bars: fc.constantFrom(1 as const, 2 as const),
    sound: fc.constantFrom(...COUNT_IN_SOUNDS),
  });

export const introPickup = (): fc.Arbitrary<Intro> =>
  fc.record({ kind: fc.constant("pickup" as const), beats: fc.constantFrom(1 as const, 2 as const, 3 as const) });

export const introFadeIn = (): fc.Arbitrary<Intro> =>
  fc.record({ kind: fc.constant("fade-in" as const), bars: fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const) });

export const intro = (): fc.Arbitrary<Intro> => fc.oneof(introNone(), introCountIn(), introPickup(), introFadeIn());

const holdBeats = fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const);
const ritBars = fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const);
const endPercent = int(ENDS_RANGES.endPercent);

export const endingNone = (): fc.Arbitrary<Ending> => fc.constant({ kind: "none" } as const);
export const endingCold = (): fc.Arbitrary<Ending> => fc.constant({ kind: "cold" } as const);

export const endingHold = (): fc.Arbitrary<Ending> =>
  fc.record({ kind: fc.constant("hold" as const), beats: holdBeats, end: fc.constantFrom(...HOLD_ENDS) });

export const endingRitardando = (): fc.Arbitrary<Ending> =>
  fc.record({ kind: fc.constant("ritardando" as const), bars: ritBars, endPercent });

export const endingHoldRitardando = (): fc.Arbitrary<Ending> =>
  fc.record({
    kind: fc.constant("hold-ritardando" as const),
    beats: holdBeats,
    end: fc.constantFrom(...HOLD_ENDS),
    bars: ritBars,
    endPercent,
  });

export const endingFade = (): fc.Arbitrary<Ending> =>
  fc.record({
    kind: fc.constant("fade" as const),
    bars: fc.constantFrom(2 as const, 3 as const, 4 as const, 5 as const, 6 as const, 7 as const, 8 as const),
  });

export const ending = (): fc.Arbitrary<Ending> =>
  fc.oneof(endingNone(), endingHold(), endingRitardando(), endingHoldRitardando(), endingFade(), endingCold());

/** Any Intro and any Ending. */
export const ends = (): fc.Arbitrary<Ends> => fc.record({ intro: intro(), ending: ending() });
