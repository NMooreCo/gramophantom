// Feature: better-songs, Property 137: No Role is ever left without a Passage, and at least two Passages differ
// **Validates: Requirements 2.9, 2.10, 2.11**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles } from "../../src/app/audio/starterRoles.js";
import type { Role } from "../../src/app/audio/starterRoles.js";
import { roleCandidatesP136 } from "./generators.js";

const RUNS = { numRuns: 100 };
const ROLES: Role[] = ["intro", "verse", "chorus", "break"];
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
const key = (p: { startBeat: number; endBeat: number }) => `${p.startBeat}:${p.endBeat}`;

describe("P137 roles are complete and distinct", () => {
  it("every Role is filled with a candidate Passage; distinct Passages whenever enough exist", () => {
    fc.assert(
      fc.property(
        fc.boolean().chain((voice) => fc.tuple(fc.constant(voice), roleCandidatesP136({ voice }))),
        fc.integer(),
        ([voice, cands], seed) => {
          const roles = assignRoles(cands, voice, seeded(seed));
          const keys = new Set(cands.map((c) => key(c.passage)));
          for (const r of ROLES) expect(keys.has(key(roles[r]))).toBe(true);
          const used = new Set(ROLES.map((r) => key(roles[r])));
          if (cands.length >= 2) expect(used.size).toBeGreaterThanOrEqual(2);
          if (cands.length >= 4) expect(used.size).toBe(4);
        },
      ),
      RUNS,
    );
  });

  it("a record with one Passage gives all four Roles that Passage", () => {
    fc.assert(
      fc.property(fc.boolean(), roleCandidatesP136({ voice: true, min: 1, max: 1 }), fc.integer(), (voice, cands, seed) => {
        const roles = assignRoles(cands, voice, seeded(seed));
        for (const r of ROLES) expect(key(roles[r])).toBe(key(cands[0]!.passage));
      }),
      RUNS,
    );
  });

  it("two runs with the same seed agree", () => {
    fc.assert(
      fc.property(fc.boolean(), roleCandidatesP136({ voice: true }), fc.integer(), (voice, cands, seed) => {
        expect(assignRoles(cands, voice, seeded(seed))).toEqual(assignRoles(cands, voice, seeded(seed)));
      }),
      RUNS,
    );
  });

  it("the rng alone decides ties", () => {
    // All Passages equally loud (no voice): the first pick is the lowest or highest candidate as the rng says.
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), fc.integer({ min: 0, max: 4 }), (n, level) => {
        const cands = Array.from({ length: n }, (_, i) => ({
          passage: { startBeat: i * 16, endBeat: i * 16 + 16, start: i * 8, end: i * 8 + 8, lengthBars: 4 as const },
          voiceMean: 0,
          bandMean: level,
          instrumentMean: 0,
          everyVoiceBarQuiet: true,
          hasInstrumentSound: false,
          firstVoicedBeat: null,
        }));
        expect(assignRoles(cands, false, () => 0).chorus.startBeat).toBe(0);
        expect(assignRoles(cands, false, () => 0.999999).chorus.startBeat).toBe((n - 1) * 16);
      }),
      RUNS,
    );
  });

  it("with no ties the rng makes no difference", () => {
    fc.assert(
      fc.property(roleCandidatesP136({ voice: false, min: 1, max: 3, distinctLoud: true }), fc.integer(), fc.integer(), (cands, a, b) => {
        expect(assignRoles(cands, false, seeded(a))).toEqual(assignRoles(cands, false, seeded(b)));
      }),
      RUNS,
    );
  });
});
