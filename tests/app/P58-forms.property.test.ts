// P58: Forms are in key and have the right length (the-program R18).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { CHORDS, chordNotes } from "../../src/app/audio/chords.js";
import { FORM_IDS, buildForm, formBars } from "../../src/app/audio/forms.js";
import { validateProject } from "../../src/app/audio/projectSchema.js";
import { scaleRows } from "../../src/app/audio/scale.js";
import { projectFile, recordKey } from "./generators.js";

const BARS = { "twelve-bar-blues": 12, "aaba-32": 32, "verse-chorus": 8 } as const;

describe("P58 forms", () => {
  it("P58: every Form has its Bar count, known Chords in key, Sections of 1..64 Bars on existing Scenes, and validates", () => {
    // **Validates: Requirements 18.2, 18.3, 18.4, 18.5, 18.10, 18.11**
    fc.assert(
      fc.property(fc.constantFrom(...FORM_IDS), fc.option(recordKey(), { nil: null }), projectFile(), fc.nat(7), (form, key, p, sel) => {
        const sections = buildForm(form, sel, p.scenes);
        expect(formBars(form)).toBe(BARS[form]);
        expect(sections.reduce((n, s) => n + s.bars, 0)).toBe(BARS[form]);
        const scale = new Set(scaleRows(key ?? { tonic: 0, mode: "major", cents: 0 }).map((n) => n % 12));
        for (const s of sections) {
          expect(s.bars).toBeGreaterThanOrEqual(1);
          expect(s.bars).toBeLessThanOrEqual(64);
          expect(s.sceneIndex).toBeGreaterThanOrEqual(0);
          expect(s.sceneIndex).toBeLessThan(8);
          expect(s.chords).toHaveLength(s.bars);
          for (const c of s.chords ?? []) {
            expect(CHORDS).toContain(c);
            const notes = chordNotes(c, key);
            if (c !== "V7") for (const n of notes) expect(scale.has(n)).toBe(true);
            else for (const n of notes.slice(0, 3)) expect(scale.has(n) || key?.mode === "minor").toBe(true);
          }
        }
        const r = validateProject(JSON.parse(JSON.stringify({ ...p, song: sections })));
        expect(r.ok).toBe(true);
        // The Form writes Sections only: the rest of the Project is untouched.
        if (r.ok) {
          expect(r.project.scenes).toEqual(p.scenes);
          expect(r.project.banks).toEqual(p.banks);
        }
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
