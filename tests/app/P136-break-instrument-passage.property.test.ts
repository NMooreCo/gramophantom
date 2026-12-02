// Feature: better-songs, Property 136: The Break gets an instrument-holding passage when one exists
// **Validates: Requirements 2.7, 2.8**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles } from "../../src/app/audio/starterRoles.js";
import { roleCandidatesP136 } from "./generators.js";

const RUNS = { numRuns: 100 };
const loud = (c: { bandMean: number; instrumentMean: number }): number => c.bandMean + c.instrumentMean;
const seeded = (seed: number) => {
  let s = seed >>> 0;
  return (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

describe("P136 Break and no-voice roles", () => {
  it("the Break is an Instrument_Passage holding instrument sound when enough exist", () => {
    fc.assert(
      fc.property(roleCandidatesP136({ voice: true, min: 4 }), fc.integer(), (cands, seed) => {
        const pool = cands.filter((c) => c.everyVoiceBarQuiet && c.hasInstrumentSound);
        // Other Roles can take at most three Passages, so with four or more the Break still has one.
        fc.pre(pool.length >= 4);
        const roles = assignRoles(cands, true, seeded(seed));
        const picked = cands.find((c) => c.passage.startBeat === roles.break.startBeat)!;
        expect(picked.everyVoiceBarQuiet).toBe(true);
        expect(picked.hasInstrumentSound).toBe(true);
      }),
      RUNS,
    );
  });

  it("with no instrument sound anywhere, the Break holds band sound only", () => {
    fc.assert(
      fc.property(roleCandidatesP136({ voice: true, min: 5 }), fc.integer(), (raw, seed) => {
        const cands = raw.map((c) => ({ ...c, hasInstrumentSound: false }));
        const pool = cands.filter((c) => c.everyVoiceBarQuiet && c.bandMean > 0);
        fc.pre(pool.length >= 4);
        const roles = assignRoles(cands, true, seeded(seed));
        const picked = cands.find((c) => c.passage.startBeat === roles.break.startBeat)!;
        expect(picked.everyVoiceBarQuiet).toBe(true);
        expect(picked.bandMean).toBeGreaterThan(0);
      }),
      RUNS,
    );
  });

  it("no voice Lane: Chorus is the loudest, Intro and Break are no louder than Verse or Chorus", () => {
    fc.assert(
      fc.property(roleCandidatesP136({ voice: false, min: 4 }), fc.integer(), (cands, seed) => {
        const roles = assignRoles(cands, false, seeded(seed));
        const of = (r: keyof typeof roles) => loud(cands.find((c) => c.passage.startBeat === roles[r].startBeat)!);
        const all = cands.map(loud);
        expect(of("chorus")).toBe(Math.max(...all));
        expect(of("intro")).toBe(Math.min(...all));
        expect(of("break")).toBeLessThanOrEqual(of("verse"));
        expect(of("break")).toBeLessThanOrEqual(of("chorus"));
      }),
      RUNS,
    );
  });
});
