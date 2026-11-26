import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { migrateProject, migrateV2 } from "../../src/app/audio/projectMigrate.js";
import { PROJECT_SCHEMA_VERSION, parseProjectText, serializeProject, validateProject } from "../../src/app/audio/projectSchema.js";
import { guestProject, projectFileV1, projectFileV2 } from "./generators.js";

const RUNS = { numRuns: 100 };

// Feature: guest-spirits, Property P73: migration to version 3 is lossless and total.
describe("P73: migration to schema version 3 is lossless", () => {
  it("a version 2 Project gains an empty guest list and nothing else changes", () => {
    // **Validates: Requirements 9.10, 10.1, 10.3, 16.4**
    fc.assert(
      fc.property(projectFileV2(), (v2) => {
        const before = JSON.parse(JSON.stringify(v2)) as typeof v2;
        const m3 = migrateV2(v2);
        const m = migrateProject(v2);
        expect(v2).toEqual(before); // the input is untouched
        expect(m3).toEqual({ ...v2, schemaVersion: 3, guests: [] });
        expect(m).toEqual({ ...v2, schemaVersion: 5, guests: [], mix: DEFAULT_MIX, intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending });
        // The file text loads as the same Project.
        const loaded = validateProject(JSON.parse(JSON.stringify(v2)));
        expect(loaded.ok).toBe(true);
        if (loaded.ok) expect(loaded.project).toEqual(m);
        // A current (version 5) Project migrates to itself.
        expect(migrateProject(m)).toBe(m);
      }),
      RUNS,
    );
  }, 120_000);

  it("a version 1 Project migrates through version 2 to version 3 with an empty guest list", () => {
    // **Validates: Requirements 10.2**
    fc.assert(
      fc.property(projectFileV1(), (v1) => {
        const m = migrateProject(v1);
        expect(m.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
        expect(m.guests).toEqual([]);
        expect(m.intro).toEqual(DEFAULT_ENDS.intro);
        expect(m.ending).toEqual(DEFAULT_ENDS.ending);
        expect(m.mix).toEqual(DEFAULT_MIX);
        const loaded = validateProject(JSON.parse(JSON.stringify(v1)));
        expect(loaded.ok).toBe(true);
        if (loaded.ok) expect(loaded.project).toEqual(m);
      }),
      RUNS,
    );
  }, 120_000);

  it("a version 3 Project with guests round-trips through the serializer", () => {
    // **Validates: Requirements 9.7, 9.10**
    fc.assert(
      fc.property(guestProject(), (p) => {
        const r = parseProjectText(serializeProject(p), p.recordId);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.project).toEqual(p);
      }),
      RUNS,
    );
  }, 120_000);

  it("the validator never throws on damaged input", () => {
    // **Validates: Requirements 9.6**
    fc.assert(
      fc.property(guestProject(), fc.anything(), fc.constantFrom("guests", "banks", "schemaVersion", "recordId", "song"), (p, junk, key) => {
        const damaged = { ...JSON.parse(serializeProject(p)), [key]: junk } as unknown;
        expect(() => validateProject(damaged)).not.toThrow();
        expect(() => validateProject(junk)).not.toThrow();
      }),
      RUNS,
    );
  }, 120_000);
});
