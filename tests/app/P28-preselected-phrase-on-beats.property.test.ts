// Feature: shop-redesign, Property 1: P28 - The preselected phrase lies on beat markers and inside the track
// **Validates: Requirements 5.6, 5.7, 5.8, 5.9**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { preselectPhrase } from "../../src/app/audio/phrase";
import { MIN_PHRASE_SECONDS } from "../../src/app/audio/chop";
import { marksAndDuration } from "./generators";

const TOL = 1e-9;

describe("P28 preselected phrase lies on beats and inside the track", () => {
  it("is on beat markers inside the track, snapped to the nearest beat (ties earlier), else a start-of-lane fallback", () => {
    fc.assert(
      fc.property(marksAndDuration, ({ marks, duration }) => {
        const result = preselectPhrase(marks, duration);
        const inside = marks.beats.filter((b) => b >= 0 && b <= duration);
        const hasBeats = inside.length >= 2;

        if (result.selection === null) {
          // Only when there is no usable beat phrase and the track is under 80 ms.
          expect(result.reason).toBe("too-short");
          expect(duration).toBeLessThan(MIN_PHRASE_SECONDS - TOL);
          return;
        }
        const { start, end } = result.selection;
        // Inside the track and at least 80 ms long.
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeLessThanOrEqual(duration);
        expect(end - start).toBeGreaterThanOrEqual(MIN_PHRASE_SECONDS - TOL);

        if (result.source === "start-of-lane") {
          expect(start).toBe(0);
          expect(end).toBe(Math.min(2, duration));
          return;
        }
        // Both ends are beat markers that lie inside the track.
        expect(hasBeats).toBe(true);
        expect(inside).toContain(start);
        expect(inside).toContain(end);

        if (result.source === "loop-point") {
          const lp = marks.loopPoints[0]!;
          for (const [t, got] of [
            [lp.startSec, start],
            [lp.endSec, end],
          ] as const) {
            const dmin = Math.min(...inside.map((b) => Math.abs(b - t)));
            expect(Math.abs(got - t)).toBe(dmin);
            // A tie goes to the earlier beat.
            const earliest = inside.find((b) => Math.abs(b - t) === dmin)!;
            expect(got).toBe(earliest);
          }
        } else {
          // 8-beat span from the first beat, or fewer when the track has fewer.
          expect(start).toBe(inside[0]);
          expect(end).toBe(inside[Math.min(8, inside.length - 1)]);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("falls through to the fallback when the track is far shorter than the markers", () => {
    expect(preselectPhrase({ beats: [5, 5.5, 6] }, 1)).toEqual({
      selection: { start: 0, end: 1 },
      source: "start-of-lane",
    });
    expect(preselectPhrase({}, 0.05)).toEqual({ selection: null, reason: "too-short" });
  });
});
