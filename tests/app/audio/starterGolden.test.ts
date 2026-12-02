// Regenerate-and-compare: buildStarter on each captured input must equal whatever the golden file holds.
// better-songs 11.2: the file is no longer frozen to the old Take 1; task 11.3 replaces its contents.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStarter } from "../../../src/app/audio/starter";
import type { StarterInput } from "../../../src/app/audio/starter";

interface GoldenCase {
  name: string;
  input: StarterInput;
  starter: unknown;
}
const golden = JSON.parse(readFileSync(new URL("../fixtures/starter-take1-golden.json", import.meta.url), "utf8")) as { cases: GoldenCase[] };

describe("starter Take 1 golden fixture", () => {
  it("has the 17 captured cases", () => {
    expect(golden.cases).toHaveLength(17);
  });
  it("covers both the planner path and the fallback path", () => {
    const fallbacks = golden.cases.map((c) => (buildStarter(c.input) as { fallback: boolean }).fallback);
    expect(fallbacks).toContain(true);
    expect(fallbacks).toContain(false);
    expect(golden.cases.filter((c) => !(c.starter as { fallback: boolean }).fallback).length).toBeGreaterThanOrEqual(3);
  });
  for (const c of golden.cases) {
    it(`${c.name}: take absent and take 1 equal the fixture`, () => {
      const expected = JSON.stringify(c.starter);
      expect(JSON.stringify(buildStarter(c.input))).toBe(expected);
      expect(JSON.stringify(buildStarter({ ...c.input, take: 1 }))).toBe(expected);
    });
  }
});
