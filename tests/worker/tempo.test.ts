import { describe, expect, it } from "vitest";
import { medianBpmOf } from "../../src/worker/routes/tempo.js";

describe("medianBpmOf", () => {
  it("returns the number under medianBpm", () => {
    expect(medianBpmOf('{"medianBpm":88.2}')).toBe(88.2);
  });

  it("ignores other keys", () => {
    expect(medianBpmOf('{"beats":[1,2],"medianBpm":120}')).toBe(120);
  });

  it.each([
    ["null", null],
    ["empty string", ""],
    ["not json", "not json"],
    ["an array", "[]"],
    ["a JSON null", "null"],
    ["zero", '{"medianBpm":0}'],
    ["negative", '{"medianBpm":-1}'],
    ["a string", '{"medianBpm":"x"}'],
    ["missing key", '{"other":90}'],
  ])("returns null for %s", (_label, input) => {
    expect(medianBpmOf(input)).toBeNull();
  });
});
