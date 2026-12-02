import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { passageTempo, stretchRatio } from "../../src/app/audio/passages";
import { planTempo } from "../../src/app/audio/starterTempo";
import { ROLES, tempoCase } from "./tempo-plan-gen";

const inRange = (r: number): boolean => r >= 0.97 && r <= 1.03;

/**
 * Feature: better-songs, Property 140: Every chosen Passage's stretch ratio is in range, or it is marked to stretch
 * **Validates: Requirements 3.4, 3.5, 3.6, 3.8**
 */
describe("P140 stretch ratio in range", () => {
  it("is in 0.97..1.03 whenever a candidate for the Role has one at the final tempo, else mustStretch", () => {
    fc.assert(
      fc.property(tempoCase, ({ lane, byRole, alternativesByRole }) => {
        const plan = planTempo(lane, byRole, alternativesByRole);
        for (const role of ROLES) {
          const ratioOf = (p: Parameters<typeof passageTempo>[1]) =>
            stretchRatio(passageTempo(lane, p), plan.sessionTempo);
          const candidates = [byRole[role], ...alternativesByRole[role]];
          const finalRatio = ratioOf(plan.passages[role]);
          // the flag always tells the truth about the final ratio
          expect(plan.mustStretch[role]).toBe(!inRange(finalRatio));
          if (candidates.some((c) => inRange(ratioOf(c)))) {
            expect(inRange(finalRatio)).toBe(true);
            expect(plan.mustStretch[role]).toBe(false);
          } else {
            expect(plan.mustStretch[role]).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
