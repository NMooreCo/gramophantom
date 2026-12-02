// Feature: better-songs, Property 137: No Role is ever left without a Passage, and at least two Passages differ
// **Validates: Requirements 2.9, 2.10, 2.11**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { allPassages, chooseBeatLane } from "../../src/app/audio/passages.js";
import type { BeatLane } from "../../src/app/audio/passages.js";
import { buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import { TAKE_SPREAD, assignRoles, buildCandidates, hasRoom, overlaps, qualifyingByRole } from "../../src/app/audio/starterRoles.js";
import type { Role, RoleCandidate } from "../../src/app/audio/starterRoles.js";
import { chooseSessionTempo, isWithinTempo } from "../../src/app/audio/starterTempo.js";
import { roleCandidatesLayout, roleCandidatesP136, starterInputLongRecord, starterInputWithBeatMap } from "./generators.js";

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

const disjoint = (list: readonly { startBeat: number; endBeat: number }[]): boolean =>
  list.every((a, i) => list.every((b, j) => j <= i || !overlaps(a, b)));

/** Takes 1 to 8 exactly as buildStarter chooses them: Take 1 plain, later Takes avoid Take 1 and spread. */
function allTakes(cands: RoleCandidate[], voice: boolean, seed: number): Record<Role, { startBeat: number; endBeat: number }>[] {
  const first = assignRoles(cands, voice, seeded(seed + 1));
  const out = [first];
  for (let take = 2; take <= 8; take++) {
    out.push(assignRoles(cands, voice, seeded(seed + take), { avoid: first, spread: TAKE_SPREAD }));
  }
  return out;
}

describe("P137 (Part A2) non-overlap when the Beat_Map has Room", () => {
  const layouts = fc.boolean().chain((voice) =>
    fc.tuple(fc.constant(voice), fc.oneof(roleCandidatesLayout({ voice, room: true }), roleCandidatesP136({ voice, min: 4 }))),
  );

  it("with Room, the four Passages pairwise do not overlap for Take 1 and Takes 2 to 8", () => {
    fc.assert(
      fc.property(layouts, fc.integer({ min: 0, max: 0xffffff }), ([voice, cands], seed) => {
        expect(hasRoom(cands)).toBe(true);
        for (const roles of allTakes(cands, voice, seed)) {
          expect(disjoint(ROLES.map((r) => roles[r]))).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it("with Room, the Break comes from a different stretch than the Intro", () => {
    fc.assert(
      fc.property(layouts, fc.integer({ min: 0, max: 0xffffff }), ([voice, cands], seed) => {
        for (const roles of allTakes(cands, voice, seed)) expect(overlaps(roles.break, roles.intro)).toBe(false);
      }),
      RUNS,
    );
  });

  it("without Room, with four or more candidates the four Passages are still distinct and are candidates", () => {
    fc.assert(
      fc.property(
        fc.boolean().chain((voice) => fc.tuple(fc.constant(voice), roleCandidatesLayout({ voice, room: false }))),
        fc.integer({ min: 0, max: 0xffffff }),
        ([voice, cands], seed) => {
          expect(hasRoom(cands)).toBe(false);
          const keys = new Set(cands.map((c) => key(c.passage)));
          for (const roles of allTakes(cands, voice, seed)) {
            for (const r of ROLES) expect(keys.has(key(roles[r]))).toBe(true);
            expect(new Set(ROLES.map((r) => key(roles[r]))).size).toBe(4);
          }
        },
      ),
      RUNS,
    );
  });

  it("through buildStarter on beat-mapped inputs: overlapping Scene phrases mean the record has no Room", () => {
    const inputs = fc.oneof(starterInputWithBeatMap(), starterInputLongRecord().chain((i) => fc.integer({ min: 1, max: 8 }).map((take) => ({ ...i, take }))));
    let withRoom = 0;
    fc.assert(
      fc.property(inputs, (input: StarterInput) => {
        const s = buildStarter(input);
        if (s.fallback) return;
        // Recompute Room as buildStarter does.
        const measured = (input.lanes ?? []).filter((l) => !l.greyed);
        const beatLanes: BeatLane[] = [];
        for (const l of measured) {
          if (l.beats !== undefined && l.durationSeconds !== null) beatLanes.push({ kind: l.kind, beats: l.beats, durationSeconds: l.durationSeconds });
        }
        const beatLane = chooseBeatLane(beatLanes) as BeatLane;
        const energy = (k: string) => measured.find((l) => l.kind === k)?.energies;
        const voice = energy("voice");
        const unfiltered = buildCandidates(allPassages(beatLane, input.recordStyle === "blues"), { voice, band: energy("band"), instruments: [] });
        const tempo = chooseSessionTempo(beatLane, qualifyingByRole(unfiltered, voice !== undefined));
        const cands = unfiltered.map((c) => ({ ...c, withinTempo: isWithinTempo(beatLane, c.passage, tempo) }));
        const spans = s.scenes.map((sc) => sc.phrase as { start: number; end: number });
        const clash = spans.some((a, i) => spans.some((b, j) => j > i && a.start < b.end && b.start < a.end));
        if (hasRoom(cands)) {
          withRoom++;
          expect(clash).toBe(false);
        }
        if (clash) expect(hasRoom(cands)).toBe(false);
      }),
      RUNS,
    );
    expect(withRoom).toBeGreaterThan(0);
  });
});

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
