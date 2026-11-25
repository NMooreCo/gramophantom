// the-program R20.1, R20.3, R20.6: the riser and the tape stop on the stand-in context. No clicks,
// the riser stays 12 dB under the loudest Track, the tape stop slows and silences, and the next Section
// starts dry and on time.
import { describe, expect, it } from "vitest";
import { scheduleTransitions } from "../../../src/app/audio/transitions.js";
import { createTapeStage, playRiser, riserPeak } from "../../../src/app/engine/transitionNodes.js";
import { StandInContext, STAND_IN_RATE as SR } from "./standInAudio.js";

const asBase = (c: StandInContext): BaseAudioContext => c as unknown as BaseAudioContext;
const node = (n: unknown): AudioNode => n as AudioNode;
const TEMPO = 120; // a Bar is 2 s, a beat 0.5 s

function maxJump(x: Float32Array, from: number, to: number): number {
  let m = 0;
  for (let i = Math.max(1, Math.floor(from * SR)); i < Math.min(x.length, Math.ceil(to * SR)); i++) {
    m = Math.max(m, Math.abs((x[i] as number) - (x[i - 1] as number)));
  }
  return m;
}
function peak(x: Float32Array, from: number, to: number): number {
  let m = 0;
  for (let i = Math.floor(from * SR); i < Math.min(x.length, Math.ceil(to * SR)); i++) m = Math.max(m, Math.abs(x[i] as number));
  return m;
}

describe("the riser", () => {
  it("swells over the last Bar, stays 12 dB under the loudest Track, ends silent at the boundary, no click", () => {
    const [e] = scheduleTransitions([{ sceneIndex: 0, bars: 2, overrides: { transition: "riser" } }], TEMPO, { voiceLane: null });
    if (e === undefined || e.kind !== "riser") throw new Error("no riser");
    expect([e.startSeconds, e.endSeconds]).toEqual([2, 4]);
    const ctx = new StandInContext(Math.round(4.2 * SR));
    playRiser(asBase(ctx), node(ctx.destination), e, 0, 0.8);
    const out = ctx.render();
    expect(peak(out, 0, 2)).toBe(0);
    expect(peak(out, 2, 4)).toBeLessThanOrEqual(riserPeak(e, 0.8) + 1e-6);
    expect(riserPeak(e, 0.8)).toBeCloseTo(0.8 * 10 ** (-12 / 20), 9);
    expect(peak(out, 3.5, 3.98)).toBeGreaterThan(0.05);
    expect(Math.abs(out[Math.round(4 * SR)] ?? 0)).toBeLessThan(1e-3);
    expect(maxJump(out, 1.9, 2.1)).toBeLessThan(0.5);
    expect(maxJump(out, 3.9, 4.1)).toBeLessThan(0.5);
  });
});

