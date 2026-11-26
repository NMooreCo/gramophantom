// Feature: mixing-desk, Property 107: Mix storage, migration and serialization are lossless and total
// **Validates: Requirements 9.17**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, isDefaultStrip } from "../../src/app/audio/deskModel.js";
import { validateMix } from "../../src/app/audio/mixSchema.js";
import { migrateProject, migrateV1, migrateV2, migrateV3, migrateV4 } from "../../src/app/audio/projectMigrate.js";
import { parseProjectText, serializeProject, validateProject } from "../../src/app/audio/projectSchema.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { damagedMix, damagedProject, projectV1, projectV2, projectV3, projectV4, projectV5 } from "./desk-generators.js";

const RUNS = { numRuns: 100 };
const SLOW = 120_000;

describe("P107 Mix storage, migration and serialization", () => {
  it("migrating a version 1 Project gives the migrated version 3 result plus the Default_Mix", () => {
    fc.assert(
      fc.property(projectV1(), (p) => {
        const v3 = migrateV2(migrateV1(p));
        const out = migrateProject(p);
        expect(out).toEqual({ ...v3, schemaVersion: 5, mix: DEFAULT_MIX, intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending });
        expect(out.mix).toEqual({ strips: [], master: 0, room: "off" });
      }),
      RUNS,
    );
  }, SLOW);

  it("migrating a version 2 Project gives the migrated version 3 result plus the Default_Mix", () => {
    fc.assert(
      fc.property(projectV2(), (p) => {
        const v3 = migrateV2(p);
        expect(migrateProject(p)).toEqual({ ...v3, schemaVersion: 5, mix: DEFAULT_MIX, intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending });
      }),
      RUNS,
    );
  }, SLOW);

  it("migrating a version 3 Project adds only schemaVersion 5, the Default_Mix and Default_Ends", () => {
    fc.assert(
      fc.property(projectV3(), (p) => {
        const out = migrateProject(p);
        const { schemaVersion: _a, ...before } = p;
        const { schemaVersion: _b, mix, intro, ending, ...after } = out;
        expect(out.schemaVersion).toBe(5);
        expect(mix).toEqual(DEFAULT_MIX);
        expect(intro).toEqual(DEFAULT_ENDS.intro);
        expect(ending).toEqual(DEFAULT_ENDS.ending);
        expect(after).toEqual(before);
        expect(migrateV4(migrateV3(p))).toEqual(out);
      }),
      RUNS,
    );
  }, SLOW);

  it("migrating a version 4 Project adds only schemaVersion 5 and Default_Ends", () => {
    fc.assert(
      fc.property(projectV4(), (p) => {
        const out = migrateProject(p);
        const { schemaVersion: _a, ...before } = p;
        const { schemaVersion: _b, intro, ending, ...after } = out;
        expect(out.schemaVersion).toBe(5);
        expect(intro).toEqual(DEFAULT_ENDS.intro);
        expect(ending).toEqual(DEFAULT_ENDS.ending);
        expect(after).toEqual(before);
        expect(migrateV4(p)).toEqual(out);
      }),
      RUNS,
    );
  }, SLOW);
  it("migrating a version 5 Project returns it unchanged", () => {
    fc.assert(
      fc.property(projectV5(), (p) => {
        expect(migrateProject(p)).toBe(p);
      }),
      RUNS,
    );
  }, SLOW);

  it("parsing a serialized version 5 Project gives an equal Project and the same text on the first pass", () => {
    fc.assert(
      fc.property(projectV5(), (p) => {
        const text = serializeProject(p);
        const back = parseProjectText(text);
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(back.project).toEqual(p);
        expect(serializeProject(back.project)).toBe(text);
      }),
      RUNS,
    );
  }, SLOW);

  it("the validator never throws on a damaged Mix or Project, and a Mix it accepts is canonical", () => {
    const known = { bankIds: new Set(["b1", "b2"]), guestIds: new Set<string>() };
    fc.assert(
      fc.property(damagedMix(), damagedProject(), (m, p) => {
        const r = validateMix(m, known);
        if (r.ok) {
          expect(r.mix.strips.length).toBeLessThanOrEqual(64);
          expect(r.mix.strips.some((s) => isDefaultStrip(s))).toBe(false);
          const ids = r.mix.strips.map((s) => s.id);
          expect(ids).toEqual([...ids].sort());
          expect(new Set(ids).size).toBe(ids.length);
        } else {
          expect(r.reason).toBe("field-out-of-range");
          expect(r.message.length).toBeGreaterThan(0);
        }
        const v = validateProject(p);
        if (!v.ok) expect(v.message.length).toBeGreaterThan(0);
        else expect(validateMix(v.project.mix, { bankIds: new Set(v.project.banks.map((b) => b.id)), guestIds: new Set() }).ok).toBe(true);
        let text = "";
        try {
          text = JSON.stringify(p) ?? "";
        } catch {
          text = "";
        }
        expect(() => parseProjectText(text)).not.toThrow();
      }),
      RUNS,
    );
  }, SLOW);
});
