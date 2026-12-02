import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { passageTempo } from "../../src/app/audio/passages";
import { planTempo } from "../../src/app/audio/starterTempo";
import { ROLES, tempoCase } from "./tempo-plan-gen";

/**
 * Feature: better-songs, Property 139: The Session_Tempo is the rounded median of the four passage tempos
 * **Validates: Requirements 3.2, 3.4, 3.5**
 */
describe("P139 session tempo median", () => {
  it("equals the rounded median of the final four own tempos, a whole number in 60..180", () => {
    fc.assert(
      fc.property(tempoCase, ({ lane, byRole, alternativesByRole }) => {
        const plan = planTempo(lane, byRole, alternativesByRole);
        const own = ROLES.map((r) => passageTempo(lane, plan.passages[r])).sort((a, b) => a - b);
        const median = ((own[1] as number) + (own[2] as number)) / 2;
        const expected = Math.min(180, Math.max(60, Math.round(median)));
        expect(plan.sessionTempo).toBe(expected);
        expect(Number.isInteger(plan.sessionTempo)).toBe(true);
        expect(plan.sessionTempo).toBeGreaterThanOrEqual(60);
        expect(plan.sessionTempo).toBeLessThanOrEqual(180);
      }),
      { numRuns: 200 },
    );
  });
});
