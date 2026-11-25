// mixing-desk task 4.1 (R6.1, R6.5, R13.2): the real src bounce path, with no desk, writes the bytes of the Frozen_Reference.
// Runs the same fixture Projects as frozenRun.ts through src/app/engine/bounce.ts and compares with the goldens.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { bounce, planBounce } from "../../../src/app/engine/bounce.js";
import { stemBounce } from "../../../src/app/engine/stemBounce.js";
import { prepareGuests } from "../../../src/app/screens/SeanceTable/guestBounce.js";
import { digestOf, runFixtures } from "./frozenRun.js";
import type { FileDigest, FrozenOutput } from "./frozenRun.js";

interface Golden extends FileDigest {
  project: string;
  file: string;
}
const goldens = JSON.parse(readFileSync("tests/app/engine/frozen/bounce-goldens.json", "utf8")) as { entries: Golden[] };

describe("default path of src bounce.ts", () => {
  let outputs: FrozenOutput[] = [];
  beforeAll(async () => {
    outputs = await runFixtures({ bounce, planBounce, stemBounce, prepareGuests });
  }, 300_000);

  it("writes the golden files with identical bytes for every fixture Project", () => {
    const actual = new Map(outputs.map((o) => [`${o.project}/${o.file}`, digestOf(o.bytes).sha256]));
    const expected = new Map(goldens.entries.map((g) => [`${g.project}/${g.file}`, g.sha256]));
    expect([...actual.entries()].sort()).toEqual([...expected.entries()].sort());
  });
});
