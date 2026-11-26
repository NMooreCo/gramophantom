// P50: Migration is lossless and idempotent (the-program).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { sliceSelection } from "../../src/app/audio/chop.js";
import { DEFAULT_PAD_SETTINGS, MAX_BANKS } from "../../src/app/audio/padBank.js";
import { resolvePadRef } from "../../src/app/audio/padStepRow.js";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { migrateProject, migrateV1, migrateV2 } from "../../src/app/audio/projectMigrate.js";
import { serializeProject, validateProject } from "../../src/app/audio/projectSchema.js";
import { projectFileV1 } from "./generators.js";

const RUNS = { numRuns: 100 };

describe("P50 migration", () => {
  it("P50: the migrated Project is valid, plays the same pads, keeps everything else, and migrates to itself", () => {
    // **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 29.11**
    fc.assert(
      fc.property(projectFileV1(), (v1) => {
        const before = JSON.parse(JSON.stringify(v1)) as typeof v1;
        const m3 = migrateV2(migrateV1(v1)); // version 3: the v2 to v3 step is unchanged
        const m = migrateProject(m3); // version 5: the Default_Mix and Default_Ends are added
        expect(v1).toEqual(before); // pure: the input is untouched

        // Valid, and the version 1 file text loads as the same migrated Project.
        const again = validateProject(JSON.parse(serializeProject(m)));
        expect(again.ok).toBe(true);
        if (again.ok) expect(again.project).toEqual(m);
        const loaded = validateProject(JSON.parse(JSON.stringify(v1)));
        expect(loaded.ok).toBe(true);
        if (loaded.ok) expect(loaded.project).toEqual(m);

        // One bank per distinct phrase, at least one, at most 8.
        const distinct = new Set(v1.scenes.flatMap((s) => (s?.phrase ? [`${s.phrase.kind}|${s.phrase.start}|${s.phrase.end}`] : [])));
        expect(m.banks.length).toBe(Math.max(1, distinct.size));
        expect(m.banks.length).toBeLessThanOrEqual(Math.min(8, MAX_BANKS));

        // Lossless pad playback, step by step.
        v1.scenes.forEach((s, si) => {
          const ms = m.scenes[si] ?? null;
          if (s === null) {
            expect(ms).toBeNull();
            return;
          }
          expect(ms).not.toBeNull();
          if (ms === null) return;
          s.padSteps.forEach((cell, step) => {
            const pad = resolvePadRef(m.banks, ms.padSteps[step] ?? null);
            if (cell === null || s.phrase === null) {
              expect(pad).toBeNull();
              return;
            }
            const want = sliceSelection(s.phrase)[cell - 1];
            expect(pad).not.toBeNull();
            expect(pad?.slice).toEqual({ lane: s.phrase.kind, start: want?.start, end: want?.end });
            expect(pad?.settings).toEqual(DEFAULT_PAD_SETTINGS);
          });
          // Everything else is copied untouched (parts apart from followChords).
          expect(ms.name).toBe(s.name);
          expect(ms.lanes).toEqual(s.lanes);
          expect(ms.phrase).toEqual(s.phrase);
          expect(ms.pattern).toEqual(s.pattern);
          expect(ms.parts.map(({ followChords: _f, ...rest }) => rest)).toEqual(s.parts);
        });
        expect(m.song).toEqual(v1.song);
        expect(m.patches).toEqual(v1.patches);
        expect(m.tempo).toBe(v1.tempo);
        expect(m.recordId).toBe(v1.recordId);
        for (const s of m.song) expect(s.chords).toBeUndefined();

        // Idempotent.
        expect(migrateProject(m)).toBe(m);
        expect(migrateV2(migrateV1(v1))).toEqual(m3);
        expect(m).toEqual({ ...m3, schemaVersion: 5, mix: DEFAULT_MIX, intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending });
      }),
      RUNS,
    );
  }, 60_000);
});
