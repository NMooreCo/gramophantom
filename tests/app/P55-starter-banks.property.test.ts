// P55: Starter banks are valid and deterministic (the-program R7).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { PADS_PER_BANK, validatePadBank } from "../../src/app/audio/padBank.js";
import { buildStarterBanks } from "../../src/app/audio/starterBanks.js";
import type { StarterBankInput } from "../../src/app/audio/starterBanks.js";

const KINDS = ["voice", "band", "original", "instrument-cornet", "instrument-piano", "instrument-tuba"] as const;
const fin = { noNaN: true, noDefaultInfinity: true } as const;

const input: fc.Arbitrary<StarterBankInput> = fc.record({
  lanes: fc.uniqueArray(
    fc.record({
      kind: fc.constantFrom(...KINDS),
      greyed: fc.boolean(),
      lengthSeconds: fc.option(fc.double({ min: 0.5, max: 400, ...fin }), { nil: null }),
      rms: fc.double({ min: 0, max: 1, ...fin }),
      slices: fc.option(
        fc.array(fc.tuple(fc.double({ min: 0, max: 30, ...fin }), fc.double({ min: 0.01, max: 3, ...fin })).map(([s, l]) => ({ start: s, end: s + l })), { maxLength: 24 }),
        { nil: null },
      ),
    }),
    { selector: (l) => l.kind, maxLength: KINDS.length },
  ),
  phrase: fc.option(
    fc.tuple(fc.double({ min: 0, max: 60, ...fin }), fc.double({ min: 0.08, max: 10, ...fin })).map(([s, l]) => ({ start: s, end: s + l })),
    { nil: null },
  ),
});

describe("P55 starter banks", () => {
  it("P55: banks are deterministic, valid, inside their Lanes, at most 16 filled, and a Greyed_Lane gives none", () => {
    // **Validates: Requirements 7.1, 7.2, 7.3, 7.5, 7.7**
    fc.assert(
      fc.property(input, (inp) => {
        const a = buildStarterBanks(inp);
        expect(buildStarterBanks(inp)).toEqual(a);
        const greyed = new Set(inp.lanes.filter((l) => l.greyed).map((l) => l.kind));
        for (const b of a.banks) {
          expect(validatePadBank(JSON.parse(JSON.stringify(b)))).toEqual(b);
          expect(b.pads).toHaveLength(PADS_PER_BANK);
          expect(b.pads.filter((p) => p !== null).length).toBeLessThanOrEqual(16);
          for (const p of b.pads) {
            if (p === null) continue;
            expect(greyed.has(p.slice.lane)).toBe(false);
            expect(p.slice.lane).not.toBe("original");
            const len = inp.lanes.find((l) => l.kind === p.slice.lane)?.lengthSeconds ?? null;
            if (len !== null) expect(p.slice.end).toBeLessThanOrEqual(len);
            expect(p.slice.start).toBeGreaterThanOrEqual(0);
          }
          expect(b.name).not.toMatch(/'s\b/);
        }
        const ids = a.banks.map((b) => b.id);
        expect(new Set(ids).size).toBe(ids.length);
        if (a.banks.length > 0) expect(ids).toContain(a.sceneABank);
        // The instrument bank is the loudest live instrument (ties to the earlier name).
        const inst = inp.lanes.filter((l) => l.kind.startsWith("instrument-") && !l.greyed).sort((x, y) => y.rms - x.rms || (x.kind < y.kind ? -1 : 1))[0];
        const licks = a.banks.find((b) => b.name.endsWith(" licks"));
        if (inst === undefined) expect(licks).toBeUndefined();
        else if (licks !== undefined) {
          const lane = licks.pads.find((p) => p !== null)?.slice.lane;
          expect(lane).toBe(inst.kind);
        }
      }),
      { numRuns: 200 },
    );
  });
});
