import { describe, expect, it } from "vitest";
import { makeFill } from "../../../src/app/audio/drumFill";
import { DRUM_VOICES, STEPS, type Pattern } from "../../../src/app/audio/grid";

function blank(): boolean[][] {
  return DRUM_VOICES.map(() => Array.from({ length: STEPS }, () => false));
}

const rows = (p: Pattern): string[] => p.map((r) => r.map((x) => (x ? "1" : "0")).join(""));

describe("makeFill", () => {
  it("gives a fixed fill for a fixed pattern and seed", () => {
    const pattern = blank();
    pattern[0]![0] = true;
    pattern[0]![4] = true;
    pattern[0]![9] = true; // Step 9 is in the fill half, so it is replaced
    expect(rows(makeFill(pattern, 12345))).toEqual([
      "1000100000000000",
      "0000000001010101",
      "0000000000000000",
      "0000000000000000",
      "0000000000000001",
    ]);
  });

  it("still fills an empty pattern, with a hit in Steps 12 to 15", () => {
    const fill = makeFill(blank(), 12345);
    expect(rows(fill)).toEqual([
      "0000000000000000",
      "0000000001010101",
      "0000000000000000",
      "0000000000000000",
      "0000000000000001",
    ]);
    expect(fill).toHaveLength(DRUM_VOICES.length);
    expect(fill.every((r) => r.length === STEPS)).toBe(true);
  });

  it("gives the same result twice and does not change its input", () => {
    const pattern = blank();
    pattern[1]![2] = true;
    const before = JSON.stringify(pattern);
    expect(makeFill(pattern, 7)).toEqual(makeFill(pattern, 7));
    expect(JSON.stringify(pattern)).toBe(before);
  });
});
