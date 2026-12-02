import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { passageTempo, tempoFold } from "../../src/app/audio/passages";
import type { BeatLane, Passage } from "../../src/app/audio/passages";
import { isWithinTempo, MAX_STRETCH_RATIO, MIN_STRETCH_RATIO, planTempo } from "../../src/app/audio/starterTempo";
import { ROLES, tempoCase } from "./tempo-plan-gen";

/**
 * Feature: better-songs, Property 140: Every chosen Passage is within 1% of the Session_Tempo, or it is marked to stretch
 * **Validates: Requirements 3.4, 3.5, 3.6, 3.8**
 */
describe("P140 stretch ratio in range", () => {
  const check = (lane: BeatLane, byRole: Record<(typeof ROLES)[number], Passage>, alts: Record<(typeof ROLES)[number], readonly Passage[]>, given?: number): void => {
    const plan = planTempo(lane, byRole, alts, given);
    for (const role of ROLES) {
      const final = plan.passages[role];
      const within = isWithinTempo(lane, final, plan.sessionTempo);
      // the flag always tells the truth about the final Passage
      expect(plan.mustStretch[role]).toBe(!within);
      if (within) {
        const ratio = passageTempo(lane, final) / plan.sessionTempo;
        expect(tempoFold(lane, final)).toBe(0);
        expect(ratio).toBeGreaterThanOrEqual(MIN_STRETCH_RATIO);
        expect(ratio).toBeLessThanOrEqual(MAX_STRETCH_RATIO);
      } else {
        // marked to stretch only when no candidate (pick or alternative) was within tempo
        for (const c of [byRole[role], ...alts[role]]) expect(isWithinTempo(lane, c, plan.sessionTempo)).toBe(false);
      }
    }
  };

  it("keeps or finds a within-tempo Passage per Role, else mustStretch with no candidate within tempo", () => {
    fc.assert(
      fc.property(tempoCase, ({ lane, byRole, alternativesByRole }) => check(lane, byRole, alternativesByRole)),
      { numRuns: 200 },
    );
  });

  it("holds for a given Session_Tempo taken from a candidate's own tempo", () => {
    fc.assert(
      fc.property(tempoCase, fc.nat(), ({ lane, byRole, alternativesByRole }, i) => {
        const pool = [...ROLES.map((r) => byRole[r]), ...ROLES.flatMap((r) => alternativesByRole[r])];
        const given = Math.min(180, Math.max(60, Math.round(passageTempo(lane, pool[i % pool.length] as Passage))));
        check(lane, byRole, alternativesByRole, given);
      }),
      { numRuns: 200 },
    );
  });
});
