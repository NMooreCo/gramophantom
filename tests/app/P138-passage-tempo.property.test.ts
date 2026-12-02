import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { allPassages, passageTempo, tempoFold, type BeatLane } from "../../src/app/audio/passages";
import { beatMap } from "./generators";

/**
 * Feature: better-songs, Property 138: A Passage's own tempo is its span tempo
 * **Validates: Requirements 3.1, 3.3**
 */
describe("P138 passage tempo", () => {
  it("equals 60 x beats / (end - start) times a power of two, in 60..180, folded only when the raw tempo is outside", () => {
    fc.assert(
      fc.property(beatMap({ maxBeats: 300 }), fc.boolean(), (beats, blues) => {
        const last = beats[beats.length - 1] as number;
        const lane: BeatLane = { kind: "band", beats, durationSeconds: last + 1 };
        for (const p of allPassages(lane, blues)) {
          // ends stay on beats
          expect(beats[p.startBeat]).toBe(p.start);
          expect(beats[p.endBeat]).toBe(p.end);

          const n = p.endBeat - p.startBeat;
          const raw = (60 * n) / (p.end - p.start);
          const got = passageTempo(lane, p);
          expect(got).toBeGreaterThanOrEqual(60);
          expect(got).toBeLessThanOrEqual(180);
          // got is raw times a power of two
          const k = Math.round(Math.log2(got / raw));
          expect(Math.abs(got / raw / 2 ** k - 1)).toBeLessThan(1e-9);
          // tempoFold is 0 exactly when the raw span tempo is already in 60..180
          const inRange = raw >= 60 && raw <= 180;
          expect(tempoFold(lane, p) === 0).toBe(inRange);
          if (inRange) expect(got).toBeCloseTo(raw, 9);
          else expect(tempoFold(lane, p)).toBe(Math.abs(k));
        }
      }),
      { numRuns: 200 },
    );
  }, 30_000);
});
