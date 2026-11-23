// Feature: shop-redesign, Property 2: P29 - Every pad's slice stays within the selection after any drag
// **Validates: Requirements 5.1, 5.3, 5.4, 5.10, 5.11, 5.12, 5.13, 5.23, 4.15**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { MIN_PHRASE_SECONDS, sliceSelection } from "../../src/app/audio/chop";
import { dragSelection, isClick, phraseReducer } from "../../src/app/audio/phrase";
import type { PhraseEvent, PhraseModel } from "../../src/app/audio/phrase";
import { trackDuration } from "./generators";

const TOL = 1e-9;
const finite = { noNaN: true, noDefaultInfinity: true } as const;

const events = (duration: number): fc.Arbitrary<PhraseEvent> => {
  const time = fc.double({ min: -5, max: duration + 5, ...finite });
  return fc.oneof(
    fc.record({
      type: fc.constant("drag" as const),
      lane: fc.constantFrom("voice", "band"),
      fromTime: time,
      toTime: time,
      duration: fc.constant(duration),
    }),
    fc.record({
      type: fc.constant("nudge" as const),
      mode: fc.constantFrom("move" as const, "start" as const, "end" as const),
      delta: fc.double({ min: -duration, max: duration, ...finite }),
      duration: fc.constant(duration),
    }),
    fc.record({
      type: fc.constant("bracket" as const),
      edge: fc.constantFrom("start" as const, "end" as const),
      at: time,
      duration: fc.constant(duration),
    }),
    fc.constant({ type: "cancel" as const }),
  );
};

const scenario = trackDuration.chain((duration) =>
  fc.record({ duration: fc.constant(duration), evs: fc.array(events(duration), { maxLength: 30 }) }),
);

describe("P29 pad slices stay within the selection", () => {
  it("after any sequence of drags, nudges, brackets and cancels the selection is valid and the 8 slices tile it", () => {
    fc.assert(
      fc.property(scenario, ({ duration, evs }) => {
        let model: PhraseModel = { selection: null, lane: null };
        for (const ev of evs) {
          const before = model;
          const { model: next, note } = phraseReducer(before, ev);

          if (ev.type === "cancel") expect(next).toEqual(before);
          if (note !== null) expect(next).toEqual(before); // a refused edit keeps the old selection
          if (ev.type === "drag") {
            if (isClick(ev.fromTime, ev.toTime)) {
              expect(next).toEqual(before);
              expect(note).toBeNull();
            } else if (note === null) {
              expect(next.selection).toEqual(dragSelection(ev.fromTime, ev.toTime, duration));
              expect(next.lane).toBe(ev.lane);
            }
          }
          model = next;

          const sel = model.selection;
          if (!sel) continue;
          expect(sel.start).toBeGreaterThanOrEqual(0);
          expect(sel.end).toBeLessThanOrEqual(duration);
          expect(sel.end - sel.start).toBeGreaterThanOrEqual(MIN_PHRASE_SECONDS - TOL);

          const slices = sliceSelection(sel);
          expect(slices).toHaveLength(8);
          expect(slices[0]!.start).toBe(sel.start);
          expect(slices[7]!.end).toBe(sel.end);
          for (let i = 0; i < 8; i++) {
            const s = slices[i]!;
            expect(s.start).toBeGreaterThanOrEqual(sel.start);
            expect(s.end).toBeLessThanOrEqual(sel.end);
            expect(s.end).toBeGreaterThan(s.start);
            if (i < 7) expect(s.end).toBe(slices[i + 1]!.start);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("dragSelection clamps and orders for any pointer times", () => {
    fc.assert(
      fc.property(
        trackDuration,
        fc.double({ min: -50, max: 700, ...finite }),
        fc.double({ min: -50, max: 700, ...finite }),
        (duration, a, b) => {
          const s = dragSelection(a, b, duration);
          expect(s.start).toBeGreaterThanOrEqual(0);
          expect(s.start).toBeLessThanOrEqual(s.end);
          expect(s.end).toBeLessThanOrEqual(duration);
          expect(Object.is(s.start, -0)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
