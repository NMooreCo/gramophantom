// better-songs (task 5.2): a Beat_Lane whose tempo changes between segments, plus a chosen Passage
// and a list of alternatives per Role, so planTempo has real work to do.
import fc from "fast-check";
import { allPassages } from "../../src/app/audio/passages";
import type { BeatLane, Passage } from "../../src/app/audio/passages";
import type { Role } from "../../src/app/audio/starterForm";

export const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];

const finite = { noNaN: true, noDefaultInfinity: true } as const;

const segment = fc.record({
  bpm: fc.double({ min: 50, max: 200, ...finite }),
  beats: fc.integer({ min: 16, max: 64 }),
});

/** A Beat_Lane of 2 to 5 segments, each at its own steady tempo. */
export const steppedLane: fc.Arbitrary<BeatLane> = fc
  .tuple(fc.array(segment, { minLength: 2, maxLength: 5 }), fc.double({ min: 0, max: 2, ...finite }))
  .map(([segments, start]) => {
    const beats: number[] = [start];
    for (const s of segments) {
      for (let i = 0; i < s.beats; i++) beats.push((beats[beats.length - 1] as number) + 60 / s.bpm);
    }
    return { kind: "band", beats, durationSeconds: (beats[beats.length - 1] as number) + 1 };
  })
  .filter((lane) => lane.beats.length >= 33);

export interface TempoCase {
  lane: BeatLane;
  byRole: Record<Role, Passage>;
  alternativesByRole: Record<Role, readonly Passage[]>;
}

/** A lane, one chosen Passage per Role, and 0 to 6 alternatives per Role, all from the lane. */
export const tempoCase: fc.Arbitrary<TempoCase> = steppedLane
  .filter((lane) => allPassages(lane, true).length > 0)
  .chain((lane) => {
    const all = allPassages(lane, true);
    const pick = fc.constantFrom(...all);
    const alts = fc.array(pick, { maxLength: 6 });
    return fc
      .tuple(fc.tuple(pick, pick, pick, pick), fc.tuple(alts, alts, alts, alts))
      .map(([chosen, options]) => ({
        lane,
        byRole: { intro: chosen[0], verse: chosen[1], chorus: chosen[2], break: chosen[3] },
        alternativesByRole: { intro: options[0], verse: options[1], chorus: options[2], break: options[3] },
      }));
  });
