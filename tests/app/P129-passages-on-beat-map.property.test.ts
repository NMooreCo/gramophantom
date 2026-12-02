// Feature: better-songs, Property 129: Passages are cut on the Beat_Map, in an allowed length
// **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.8**
// Tested at the allPassages level (task 3.3). Task 8.2 adds describe blocks through buildStarter.
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { allPassages, passagesOfLength } from "../../src/app/audio/passages.js";
import type { BeatLane } from "../../src/app/audio/passages.js";
import { beatMap, starterInputUsable } from "./generators.js";
import { buildStarter } from "../../src/app/audio/starter.js";

const RUNS = { numRuns: 100 };

const lane = beatMap({ maxBeats: 400 }).map(
  (beats): BeatLane => ({ kind: "band", beats, durationSeconds: (beats[beats.length - 1] as number) + 1 }),
);

describe("P129 Passages are cut on the Beat_Map, in an allowed length (allPassages)", () => {
  it("every Passage starts and ends on a beat, 16 or 32 intervals apart (48 only for blues)", () => {
    fc.assert(
      fc.property(lane, fc.boolean(), (l, blues) => {
        const out = allPassages(l, blues);
        expect(out.length).toBeGreaterThan(0);
        for (const p of out) {
          expect(l.beats[p.startBeat]).toBe(p.start);
          expect(l.beats[p.endBeat]).toBe(p.end);
          expect(Number.isInteger(p.startBeat)).toBe(true);
          const len = p.endBeat - p.startBeat;
          expect([16, 32, 48]).toContain(len);
          expect(p.lengthBars).toBe(len / 4);
          if (!blues) expect(len).not.toBe(48);
        }
      }),
      RUNS,
    );
  });

  it("a non-blues record never gets a 12-Bar Passage", () => {
    fc.assert(
      fc.property(lane, (l) => {
        expect(allPassages(l, false).some((p) => p.endBeat - p.startBeat === 48)).toBe(false);
      }),
      RUNS,
    );
  });

  it("a blues record gets 12-Bar Passages exactly when one exists on the beats", () => {
    fc.assert(
      fc.property(lane, (l) => {
        const has48 = passagesOfLength(l, 48).length > 0;
        expect(allPassages(l, true).some((p) => p.endBeat - p.startBeat === 48)).toBe(has48);
      }),
      RUNS,
    );
  });
});

// Task 8.2: the same property through buildStarter.
describe("P129 Passages are cut on the Beat_Map (buildStarter)", () => {
  it("every Scene phrase starts and ends on a beat, 16/32/48 intervals apart, 48 only for blues", () => {
    fc.assert(
      fc.property(starterInputUsable(), ({ input, beats }) => {
        const s = buildStarter(input);
        if (s.fallback) return;
        expect(s.scenes).toHaveLength(4);
        const blues = input.recordStyle === "blues";
        for (const scene of s.scenes) {
          const ph = scene.phrase;
          expect(ph).not.toBeNull();
          const a = beats.indexOf((ph as { start: number }).start);
          const b = beats.indexOf((ph as { end: number }).end);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(b).toBeGreaterThan(a);
          expect([16, 32, 48]).toContain(b - a);
          if (!blues) expect(b - a).not.toBe(48);
        }
      }),
      RUNS,
    );
  });
});
