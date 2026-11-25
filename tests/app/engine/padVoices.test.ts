// the-program R3.5 to R3.10, R27.1: pad voices from the shared builder never click, reverse plays
// backwards, a loop keeps sounding until released, and a release ramps down.
import { describe, expect, it } from "vitest";
import { DEFAULT_PAD_SETTINGS } from "../../../src/app/audio/padBank.js";
import { padVoicePlan } from "../../../src/app/audio/padVoice.js";
import { cutSlice, startPadVoice, voiceBuffer } from "../../../src/app/engine/padVoices.js";
import { StandInContext, STAND_IN_RATE as SR } from "./standInAudio.js";

const asBase = (c: StandInContext): BaseAudioContext => c as unknown as BaseAudioContext;

function stem(seconds: number, fill: (i: number) => number): AudioBuffer {
  const c = new StandInContext(1);
  const b = c.createBuffer(1, Math.round(seconds * SR), SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = fill(i);
  return b as unknown as AudioBuffer;
}

function maxJump(x: Float32Array): number {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs((x[i] as number) - (x[i - 1] as number)));
  return m;
}

function play(settings: Partial<typeof DEFAULT_PAD_SETTINGS>, seconds: number, releaseAt?: number): Float32Array {
  const ctx = new StandInContext(Math.round(seconds * SR));
  const src = stem(2, () => 0.9);
  const slice = { lane: "voice", start: 0.5, end: 1 };
  const plan = padVoicePlan(slice, { ...DEFAULT_PAD_SETTINGS, ...settings });
  const buf = voiceBuffer(asBase(ctx), cutSlice(asBase(ctx), src, slice.start, slice.end), plan);
  const h = startPadVoice(asBase(ctx), ctx.destination as unknown as AudioNode, buf, plan, 0.1);
  if (releaseAt !== undefined) h.release(releaseAt);
  return ctx.render();
}

describe("startPadVoice", () => {
  it("a one-shot of a full-scale DC slice starts and ends at silence without a click", () => {
    const out = play({}, 0.8);
    expect(Math.abs(out[Math.round(0.1 * SR)] as number)).toBeLessThan(0.01);
    expect(Math.abs(out[Math.round(0.65 * SR)] as number)).toBeLessThan(1e-6);
    expect(Math.max(...out.subarray(Math.round(0.2 * SR), Math.round(0.5 * SR)))).toBeCloseTo(0.9, 3);
    expect(maxJump(out)).toBeLessThan(0.5);
  });
  it("a loop keeps sounding past the slice end until it is released with a ramp", () => {
    const out = play({ mode: "loop" }, 1.6, 1.2);
    expect(Math.abs(out[Math.round(0.9 * SR)] as number)).toBeGreaterThan(0.5); // past the 0.5 s slice
    expect(Math.abs(out[Math.round(1.4 * SR)] as number)).toBeLessThan(0.01);
    expect(maxJump(out)).toBeLessThan(0.5);
  });
  it("reverse plays the slice from its end", () => {
    const ctx = new StandInContext(Math.round(0.3 * SR));
    const src = stem(1, (i) => i / SR); // a rising ramp: sample value = time in seconds
    const slice = { lane: "voice", start: 0.2, end: 0.4 };
    const plan = padVoicePlan(slice, { ...DEFAULT_PAD_SETTINGS, reverse: true, attackMs: 3 });
    const buf = voiceBuffer(asBase(ctx), cutSlice(asBase(ctx), src, slice.start, slice.end), plan);
    startPadVoice(asBase(ctx), ctx.destination as unknown as AudioNode, buf, plan, 0);
    const out = ctx.render();
    const early = out[Math.round(0.01 * SR)] as number;
    const late = out[Math.round(0.15 * SR)] as number;
    expect(early).toBeGreaterThan(late); // falling: the end of the rising ramp comes first
    expect(early).toBeCloseTo(0.39, 2);
  });
  it("pitch +12 plays the slice in half the time", () => {
    const out = play({ pitch: 12 }, 0.8);
    expect(Math.abs(out[Math.round(0.3 * SR)] as number)).toBeGreaterThan(0.5);
    expect(Math.abs(out[Math.round(0.36 * SR)] as number)).toBeLessThan(1e-6); // 0.1 + 0.25 s
  });
});
