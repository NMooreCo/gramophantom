// the-program R3: the pad voice plan's edges, the loop crossfade and reverse.
import { describe, expect, it } from "vitest";
import { DEFAULT_PAD_SETTINGS } from "../../../src/app/audio/padBank.js";
import { loopCrossfade, oneShotEnvelope, padVoicePlan, reversed } from "../../../src/app/audio/padVoice.js";

const slice = { lane: "voice", start: 1, end: 1.5 };

describe("padVoicePlan", () => {
  it("default settings play the slice as a pad played before banks: unity rate and gain, 3 ms in, no warble, unfiltered", () => {
    const p = padVoicePlan(slice, DEFAULT_PAD_SETTINGS);
    expect(p).toMatchObject({ playbackRate: 1, gain: 1, attackS: 0.003, releaseS: 0.01, cutoffHz: 18000, warble: null, loop: null, reverse: false, offsetS: 1 });
    expect(p.durationS).toBeCloseTo(0.5, 12);
  });
  it("pitch +12 doubles the rate; -6 dB halves the amplitude (about)", () => {
    const p = padVoicePlan(slice, { ...DEFAULT_PAD_SETTINGS, pitch: 12, gainDb: -6 });
    expect(p.playbackRate).toBe(2);
    expect(p.gain).toBeCloseTo(0.501, 3);
  });
  it("the one-shot envelope starts and ends at 0 and holds the gain between the ramps", () => {
    const env = oneShotEnvelope(padVoicePlan(slice, DEFAULT_PAD_SETTINGS));
    expect(env[0]).toEqual({ t: 0, v: 0 });
    expect(env[env.length - 1]?.v).toBe(0);
    expect(env[1]?.t).toBeCloseTo(0.003, 9);
  });
  it("a loop gets at most a 10 ms crossfade", () => {
    expect(padVoicePlan(slice, { ...DEFAULT_PAD_SETTINGS, mode: "loop" }).loop).toEqual({ crossfadeS: 0.01 });
    expect(padVoicePlan({ lane: "v", start: 0, end: 0.02 }, { ...DEFAULT_PAD_SETTINGS, mode: "loop" }).loop?.crossfadeS).toBeCloseTo(0.005, 9);
  });
});

describe("loopCrossfade and reversed", () => {
  it("the loop end blends into the loop start, so the jump back is small", () => {
    const n = 1000;
    const ramp = Float32Array.from({ length: n }, (_, i) => i / n); // a saw: a full-scale jump from end to start
    const out = loopCrossfade(ramp, 100);
    // After the last sample, playback continues at sample 100 (the loop start).
    expect(Math.abs((out[n - 1] as number) - (ramp[99] as number))).toBeLessThan(0.02);
    expect(out[0]).toBe(ramp[0]);
  });
  it("reverses a copy", () => {
    const a = Float32Array.from([1, 2, 3]);
    expect([...reversed(a)]).toEqual([3, 2, 1]);
    expect([...a]).toEqual([1, 2, 3]);
  });
});
