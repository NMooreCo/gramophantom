// Feature: scene-variations, Property 116: For all Projects that pass validateProject, replacing a free Scene_Slot with a named Variation of a content-holding Scene yields a Project that still passes validateProject, with a valid written Scene whose name is 1 to 24 characters, whose Pad_Refs resolve to filled Pads, whose Patch ids resolve, and whose Sections stay in range.
// **Validates: Requirements 3.9**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { resolvePadRef } from "../../src/app/audio/padStepRow.js";
import { validateProject } from "../../src/app/audio/projectSchema.js";
import { isEmptyScene, SCENE_SLOTS, validateScene } from "../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { nextVariationName } from "../../src/app/audio/variation.js";
import { fcEnds, fcVariationInput, projectAround } from "./variation-generators.js";
import { RUNS, written } from "./variation-helpers.js";

describe("P116 valid Project", () => {
  it("a written Variation leaves a valid Project", () => {
    fc.assert(
      fc.property(fcVariationInput(), fc.integer({ min: 1, max: SCENE_SLOTS - 1 }), fcEnds(), ({ source, input, guests, embedded }, target, ends) => {
        fc.pre(!isEmptyScene(source));
        const out = written(source, input);
        fc.pre(out !== undefined);
        if (out === undefined) return;

        const baseSong: Song = [
          { sceneIndex: 0, bars: 4, ...(source.parts.length > 0 ? { overrides: { mutedParts: [0] } } : {}) },
        ];
        const common = { banks: input.banks, guests, library: input.library, embedded, ends };
        const before = projectAround({ ...common, scenes: [source], song: baseSong });
        expect(validateProject(before).ok).toBe(true);

        // The caller names the first write with nextVariationName.
        const name = nextVariationName(source, [source.name]);
        const scene = { ...out.scene, name };
        expect(validateScene(scene)).not.toBeNull();
        expect(name.length).toBeGreaterThanOrEqual(1);
        expect(name.length).toBeLessThanOrEqual(24);

        const slots: SceneSlot[] = Array.from({ length: SCENE_SLOTS }, (_, i) => (i === 0 ? source : i === target ? scene : null));
        const song: Song = [...baseSong, { sceneIndex: target, bars: 2 }];
        const after = projectAround({ ...common, scenes: slots, song });
        const checked = validateProject(after);
        expect(checked.ok).toBe(true);

        for (const cell of scene.padSteps) {
          if (cell !== null && !(source.padSteps.some((c) => c !== null && c.bank === cell.bank && c.pad === cell.pad))) {
            expect(resolvePadRef(input.banks, cell)).not.toBeNull();
          }
        }
        const known = new Set<string>([...FACTORY_PRESETS.map((f) => f.id), ...after.patches.map((p) => p.id)]);
        for (const part of scene.parts) expect(known.has(part.patchId)).toBe(true);
        for (const section of song) {
          expect(section.sceneIndex).toBeGreaterThanOrEqual(0);
          expect(section.sceneIndex).toBeLessThan(SCENE_SLOTS);
          for (const i of section.overrides?.mutedParts ?? []) expect(i).toBeLessThan(slots[section.sceneIndex]?.parts.length ?? 0);
        }
      }),
      { numRuns: RUNS },
    );
  }, 240_000);
});