describe("the riser made from the band (song-form-polish R4)", () => {
  /** A 4 s band stem: a 440 Hz tone whose level grows with time, so a reversed read is easy to tell. */
  const bandStem = (ctx: StandInContext) => {
    const b = ctx.createBuffer(1, 4 * SR, SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (0.2 + 0.6 * (i / d.length)) * Math.sin((2 * Math.PI * 440 * i) / SR);
    return b as unknown as AudioBuffer;
  };
  const song = [{ sceneIndex: 0, bars: 2, overrides: { transition: "riser" as const } }];
  const plan = (band: boolean) =>
    scheduleTransitions(song, TEMPO, { voiceLane: null, band: band ? { lane: "band", phrase: () => null } : null })[0];

  it("is deterministic, follows the noise riser's gain curve and level, and ends silent at the boundary", () => {
    const e = plan(true);
    if (e === undefined || e.kind !== "riser" || e.band === null) throw new Error("no band riser");
    const render = () => {
      const ctx = new StandInContext(Math.round(4.2 * SR));
      playRiser(asBase(ctx), node(ctx.destination), e, 0, 0.8, bandStem(ctx));
      return ctx.render();
    };
    const a = render();
    expect(Array.from(render())).toEqual(Array.from(a));
    expect(peak(a, 0, 2)).toBe(0);
    expect(peak(a, 2, 4)).toBeLessThanOrEqual(riserPeak(e, 0.8) + 1e-6);
    expect(peak(a, 3.5, 3.98)).toBeGreaterThan(0.05);
    expect(Math.abs(a[Math.round(4 * SR)] ?? 0)).toBeLessThan(1e-3);
    expect(maxJump(a, 1.9, 2.1)).toBeLessThan(0.5);
    expect(maxJump(a, 3.9, 4.1)).toBeLessThan(0.5);
  });
  it("sounds like the band, not like noise: it differs from the noise riser and is a pure tone", () => {
    const withBand = plan(true);
    const noise = plan(false);
    if (withBand?.kind !== "riser" || noise?.kind !== "riser") throw new Error("no riser");
    const run = (e: typeof withBand, buf: boolean) => {
      const ctx = new StandInContext(Math.round(4.2 * SR));
      playRiser(asBase(ctx), node(ctx.destination), e, 0, 0.8, buf ? bandStem(ctx) : null);
      return ctx.render();
    };
    const band = run(withBand, true);
    const hiss = run(noise, false);
    expect(Array.from(band)).not.toEqual(Array.from(hiss));
    // A 440 Hz tone crosses zero about 880 times a second; white noise crosses far more often.
    const crossings = (x: Float32Array) => {
      let n = 0;
      for (let i = Math.round(3 * SR); i < Math.round(3.9 * SR); i++) if ((x[i - 1] as number) * (x[i] as number) < 0) n += 1;
      return n;
    };
    expect(crossings(band)).toBeLessThan(crossings(hiss) / 2);
  });
  it("falls back to noise when the band buffer is missing", () => {
    const withBand = plan(true);
    const noise = plan(false);
    if (withBand?.kind !== "riser" || noise?.kind !== "riser") throw new Error("no riser");
    const run = (e: typeof withBand) => {
      const ctx = new StandInContext(Math.round(4.2 * SR));
      playRiser(asBase(ctx), node(ctx.destination), e, 0, 0.8, null);
      return ctx.render();
    };
    expect(Array.from(run(withBand))).toEqual(Array.from(run(noise)));
  });
});
describe("the tape stop", () => {
  const sine = (ctx: StandInContext, f: number, seconds: number) => {
    const b = ctx.createBuffer(1, Math.round(seconds * SR), SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / SR);
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.start(0);
    return src;
  };
  it("is transparent while idle", () => {
    const ctx = new StandInContext(SR);
    const stage = createTapeStage(asBase(ctx));
    sine(ctx, 200, 1).connect(stage.input as never);
    stage.output.connect(node(ctx.destination));
    const out = ctx.render();
    expect(out[1234]).toBeCloseTo(0.5 * Math.sin((2 * Math.PI * 200 * 1234) / SR), 6);
  });
  it("slows the pitch over the last beat, is silent by the boundary, then the next Section plays dry and on time, no click", () => {
    const [e] = scheduleTransitions([{ sceneIndex: 0, bars: 1, overrides: { transition: "tape-stop" } }, { sceneIndex: 0, bars: 1 }], TEMPO, { voiceLane: null });
    if (e === undefined || e.kind !== "tape-stop") throw new Error("no tape stop");
    expect([e.startSeconds, e.endSeconds]).toEqual([1.5, 2]);
    const ctx = new StandInContext(Math.round(3 * SR));
    const stage = createTapeStage(asBase(ctx));
    stage.output.connect(node(ctx.destination));
    sine(ctx, 200, 3).connect(stage.input as never);
    stage.schedule(e, 0);
    const out = ctx.render();
    // Zero crossings per 0.1 s: about 40 at 200 Hz before, far fewer near the end of the beat.
    const crossings = (from: number, to: number) => {
      let n = 0;
      for (let i = Math.floor(from * SR) + 1; i < to * SR; i++) if (Math.sign(out[i] as number) !== Math.sign(out[i - 1] as number)) n++;
      return n;
    };
    expect(crossings(1.3, 1.4)).toBeGreaterThan(35);
    expect(crossings(1.85, 1.95)).toBeLessThan(15);
    expect(peak(out, 1.999, 2.0)).toBeLessThan(0.05);
    expect(out[Math.round(2.1 * SR)]).toBeCloseTo(0.5 * Math.sin((2 * Math.PI * 200 * Math.round(2.1 * SR)) / SR), 5);
    expect(maxJump(out, 1.4, 2.1)).toBeLessThan(0.5);
  });
});
