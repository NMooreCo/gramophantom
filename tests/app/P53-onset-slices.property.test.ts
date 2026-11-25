// P53: Transient slices are ordered, bounded and deterministic (the-program R9).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { MAX_CHOP_SLICES, findOnsets } from "../../src/app/audio/onsets.js";

const SR = 8000;

/** A buffer of silence, tones, noise bursts and clicks, made from a seed list (no Math.random). */
const audio: fc.Arbitrary<Float32Array> = fc
  .record({
    seconds: fc.double({ min: 0, max: 3, noNaN: true }),
    events: fc.array(
      fc.record({
        at: fc.double({ min: 0, max: 3, noNaN: true }),
        len: fc.double({ min: 0.001, max: 0.4, noNaN: true }),
        amp: fc.double({ min: 0, max: 1, noNaN: true }),
        kind: fc.constantFrom("tone", "noise", "click"),
      }),
      { maxLength: 30 },
    ),
    seed: fc.integer(),
  })
  .map(({ seconds, events, seed }) => {
    const n = Math.floor(seconds * SR);
    const x = new Float32Array(n);
    let a = seed >>> 0;
    const rnd = () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296 - 0.5;
    };
    for (const e of events) {
      const from = Math.floor(e.at * SR);
      const to = Math.min(n, from + Math.max(1, Math.floor((e.kind === "click" ? 0.001 : e.len) * SR)));
      for (let i = Math.max(0, from); i < to; i++) {
        const v = e.kind === "tone" ? Math.sin((2 * Math.PI * 220 * i) / SR) : rnd() * 2;
        x[i] = (x[i] as number) + e.amp * v;
      }
    }
    return x;
  });

const stretch = fc
  .tuple(fc.double({ min: -1, max: 4, noNaN: true }), fc.double({ min: -1, max: 5, noNaN: true }))
  .map(([a, b]) => ({ start: Math.min(a, b), end: Math.max(a, b) }));

describe("P53 transient slices", () => {
  it("P53: slices are ordered, non-overlapping, inside the stretch, at most 16 (and max), each 30 ms, and the same twice", () => {
    // **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**
    fc.assert(
      fc.property(audio, stretch, fc.integer({ min: -2, max: 40 }), (x, st, max) => {
        const a = findOnsets(x, SR, st, max);
        expect(findOnsets(x, SR, st, max)).toEqual(a);
        expect(a.length).toBeLessThanOrEqual(Math.max(0, Math.min(MAX_CHOP_SLICES, max)));
        const dur = x.length / SR;
        for (let i = 0; i < a.length; i++) {
          const s = a[i]!;
          expect(Number.isFinite(s.start) && Number.isFinite(s.end)).toBe(true);
          expect(s.start).toBeGreaterThanOrEqual(Math.max(0, st.start) - 1e-9);
          expect(s.end).toBeLessThanOrEqual(Math.min(dur, st.end) + 1e-9);
          expect(s.end - s.start).toBeGreaterThanOrEqual(0.03 - 1e-9);
          if (i > 0) expect(s.start).toBeGreaterThanOrEqual(a[i - 1]!.end - 1e-12);
        }
      }),
      { numRuns: 150 },
    );
  }, 60_000);

  it("P53: silence, a constant buffer, an empty buffer and a stretch under 80 ms give no slices, and nothing throws", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 1, noNaN: true }), fc.integer({ min: 0, max: 20000 }), (c, n) => {
        expect(findOnsets(new Float32Array(n).fill(c), SR, { start: 0, end: n / SR })).toEqual([]);
      }),
      { numRuns: 100 },
    );
    expect(findOnsets(new Float32Array(0), SR, { start: 0, end: 1 })).toEqual([]);
    expect(findOnsets(new Float32Array(SR), SR, { start: 0.1, end: 0.17 })).toEqual([]);
    expect(findOnsets(new Float32Array(SR), Number.NaN, { start: 0, end: 1 })).toEqual([]);
    expect(findOnsets([Number.NaN, Number.POSITIVE_INFINITY, 1], SR, { start: 0, end: 1 })).toEqual([]);
  });
});
