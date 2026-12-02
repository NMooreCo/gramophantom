// Feature: better-songs, Property 132: The Loudness_Profile is a pure, deterministic measurement
// **Validates: Requirements 2.1, 2.2**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { barRms, beatEnergies, loudnessProfile } from "../../src/app/audio/loudness.js";
import { loudnessProfile as loudnessCase } from "./generators.js";

const RUNS = { numRuns: 100 };

const samplesAndBeats = fc
  .tuple(
    fc.array(fc.float({ min: -1, max: 1, noNaN: true }), { maxLength: 400 }),
    fc.integer({ min: 100, max: 1000 }),
    fc.array(fc.double({ min: -1, max: 5, noNaN: true, noDefaultInfinity: true }), { maxLength: 40 }),
  )
  .map(([s, sampleRate, beats]) => ({ samples: Float32Array.from(s), sampleRate, beats }));

describe("P132 the Loudness_Profile is pure and deterministic", () => {
  it("beatEnergies gives identical output twice and leaves its inputs unchanged", () => {
    fc.assert(
      fc.property(samplesAndBeats, ({ samples, sampleRate, beats }) => {
        const samplesCopy = Float32Array.from(samples);
        const beatsCopy = [...beats];
        const a = beatEnergies(samples, sampleRate, beats);
        const b = beatEnergies(samples, sampleRate, beats);
        expect(b).toEqual(a);
        expect(Array.from(samples)).toEqual(Array.from(samplesCopy));
        expect(beats).toEqual(beatsCopy);
        expect(a.length).toBe(Math.max(0, beats.length - 1));
        for (const e of a) {
          expect(Number.isFinite(e)).toBe(true);
          expect(e).toBeGreaterThanOrEqual(0);
        }
      }),
      RUNS,
    );
  });

  it("loudnessProfile is deterministic, leaves energies unchanged, and equals barRms at every start", () => {
    fc.assert(
      fc.property(loudnessCase(), ({ energies }) => {
        const copy = [...energies];
        const a = loudnessProfile(energies);
        const b = loudnessProfile(energies);
        expect(b).toEqual(a);
        expect(energies).toEqual(copy);
        expect(a.length).toBe(Math.max(0, energies.length - 3));
        a.forEach((v, i) => expect(v).toBe(barRms(energies, i)));
      }),
      RUNS,
    );
  });

  it("the whole measurement from samples to profile is a function of its inputs", () => {
    fc.assert(
      fc.property(samplesAndBeats, ({ samples, sampleRate, beats }) => {
        const run = () => loudnessProfile(beatEnergies(samples, sampleRate, beats));
        expect(run()).toEqual(run());
      }),
      RUNS,
    );
  });
});
