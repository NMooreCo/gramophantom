// Voice tests (song-builder R9.1-9.3, 5.2, 4.2). A stand-in BaseAudioContext records every
// AudioParam automation call and every start, stop and disconnect. The code under test is the
// real createSynthPart.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Patch } from "../../../src/app/audio/patchSchema";
import { createSynthPart, MAX_VOICES, MIN_RELEASE_S, RELEASE_ALL_S, RETIRE_S } from "../../../src/app/engine/synthVoices";

interface Call {
  fn: string;
  args: number[];
}

class FakeParam {
  value = 0;
  readonly calls: Call[] = [];
  private rec(fn: string, ...args: number[]): FakeParam {
    this.calls.push({ fn, args });
    return this;
  }
  setValueAtTime(v: number, t: number): FakeParam {
    return this.rec("setValueAtTime", v, t);
  }
  linearRampToValueAtTime(v: number, t: number): FakeParam {
    return this.rec("linearRampToValueAtTime", v, t);
  }
  setTargetAtTime(v: number, t: number, c: number): FakeParam {
    return this.rec("setTargetAtTime", v, t, c);
  }
  cancelScheduledValues(t: number): FakeParam {
    return this.rec("cancelScheduledValues", t);
  }
}

class FakeNode {
  connected: unknown[] = [];
  disconnected = false;
  connect(dest: unknown): unknown {
    this.connected.push(dest);
    return dest;
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeSource extends FakeNode {
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly playbackRate = new FakeParam();
  type = "sine";
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  started: number | null = null;
  stops: number[] = [];
  onended: (() => void) | null = null;
  start(t: number): void {
    this.started = t;
  }
  stop(t: number): void {
    this.stops.push(t);
  }
}

class FakeFilter extends FakeNode {
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
  type = "lowpass";
}

class FakeContext {
  currentTime = 0;
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createOscillator(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  createBiquadFilter(): FakeFilter {
    return new FakeFilter();
  }
  readonly sampleRate = 48000;
  createBuffer(_c: number, length: number): { length: number; getChannelData: () => Float32Array } {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
}

const theremin: Patch = {
  name: "Test Theremin",
  engine: "theremin",
  schemaVersion: 1,
  params: { vibratoRateHz: 5, vibratoDepthCents: 0, portamentoMs: 0, tuneToRecord: 0 },
};

const sampler: Patch = {
  name: "Test Sampler",
  engine: "sampler",
  schemaVersion: 1,
  params: {
    source: 0,
    attackMs: 20,
    decayMs: 300,
    sustainPct: 70,
    releaseMs: 600,
    cutoffHz: 6000,
    resonanceDb: 2,
    startSec: 0,
    endSec: 2,
    loop: 0,
    glideMs: 0,
    warblePct: 0,
    tuneToRecord: 0,
  },
};

const musicBox: Patch = {
  name: "Test Music box",
  engine: "music-box",
  schemaVersion: 1,
  params: { fmRatio: 2, fmDepthPct: 10, decayMs: 500, tuneToRecord: 0 },
};

const parlourOrgan: Patch = {
  name: "Test Organ",
  engine: "parlour-organ",
  schemaVersion: 1,
  params: {
    drawbar1: 8, drawbar2: 6, drawbar3: 8, drawbar4: 4, drawbar5: 2,
    drawbar6: 1, drawbar7: 0, drawbar8: 0, drawbar9: 0, tuneToRecord: 0,
  },
};

const etherPad: Patch = {
  name: "Test Pad",
  engine: "ether-pad",
  schemaVersion: 1,
  params: { detuneCents: 12, cutoffHz: 1200, sweepRateHz: 0.2, attackMs: 400, tuneToRecord: 0 },
};

const uprightBass: Patch = {
  name: "Test Bass",
  engine: "upright-bass",
  schemaVersion: 1,
  params: { subLevelPct: 50, pluckCutoffHz: 1500, decayMs: 600, tuneToRecord: 0 },
};

function setup(patch: Patch | null, buffer: AudioBuffer | null = null) {
  const ctx = new FakeContext();
  const dest = new FakeNode();
  const part = createSynthPart(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, {
    getPatch: () => patch,
    key: () => null,
    getSource: () => buffer,
  });
  return { ctx, dest, part, out: ctx.gains[0]! };
}

describe("synthVoices", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it("starts the gain at 0 and ramps; the release is a ramp, not a step", () => {
    const { ctx, part } = setup(theremin);
    expect(part.noteOn(60, 100, 1)).toEqual({ ok: true });
    const g = ctx.gains[1]!.gain;
    expect(g.calls[0]).toEqual({ fn: "setValueAtTime", args: [0, 1] });
    expect(g.calls[1]!.fn).toBe("linearRampToValueAtTime");
    expect(g.calls[1]!.args[0]).toBeGreaterThan(0);
    expect(g.calls[1]!.args[1]).toBeGreaterThan(1);

    part.noteOff(60, 2);
    const after = g.calls.slice(2);
    expect(after.some((c) => c.fn === "setValueAtTime" && c.args[0] !== 0)).toBe(false);
    const rel = after.find((c) => c.fn === "linearRampToValueAtTime");
    expect(rel).toBeDefined();
    expect(rel!.args[0]).toBe(0);
    expect(rel!.args[1]).toBeGreaterThan(2);
    expect(ctx.sources[0]!.stops[0]).toBeGreaterThan(rel!.args[1]!);
  });

  it("releases the oldest voice with a ramp of at least 10 ms on the 9th note", () => {
    const { ctx, part } = setup(theremin);
    for (let i = 0; i < MAX_VOICES + 1; i++) part.noteOn(60 + i, 100, 1);
    expect(part.activeCount()).toBe(MAX_VOICES);
    const oldest = ctx.gains[1]!.gain.calls;
    const rel = oldest.find((c) => c.fn === "linearRampToValueAtTime" && c.args[0] === 0);
    expect(rel).toBeDefined();
    expect(rel!.args[1]! - 1).toBeGreaterThanOrEqual(MIN_RELEASE_S);
    expect(oldest.some((c) => c.fn === "setValueAtTime" && c.args[0] !== 0)).toBe(false);
    for (let i = 2; i <= MAX_VOICES + 1; i++) {
      expect(ctx.gains[i]!.gain.calls.some((c) => c.args[0] === 0 && c.fn === "linearRampToValueAtTime")).toBe(false);
    }
  });

  it("releaseAll ramps to 0 within 100 ms and stops every source within 500 ms", () => {
    const { ctx, part } = setup(theremin);
    for (let i = 0; i < 5; i++) part.noteOn(60 + i, 100, 0);
    part.releaseAll(3);
    for (let i = 1; i <= 5; i++) {
      const ramp = ctx.gains[i]!.gain.calls.filter((c) => c.fn === "linearRampToValueAtTime").pop()!;
      expect(ramp.args[0]).toBe(0);
      expect(ramp.args[1]! - 3).toBeLessThanOrEqual(RELEASE_ALL_S + 1e-9);
    }
    expect(ctx.sources).toHaveLength(5);
    for (const s of ctx.sources) {
      expect(s.stops.length).toBeGreaterThan(0);
      expect(Math.min(...s.stops) - 3).toBeLessThanOrEqual(RETIRE_S);
    }
    expect(part.activeCount()).toBe(0);
  });

  it("Sampler with no source plays nothing and says no-phrase", () => {
    const { ctx, part } = setup(sampler, null);
    expect(part.noteOn(60, 100, 0)).toEqual({ ok: false, reason: "no-phrase" });
    expect(ctx.sources).toHaveLength(0);
    expect(part.activeCount()).toBe(0);
  });

  it("all six engines start a note; no patch, or an unknown engine, says engine-unavailable", () => {
    const buf = { length: 44100, duration: 1 } as unknown as AudioBuffer;
    for (const p of [sampler, theremin, musicBox, parlourOrgan, etherPad, uprightBass]) {
      const a = setup(p, buf);
      expect(a.part.noteOn(60, 100, 0)).toEqual({ ok: true });
      expect(a.ctx.sources.length).toBeGreaterThan(0);
    }
    const bad = setup({ ...theremin, engine: "kazoo" } as unknown as Patch);
    expect(bad.part.noteOn(60, 100, 0)).toEqual({ ok: false, reason: "engine-unavailable" });
    expect(bad.ctx.sources).toHaveLength(0);
    const b = setup(null);
    expect(b.part.noteOn(60, 100, 0)).toEqual({ ok: false, reason: "engine-unavailable" });
  });

  it("a Sampler with a source starts its gain at 0 and ramps", () => {
    const buf = { length: 44100, duration: 1 } as unknown as AudioBuffer;
    const { ctx, part } = setup(sampler, buf);
    expect(part.noteOn(60, 127, 0)).toEqual({ ok: true });
    const g = ctx.gains[1]!.gain.calls;
    expect(g[0]).toEqual({ fn: "setValueAtTime", args: [0, 0] });
    expect(g[1]!.fn).toBe("linearRampToValueAtTime");
  });

  it("dispose releases every voice and disconnects the output node", () => {
    vi.useFakeTimers();
    const { ctx, part, out } = setup(theremin);
    part.noteOn(60, 100, 0);
    part.dispose();
    expect(ctx.sources[0]!.stops.length).toBeGreaterThan(0);
    expect(part.noteOn(60, 100, 0)).toEqual({ ok: false, reason: "engine-unavailable" });
    vi.advanceTimersByTime(RETIRE_S * 1000 + 1);
    expect(out.disconnected).toBe(true);
  });

  it.each([
    ["music-box", musicBox],
    ["parlour-organ", parlourOrgan],
    ["ether-pad", etherPad],
    ["upright-bass", uprightBass],
  ] as const)("%s: no step at note start or stop (gain starts at 0, release is a ramp, sources stop after it)", (_n, patch) => {
    const { ctx, part } = setup(patch);
    expect(part.noteOn(48, 127, 1)).toEqual({ ok: true });
    const g = ctx.gains[1]!.gain; // the voice gain is the first node the voice builds after the output
    expect(g.calls[0]).toEqual({ fn: "setValueAtTime", args: [0, 1] });
    expect(g.calls[1]!.fn).toBe("linearRampToValueAtTime");
    expect(g.calls[1]!.args[0]).toBeGreaterThan(0);
    expect(g.calls[1]!.args[1]).toBeGreaterThanOrEqual(1 + 0.003 - 1e-12);

    part.noteOff(48, 2);
    const after = g.calls.slice(2);
    expect(after.some((c) => c.fn === "setValueAtTime" && c.args[0] !== 0)).toBe(false);
    const rel = after.filter((c) => c.fn === "linearRampToValueAtTime").pop()!;
    expect(rel.args[0]).toBe(0);
    expect(rel.args[1]).toBeGreaterThanOrEqual(2 + MIN_RELEASE_S - 1e-12);
    expect(ctx.sources.length).toBeGreaterThan(0);
    for (const s of ctx.sources) {
      expect(s.started).toBe(1);
      // A self-ending voice may also stop earlier, after its decay has reached 0; the last stop
      // is the release's.
      expect(Math.max(...s.stops)).toBeGreaterThan(rel.args[1]!);
    }
  });

  it("music-box wires the modulator through a gain into the carrier frequency; ether-pad wires its LFO into the filter cutoff", () => {
    const box = setup(musicBox);
    box.part.noteOn(60, 100, 0);
    const [carrier, modulator] = box.ctx.sources as [FakeSource, FakeSource];
    expect(modulator.connected).toHaveLength(1);
    expect((modulator.connected[0] as FakeGain).connected).toContain(carrier.frequency);

    const pad = setup(etherPad);
    pad.part.noteOn(60, 100, 0);
    const lfo = pad.ctx.sources[pad.ctx.sources.length - 1]!;
    const depth = lfo.connected[0] as FakeGain;
    expect(depth.gain.value).toBeCloseTo(1200 * 0.5, 6);
    expect(depth.connected[0]).toBeInstanceOf(FakeParam);
  });

  it("makes no network request", () => {
    const buf = { length: 44100, duration: 1 } as unknown as AudioBuffer;
    const a = setup(sampler, buf);
    a.part.noteOn(60, 100, 0);
    a.part.releaseAll(1);
    a.part.dispose();
    const b = setup(sampler, null);
    b.part.noteOn(60, 100, 0);
    const c = setup(musicBox);
    c.part.noteOn(60, 100, 0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
