import { describe, expect, it } from "vitest";
import { quantiseToStep } from "../../../src/app/audio/quantise";

describe("quantiseToStep", () => {
  it("rounds to the nearest whole Step", () => {
    expect(quantiseToStep(0)).toBe(0);
    expect(quantiseToStep(3.2)).toBe(3);
    expect(quantiseToStep(3.8)).toBe(4);
  });

  it("sends a tie up", () => {
    expect(quantiseToStep(2.5)).toBe(3);
    expect(quantiseToStep(0.5)).toBe(1);
  });

  it("clamps to 0..15", () => {
    expect(quantiseToStep(15.5)).toBe(15);
    expect(quantiseToStep(16)).toBe(15);
    expect(quantiseToStep(-3)).toBe(0);
  });

  it("gives 0 for a non-finite input", () => {
    expect(quantiseToStep(Number.NaN)).toBe(0);
    expect(quantiseToStep(Number.POSITIVE_INFINITY)).toBe(0);
  });
});
