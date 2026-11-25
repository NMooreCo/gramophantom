// P69 and P70: the riser made from the band (song-form-polish R4).
// **Validates: Requirements 4.1, 4.2, 4.3, 4.6, 4.9**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bandReadEnd, reversedBandSamples, scheduleTransitions } from "../../src/app/audio/transitions.js";
import type { BandRiser } from "../../src/app/audio/transitions.js";
import type { Song } from "../../src/app/audio/songTimeline.js";

const SR = 1000;

const bandArb = fc
  .record({
    windowStart: fc.integer({ min: 0, max: 3000 }).map((v) => v / 1000),
    windowLen: fc.option(fc.integer({ min: 1, max: 4000 }).map((v) => v / 1000), { nil: null }),
    offsetSeconds: fc.integer({ min: 0, max: 60000 }).map((v) => v / 1000),
  })
  .map((r): BandRiser => ({ lane: "band", windowStart: r.windowStart, windowEnd: r.windowLen === null ? null : r.windowStart + r.windowLen, offsetSeconds: r.offsetSeconds }));

// Samples are 0 or at least 1e-3 in size: a denormal float32 would flush to zero when scaled down, which no stem does.
const stemArb = fc.integer({ min: 200, max: 6000 }).chain((n) => fc.array(fc.float({ min: -1, max: 1, noNaN: true }), { minLength: n, maxLength: n }).map((a) => new Float32Array(a.map((v) => (Math.abs(v) < 1e-3 ? 0 : v)))));

/** The unnormalised reverse read, by the same rule as the function: back from the read end, wrapping in the window. */
function reference(stem: Float32Array, band: BandRiser, length: number): Float32Array {
  const stemSeconds = stem.length / SR;
  const last = Math.min(stem.length, Math.max(1, Math.ceil(Math.min(band.windowEnd ?? stemSeconds, stemSeconds) * SR)));
  const first = Math.min(stem.length - 1, Math.max(0, Math.floor(Math.min(band.windowStart, stemSeconds) * SR)));
  const span = Math.max(1, last - first);
  const from = Math.min(last, Math.max(first, Math.round(bandReadEnd(band, stemSeconds) * SR)));
  const out = new Float32Array(Math.ceil(length * SR));
  for (let j = 0; j < out.length; j++) out[j] = stem[first + ((((from - 1 - j - first) % span) + span) % span)] ?? 0;
  return out;
}
const peakOf = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const lengthArb = fc.integer({ min: 1, max: 2500 }).map((v) => v / 1000);

describe("P69 the band riser's source", () => {
  it("P69a: the read end lies inside the window", () => {
    fc.assert(
      fc.property(bandArb, stemArb, (band, stem) => {
        const stemSeconds = stem.length / SR;
        const winEnd = Math.min(band.windowEnd ?? stemSeconds, stemSeconds);
        const winStart = Math.min(band.windowStart, winEnd);
        const end = bandReadEnd(band, stemSeconds);
        expect(end).toBeGreaterThanOrEqual(winStart - 1e-9);
        expect(end).toBeLessThanOrEqual(winEnd + 1e-9);
      }),
      { numRuns: 100 },
    );
  });

  it("P69b: scaling the stem by any k in [0.01, 100] leaves the samples unchanged", () => {
    fc.assert(
      fc.property(bandArb, stemArb, fc.double({ min: 0.01, max: 100, noNaN: true }), lengthArb, (band, stem, k, length) => {
        const a = reversedBandSamples([stem], SR, band, length);
        const b = reversedBandSamples([stem.map((v) => v * k)], SR, band, length);
        expect(b).toHaveLength(a.length);
        for (let j = 0; j < a.length; j++) expect(Math.abs((a[j] as number) - (b[j] as number))).toBeLessThan(1e-5);
      }),
      { numRuns: 60 },
    );
  });

  it("P69c: a non-silent result peaks at exactly 1, and a silent window gives zeros", () => {
    fc.assert(
      fc.property(bandArb, stemArb, lengthArb, (band, stem, length) => {
        const out = reversedBandSamples([stem], SR, band, length);
        const ref = peakOf(reference(stem, band, length));
        if (ref > 0) expect(Math.abs(peakOf(out) - 1)).toBeLessThan(1e-6);
        else expect(peakOf(out)).toBe(0);
        const silent = reversedBandSamples([new Float32Array(stem.length)], SR, band, length);
        expect(silent.every((v) => v === 0)).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it("P69d: the shape is the reverse read divided by one shared gain, and a repeat gives equal samples", () => {
    fc.assert(
      fc.property(bandArb, stemArb, lengthArb, (band, stem, length) => {
        const out = reversedBandSamples([stem], SR, band, length);
        const ref = reference(stem, band, length);
        const top = peakOf(ref);
        expect(out).toHaveLength(ref.length);
        for (let j = 0; j < out.length; j++) expect(Math.abs((out[j] as number) - (top > 0 ? (ref[j] as number) / top : 0))).toBeLessThan(1e-5);
        expect(Array.from(reversedBandSamples([stem], SR, band, length))).toEqual(Array.from(out));
      }),
      { numRuns: 60 },
    );
  });

  it("P69: the swell reads the Bar before the riser backwards", () => {
    const stem = Float32Array.from({ length: 4000 }, (_, i) => i / 4000);
    // Window 0 to 4 s, riser 2 s into the Section: reads the 2 s before second 2, last sample first.
    const out = reversedBandSamples([stem], SR, { lane: "band", windowStart: 0, windowEnd: 4, offsetSeconds: 2 }, 2);
    expect(out[0]).toBeCloseTo(1, 6);
    expect(out[1999]).toBeCloseTo(0, 6);
    for (let j = 1; j < out.length; j++) expect(out[j] as number).toBeLessThan(out[j - 1] as number);
  });
});
const sectionArb = fc.record(
  {
    sceneIndex: fc.integer({ min: 0, max: 3 }),
    bars: fc.integer({ min: 1, max: 6 }),
    overrides: fc.constantFrom({ transition: "riser" as const }, { transition: "tape-stop" as const }, { transition: "drop" as const }, undefined),
  },
  { requiredKeys: ["sceneIndex", "bars"] },
);

describe("P70 a riser takes its source from the stem", () => {
  it("P70: with a band option every riser has a band source, without one none, and nothing else differs", () => {
    fc.assert(
      fc.property(fc.array(sectionArb, { minLength: 1, maxLength: 8 }), fc.integer({ min: 60, max: 180 }), fc.boolean(), (song, tempo, voice) => {
        const s = song as Song;
        const plain = scheduleTransitions(s, tempo, { voiceLane: voice ? "voice" : null });
        const banded = scheduleTransitions(s, tempo, {
          voiceLane: voice ? "voice" : null,
          band: { lane: "band", phrase: (i) => (i % 2 === 0 ? { start: 0.5, end: 2.5 } : null) },
        });
        expect(banded).toHaveLength(plain.length);
        banded.forEach((e, i) => {
          const p = plain[i];
          if (e.kind !== "riser" || p === undefined || p.kind !== "riser") {
            expect(e).toEqual(p);
            return;
          }
          expect(p.band).toBeNull();
          expect(e.band?.lane).toBe("band");
          expect(e.band?.offsetSeconds).toBeGreaterThanOrEqual(0);
          expect({ ...e, band: null }).toEqual(p);
        });
      }),
      { numRuns: 100 },
    );
  });
});
