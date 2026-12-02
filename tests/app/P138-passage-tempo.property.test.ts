import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { allPassages, passageTempo, type BeatLane } from "../../src/app/audio/passages";
import { beatMap } from "./generators";

/**
 * Feature: better-songs, Property 138: A Passage's own tempo follows the median-interval formula
 * **Validates: Requirements 3.1, 3.3**
 */
describe("P138 passage tempo", () => {
  it("equals 60 / median interval folded into 60..180, with the ends on beats", () => {
    fc.assert(
      fc.property(beatMap({ maxBeats: 300 }), fc.boolean(), (beats, blues) => {
        const last = beats[beats.length - 1] as number;
        const lane: BeatLane = { kind: "band", beats, durationSeconds: last + 1 };
        const passages = allPassages(lane, blues);
        for (const p of passages) {
          // ends stay on beats
          expect(beats).toContain(p.start);
          expect(beats).toContain(p.end);
          expect(beats[p.endBeat]).toBe(p.end);

          // independent median of the intervals inside the passage
          const iv: number[] = [];
          for (let i = p.startBeat; i < p.endBeat; i++) iv.push((beats[i + 1] as number) - (beats[i] as number));
          iv.sort((a, b) => a - b);
          const m = iv.length >> 1;
          const med = iv.length % 2 ? (iv[m] as number) : ((iv[m - 1] as number) + (iv[m] as number)) / 2;
          const raw = 60 / med;

          const got = passageTempo(lane, p);
          expect(got).toBeGreaterThanOrEqual(60);
          expect(got).toBeLessThanOrEqual(180);
          // got is raw times a power of two
          const k = Math.round(Math.log2(got / raw));
          expect(Math.abs(got / raw / 2 ** k - 1)).toBeLessThan(1e-9);
          // a tempo already in range is left alone
          if (raw >= 60 && raw <= 180) expect(got).toBeCloseTo(raw, 9);
        }
      }),
      { numRuns: 200 },
    );
  }, 30_000);
});
