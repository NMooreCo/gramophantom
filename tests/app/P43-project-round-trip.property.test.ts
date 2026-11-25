// P43: Project round-trips and the validator never throws.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  parseProjectText,
  serializeProject,
  validateProject,
} from "../../src/app/audio/projectSchema.js";
import { projectFile } from "./generators.js";

const RUNS = { numRuns: 200 };

describe("P43 project round trip and total validator", () => {
  it("P43: a valid ProjectFile survives serialize, parse and validate unchanged", () => {
    // **Validates: Requirements 12.13**
    fc.assert(
      fc.property(projectFile(), (p) => {
        const viaValue = validateProject(JSON.parse(serializeProject(p)));
        expect(viaValue.ok).toBe(true);
        if (viaValue.ok) expect(viaValue.project).toEqual(p);
        const viaText = parseProjectText(serializeProject(p), p.recordId);
        expect(viaText.ok).toBe(true);
        if (viaText.ok) expect(viaText.project).toEqual(p);
      }),
      RUNS,
    );
  }, 60_000);

  it("P43: validateProject never throws and returns a Project or a refusal for any value", () => {
    // **Validates: Requirements 12.13**
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.jsonValue()), (v) => {
        const r = validateProject(v);
        expect(typeof r.ok).toBe("boolean");
        if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
      }),
      RUNS,
    );
  });

  it("P43: parseProjectText never throws on any string", () => {
    // **Validates: Requirements 12.13**
    fc.assert(
      fc.property(
        fc.oneof(fc.string(), fc.string({ unit: "binary" }), fc.jsonValue().map((j) => JSON.stringify(j))),
        (s) => {
          const r = parseProjectText(s);
          expect(typeof r.ok).toBe("boolean");
        },
      ),
      RUNS,
    );
  });
});
