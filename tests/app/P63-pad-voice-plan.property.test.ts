// P63: The pad voice plan and choke groups (the-program R2.12, R3).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { EMPTY_BOOK, MAX_PAD_VOICES, hit, padVoicePlan } from "../../src/app/audio/padVoice.js";
import type { VoiceBook } from "../../src/app/audio/padVoice.js";
import { padSettings, padSlice } from "./generators.js";

describe("P63 pad voice plan", () => {
  it("P63: the plan holds only finite numbers, attack >= 3 ms, release >= 10 ms, pitch ratio 2^(st/12)", () => {
    // **Validates: Requirements 3.3, 3.5, 3.15, 3.16**
    fc.assert(
      fc.property(padSlice(), padSettings(), (slice, s) => {
        const p = padVoicePlan(slice, s);
        for (const v of [p.playbackRate, p.gain, p.attackS, p.releaseS, p.cutoffHz, p.offsetS, p.durationS]) {
          expect(Number.isFinite(v)).toBe(true);
        }
        expect(p.attackS).toBeGreaterThanOrEqual(0.003);
        expect(p.releaseS).toBeGreaterThanOrEqual(0.01);
        expect(p.playbackRate).toBeCloseTo(2 ** (s.pitch / 12), 12);
        expect(p.gain).toBeCloseTo(10 ** (s.gainDb / 20), 12);
        expect(p.warble === null).toBe(s.warblePct === 0);
        if (p.loop !== null) expect(p.loop.crossfadeS).toBeLessThanOrEqual(0.01);
        expect(p.loop !== null).toBe(s.mode === "loop");
      }),
      { numRuns: 200 },
    );
  });

  it("P63: a hit in choke group g releases every earlier sounding voice of g within 10 ms, and at most 16 sound", () => {
    // **Validates: Requirements 2.12, 3.10, 3.16**
    const hitArb = fc.record({ choke: fc.constantFrom(null, 1 as const, 2 as const, 3 as const, 4 as const), dt: fc.double({ min: 0, max: 0.5, noNaN: true }) });
    fc.assert(
      fc.property(fc.array(hitArb, { maxLength: 60 }), (hits) => {
        let book: VoiceBook = EMPTY_BOOK;
        let t = 0;
        hits.forEach((h, i) => {
          t += h.dt;
          const before = book.sounding;
          const r = hit(book, { id: i, choke: h.choke, startedAt: t });
          if (h.choke !== null) {
            for (const v of before.filter((x) => x.choke === h.choke)) {
              const rel = r.release.find((x) => x.id === v.id);
              expect(rel).toBeDefined();
              expect(rel?.at).toBe(t);
              expect(rel?.rampS).toBeLessThanOrEqual(0.01);
              expect(r.book.sounding.some((x) => x.id === v.id)).toBe(false);
            }
          }
          expect(r.book.sounding.length).toBeLessThanOrEqual(MAX_PAD_VOICES);
          expect(r.book.sounding.some((x) => x.id === i)).toBe(true);
          // Nothing is released that was not sounding.
          for (const rel of r.release) expect(before.some((x) => x.id === rel.id)).toBe(true);
          book = r.book;
        });
      }),
      { numRuns: 200 },
    );
  });
});
