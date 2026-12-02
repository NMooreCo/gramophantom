import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { sectionStripCells } from "../../src/app/screens/SongPage/sectionStripText.js";
import { ribbonLabel } from "../../src/app/lib/seance.js";
import { projectFile } from "./generators.js";

/**
 * Feature: better-songs, Property 153: the Section_Strip has one cell per Section.
 * **Validates: Requirements 11.1, 11.12**
 */
describe("P153: section strip, one cell per Section", () => {
  it("yields one cell per Section in Song order, flags missing Scenes, and names only lane labels", () => {
    // Some Sections are pointed outside the Scene slots so the out-of-range case is covered too.
    const withStrays = projectFile().chain((p) =>
      fc.array(fc.option(fc.constantFrom(-1, 8, 99, 1.5), { nil: null }), { minLength: p.song.length, maxLength: p.song.length }).map((strays) => ({
        ...p,
        song: p.song.map((s, i) => (strays[i] === null || strays[i] === undefined ? s : { ...s, sceneIndex: strays[i] as number })),
      })),
    );

    fc.assert(
      fc.property(withStrays, (project) => {
        const cells = sectionStripCells(project);
        expect(cells).toHaveLength(project.song.length);
        project.song.forEach((section, i) => {
          const cell = cells[i]!;
          expect(cell.number).toBe(i + 1);
          expect(cell.barsText).toBe(`${section.bars} ${section.bars === 1 ? "bar" : "bars"}`);
          const scene =
            Number.isInteger(section.sceneIndex) && section.sceneIndex >= 0 && section.sceneIndex < project.scenes.length
              ? project.scenes[section.sceneIndex] ?? null
              : null;
          expect(cell.missingScene).toBe(scene === null);
          if (scene === null) {
            expect(cell.spirits).toHaveLength(0);
          } else {
            const labels = new Set(
              Object.keys(scene.lanes)
                .map((k) => ribbonLabel(k))
                .filter((l): l is string => l !== null),
            );
            for (const name of cell.spirits) {
              expect(labels.has(name)).toBe(true);
              expect(name).not.toBe("original");
            }
          }
        });
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
