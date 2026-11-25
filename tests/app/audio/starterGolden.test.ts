// song-shelf task 4.3: Take 1 matches the golden fixture captured before starter.ts changed.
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
  it("has the 12 captured cases", () => {
    expect(golden.cases).toHaveLength(12);
  });
  for (const c of golden.cases) {
    it(`${c.name}: take absent and take 1 equal the fixture`, () => {
      const expected = JSON.stringify(c.starter);
      expect(JSON.stringify(buildStarter(c.input))).toBe(expected);
      expect(JSON.stringify(buildStarter({ ...c.input, take: 1 }))).toBe(expected);
    });
  }
});
