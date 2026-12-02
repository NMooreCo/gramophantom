import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { passageTempo } from "../../src/app/audio/passages";
import { chooseSessionTempo, planTempo } from "../../src/app/audio/starterTempo";
import { ROLES, tempoCase } from "./tempo-plan-gen";

/**
 * Feature: better-songs, Property 139: The Session_Tempo is the rounded median of the candidate span tempos, chosen first
 * **Validates: Requirements 3.2, 3.4, 3.5**
 */
describe("P139 session tempo median", () => {
  it("chooseSessionTempo is the rounded, clamped median of the distinct qualifying passages' tempos", () => {
    fc.assert(
      fc.property(tempoCase, ({ lane, alternativesByRole }) => {
        const distinct = new Map<string, number>();
        for (const r of ROLES) {
          for (const p of alternativesByRole[r]) distinct.set(`${p.startBeat}:${p.endBeat}`, passageTempo(lane, p));
        }
        const tempos = [...distinct.values()].sort((a, b) => a - b);
        const got = chooseSessionTempo(lane, alternativesByRole);
        expect(Number.isInteger(got)).toBe(true);
        expect(got).toBeGreaterThanOrEqual(60);
        expect(got).toBeLessThanOrEqual(180);
        if (tempos.length === 0) return;
        const m = tempos.length >> 1;
        const median = tempos.length % 2 ? (tempos[m] as number) : ((tempos[m - 1] as number) + (tempos[m] as number)) / 2;
        expect(got).toBe(Math.min(180, Math.max(60, Math.round(median))));
      }),
      { numRuns: 200 },
    );
  });

  it("planTempo uses the given Session_Tempo, else the one chooseSessionTempo picks from the alternatives", () => {
    fc.assert(
      fc.property(tempoCase, fc.integer({ min: 60, max: 180 }), ({ lane, byRole, alternativesByRole }, given) => {
        expect(planTempo(lane, byRole, alternativesByRole, given).sessionTempo).toBe(given);
        expect(planTempo(lane, byRole, alternativesByRole).sessionTempo).toBe(
          chooseSessionTempo(lane, alternativesByRole),
        );
      }),
      { numRuns: 200 },
    );
  });
});
