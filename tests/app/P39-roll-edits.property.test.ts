// Feature: song-builder, Property 39: Roll-note edits keep every note in range
// **Validates: Requirements 6.14**
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  placeNote,
  removeNote,
  resizeRoll,
  setVelocity,
  setSnapMode,
  rollSteps,
  type SynthPart,
  type Bars,
} from "../../src/app/audio/rollNotes.js";
import { synthPart, rollNote, recordKey } from "./generators.js";

type Edit =
  | { t: "place"; pitch: number; step: number; length: number; velocity: number }
  | { t: "remove"; step: number; pitch: number }
  | { t: "resize"; bars: Bars }
  | { t: "velocity"; step: number; pitch: number; velocity: number }
  | { t: "snap"; mode: "scale" | "chromatic" };

const wide = fc.integer({ min: -1000, max: 1000 });
const edit = (): fc.Arbitrary<Edit> =>
  fc.oneof(
    fc.record({ t: fc.constant("place" as const), pitch: wide, step: wide, length: wide, velocity: wide }),
    fc.record({ t: fc.constant("remove" as const), step: wide, pitch: wide }),
    fc.record({ t: fc.constant("resize" as const), bars: fc.constantFrom<Bars>(1, 2, 3, 4) }),
    fc.record({ t: fc.constant("velocity" as const), step: wide, pitch: wide, velocity: wide }),
    fc.record({ t: fc.constant("snap" as const), mode: fc.constantFrom("scale" as const, "chromatic" as const) }),
  );

describe("P39: Roll-note edits keep every note in range", () => {
  it("every surviving note stays within the roll after any edit sequence", () => {
    fc.assert(
      fc.property(
        synthPart(),
        fc.option(recordKey(), { nil: null }),
        fc.array(edit(), { maxLength: 30 }),
        fc.array(rollNote(4), { maxLength: 5 }),
        (start, key, edits, extra) => {
          let part: SynthPart = { ...start, notes: [...start.notes, ...extra.filter((n) => n.step < rollSteps(start.bars) && n.step + n.length <= rollSteps(start.bars))] };
          for (const e of edits) {
            if (e.t === "place") part = placeNote(part, e, key);
            else if (e.t === "remove") part = removeNote(part, e.step, e.pitch);
            else if (e.t === "resize") part = resizeRoll(part, e.bars);
            else if (e.t === "velocity") part = setVelocity(part, e.step, e.pitch, e.velocity);
            else part = setSnapMode(part, e.mode, key).part;
            const total = rollSteps(part.bars);
            for (const n of part.notes) {
              expect(Number.isInteger(n.step)).toBe(true);
              expect(n.step).toBeGreaterThanOrEqual(0);
              expect(n.length).toBeGreaterThanOrEqual(1);
              expect(n.step + n.length).toBeLessThanOrEqual(total);
              expect(n.velocity).toBeGreaterThanOrEqual(1);
              expect(n.velocity).toBeLessThanOrEqual(127);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
