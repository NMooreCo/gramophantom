// P67: The Program's short track name (first-visit R4.4, R4.5, R4.13).
// **Validates: Requirements 4.4, 4.5, 4.13**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_SHORT_NAME, shortName } from "../../src/app/lib/shortName.js";

const word = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{0,13}$/);
const label = fc
  .array(word, { minLength: 1, maxLength: 6 })
  .map((w) => w.join(" ").slice(0, 40))
  .filter((s) => s.trim().length > 0 && !s.endsWith(" "));
const letter = fc.constantFrom("A", "B", "C", "D", "E", "F");

describe("P67 short name", () => {
  it("P67: non-empty, at most 12 characters, unchanged when short, no ellipsis, deterministic, first word kept", () => {
    fc.assert(
      fc.property(label, (l) => {
        const s = shortName(l);
        expect(s.length).toBeGreaterThan(0);
        expect(s.length).toBeLessThanOrEqual(MAX_SHORT_NAME);
        expect(s).not.toMatch(/\.\.\.|\u2026/);
        expect(shortName(l)).toBe(s);
        if (l.length <= MAX_SHORT_NAME) expect(s).toBe(l);
        else {
          const first = l.split(" ")[0] as string;
          expect((s.split(" ")[0] as string).length).toBeGreaterThan(0);
          expect(first.startsWith(s.split(" ")[0] as string)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("P67: two bank labels that differ only in the bank letter stay apart", () => {
    fc.assert(
      fc.property(label, letter, letter, (name, a, b) => {
        fc.pre(a !== b);
        expect(shortName(`${name} ${a}`)).not.toBe(shortName(`${name} ${b}`));
      }),
      { numRuns: 200 },
    );
  });

  it("P67: the worked example", () => {
    expect(shortName("Voice phrases A")).toBe("Voice p. A");
    expect(shortName("Voice phrases D")).toBe("Voice p. D");
  });
});