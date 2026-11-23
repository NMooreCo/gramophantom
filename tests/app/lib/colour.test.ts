import { describe, expect, it } from "vitest";
import { contrastRatio, deltaE76, parseColour, simulate, type Deficiency } from "../../../src/app/lib/colour.js";

describe("colour maths", () => {
  it("contrast of black on white is 21, either way round", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
  });

  it("contrast of a colour with itself is 1", () => {
    expect(contrastRatio("#336699", "#336699")).toBeCloseTo(1, 10);
  });

  it("parses hex and rgb() forms and rejects others", () => {
    expect(parseColour("#fa0")).toEqual({ r: 255, g: 170, b: 0 });
    expect(parseColour("rgb(1, 2, 3)")).toEqual({ r: 1, g: 2, b: 3 });
    expect(() => parseColour("tomato")).toThrow();
  });

  it("the simulators leave a grey unchanged", () => {
    const grey = { r: 128, g: 128, b: 128 };
    for (const kind of ["protan", "deutan", "tritan"] as Deficiency[]) {
      const out = simulate(grey, kind);
      expect(Math.abs(out.r - 128)).toBeLessThan(1.5);
      expect(Math.abs(out.g - 128)).toBeLessThan(1.5);
      expect(Math.abs(out.b - 128)).toBeLessThan(1.5);
    }
  });

  it("the simulators change a saturated red", () => {
    const red = { r: 255, g: 0, b: 0 };
    expect(deltaE76(red, simulate(red, "protan"))).toBeGreaterThan(10);
  });

  it("deltaE76 is 0 for equal colours and about 100 for black to white", () => {
    const c = { r: 10, g: 200, b: 90 };
    expect(deltaE76(c, c)).toBe(0);
    expect(deltaE76({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(100, 0);
  });
});
