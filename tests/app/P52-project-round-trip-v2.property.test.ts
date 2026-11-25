// P52: Project round-trip and a validator that never throws (the-program, schema version 2).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseProjectText, serializeProject, validateProject } from "../../src/app/audio/projectSchema.js";
import { projectFile } from "./generators.js";

const RUNS = { numRuns: 100 };

describe("P52 project round trip (version 2)", () => {
  it("P52: a valid version 2 Project survives serialize, parse and validate unchanged", () => {
    // **Validates: Requirements 5.7, 5.8, 14.2, 14.3, 16.11, 19.7**
    fc.assert(
      fc.property(projectFile(), (p) => {
        const r = parseProjectText(serializeProject(p));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.project).toEqual(p);
      }),
      RUNS,
    );
  }, 60_000);

  it("P52: a Pad_Ref to a missing bank or a pad index outside 0..15 is refused", () => {
    fc.assert(
      fc.property(projectFile().filter((p) => p.scenes.some((s) => s !== null)), fc.boolean(), (p, badBank) => {
        const at = p.scenes.findIndex((s) => s !== null);
        const scene = p.scenes[at];
        if (scene === null || scene === undefined) return;
        const cell = badBank ? { bank: "b999", pad: 0 } : { bank: p.banks[0]?.id ?? "b1", pad: 16 };
        const bad = { ...p, scenes: p.scenes.map((s, i) => (i === at && s !== null ? { ...s, padSteps: s.padSteps.map((c, j) => (j === 0 ? cell : c)) } : s)) };
        expect(validateProject(JSON.parse(JSON.stringify(bad))).ok).toBe(false);
      }),
      RUNS,
    );
  }, 60_000);

  it("P52: validateProject never throws for any JSON value, and a refusal has a reason", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const r = validateProject(v);
        expect(typeof r.ok).toBe("boolean");
        if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
      }),
      RUNS,
    );
  });

  it("P52: arbitrary JSON in banks, a pad or a cell returns ok or a refusal, never throws", () => {
    fc.assert(
      fc.property(projectFile(), fc.jsonValue(), fc.nat(), (p, junk, at) => {
        const where = at % 3;
        const o = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
        if (where === 0) o["banks"] = junk;
        else if (where === 1) ((o["banks"] as { pads: unknown[] }[])[0] as { pads: unknown[] }).pads[at % 16] = junk;
        else {
          const s = (o["scenes"] as ({ padSteps: unknown[] } | null)[]).find((x) => x !== null);
          if (s) s.padSteps[at % 16] = junk;
        }
        const r = validateProject(o);
        expect(typeof r.ok).toBe("boolean");
      }),
      RUNS,
    );
  }, 60_000);
});
