import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { lockFor } from "../../src/app/audio/tempo";
import { boundaryPair, sessionTempo, stemTempo } from "./generators";

const m = (stem: number, session: number, k: number): number =>
  Math.abs(Math.log2(session / (stem * 2 ** k)));

const TOL = 1e-12;

function check(stem: number, session: number): void {
  const lock = lockFor(stem, session);
  expect(lock).not.toBeNull();
  if (lock === null) return;
  const { k, foldedTempo, rate, fold } = lock;

  expect(Number.isInteger(k)).toBe(true);
  expect(foldedTempo).toBe(stem * 2 ** k);
  expect(rate).toBe(session / foldedTempo);
  expect(rate).toBeGreaterThanOrEqual(Math.SQRT1_2 - TOL);
  expect(rate).toBeLessThanOrEqual(Math.SQRT2 + TOL);

  const mine = m(stem, session, k);
  for (let other = -12; other <= 12; other += 1) {
    if (other === k) continue;
    const theirs = m(stem, session, other);
    if (other < k) expect(theirs).toBeGreaterThan(mine); // a tie keeps the lower k
    else expect(theirs).toBeGreaterThanOrEqual(mine);
  }

  expect(fold).toBe(k === 0 ? "none" : k > 0 ? "double time" : "half time");
}

describe("P13 - The folded rate is within [1/√2, √2] and no other Fold is closer to 1", () => {
  /** **Validates: Requirements 5.2** */
  it("holds for any stem tempo and session tempo", () => {
    fc.assert(
      fc.property(fc.tuple(stemTempo, sessionTempo), ([stem, session]) => check(stem, session)),
      { numRuns: 500 },
    );
  });

  it("holds for boundary pairs (half-octave ties and exact octaves)", () => {
    fc.assert(
      fc.property(boundaryPair, ({ stem, session }) => check(stem, session)),
      { numRuns: 500 },
    );
  });

  it("gives k = 0 and rate 1 when stem and session tempo are equal (example)", () => {
    const lock = lockFor(120, 120);
    expect(lock).toMatchObject({ k: 0, fold: "none", rate: 1 });
  });
});
