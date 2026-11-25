// Sanity check for the song-builder generators (spec: song-builder, task 2.13).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validatePatch } from "../../src/app/audio/patchSchema.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import { validateSynthPart } from "../../src/app/audio/rollNotes.js";
import { validateScene } from "../../src/app/audio/sceneModel.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, isValidSectionLength, totalBars } from "../../src/app/audio/songTimeline.js";
import { patch, projectFile, rollNote, scene, song, synthPart } from "./generators.js";

const runs = { numRuns: 100 };

describe("song-builder generators", () => {
  it("scene() is valid", () => {
    fc.assert(fc.property(scene(), (s) => { expect(validateScene(s)).toEqual(s); }), runs);
  });
  it("rollNote() is valid within its roll", () => {
    fc.assert(
      fc.property(rollNote(4), (n) => {
        const part = { patchId: "x", volume: 50, mute: false, snapMode: "chromatic", bars: 4, notes: [n] };
        expect(validateSynthPart(part)).not.toBeNull();
      }),
      runs,
    );
  });
  it("synthPart() is valid", () => {
    fc.assert(fc.property(synthPart(), (p) => { expect(validateSynthPart(p)).toEqual(p); }), runs);
  });
  it("patch() is valid", () => {
    fc.assert(
      fc.property(patch(), (p) => {
        const r = validatePatch(p);
        expect(r.ok).toBe(true);
      }),
      runs,
    );
  });
  it("song() is within limits", () => {
    fc.assert(
      fc.property(song(), (s) => {
        expect(s.length).toBeLessThanOrEqual(MAX_SECTIONS);
        expect(totalBars(s)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
        expect(s.every((x) => isValidSectionLength(x.bars) && x.sceneIndex >= 0 && x.sceneIndex < 8)).toBe(true);
      }),
      runs,
    );
  });
  it("projectFile() is valid and round-trips", () => {
    fc.assert(
      fc.property(projectFile(), (p) => {
        const r = parseProjectText(serializeProject(p), p.recordId);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.project).toEqual(p);
      }),
      runs,
    );
  }, 60000);
});
