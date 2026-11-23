// P32 - A record's glow colours are distinct and stable (spec: shop-redesign, task 4.6).
// Validates: Requirements 1.3, 1.5
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { FALLBACK_COUNT, FIXED_INSTRUMENTS, glowToken } from "../../src/app/lib/glow.js";

const name = fc.string({ minLength: 1, maxLength: 64 });
const fallbackToken = new RegExp(`^glow-fallback-[0-${FALLBACK_COUNT - 1}]$`);
const fixedKinds = ["voice", "band", ...FIXED_INSTRUMENTS.map((n) => `instrument-${n}`)];

describe("P32 - A record's glow colours are distinct and stable", () => {
  it("gives the same token for the same name on every call", () => {
    fc.assert(
      fc.property(name, (n) => {
        const a = glowToken(n);
        expect(glowToken(n)).toBe(a);
        expect(glowToken(`instrument-${n}`)).toBe(glowToken(`instrument-${n}`));
      }),
      { numRuns: 100 },
    );
  });

  it("gives the fixed instruments, voice and band distinct tokens", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(fixedKinds, { minLength: 2 }), (kinds) => {
        const tokens = kinds.map(glowToken);
        expect(new Set(tokens).size).toBe(kinds.length);
      }),
      { numRuns: 100 },
    );
  });

  it("draws every other instrument from the 8 fallback hues, never voice or band", () => {
    const voiceBand = new Set([glowToken("voice"), glowToken("band")]);
    fc.assert(
      fc.property(
        name.filter((n) => !FIXED_INSTRUMENTS.includes(n)),
        (n) => {
          for (const t of [glowToken(`instrument-${n}`)]) {
            expect(t).toMatch(fallbackToken);
            expect(voiceBand.has(t)).toBe(false);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("never throws for any name of 1 to 64 characters", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", minLength: 1, maxLength: 64 }), (n) => {
        expect(typeof glowToken(n)).toBe("string");
        expect(typeof glowToken(`instrument-${n}`)).toBe("string");
      }),
      { numRuns: 100 },
    );
  });
});
