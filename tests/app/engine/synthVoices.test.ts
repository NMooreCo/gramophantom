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
  name: "Unbuilt",
  engine: "music-box",
  schemaVersion: 1,
  params: { fmRatio: 2, fmDepthPct: 10, decayMs: 500, tuneToRecord: 0 },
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

  it("an unbuilt engine, or no patch, says engine-unavailable", () => {
    const a = setup(musicBox);
    expect(a.part.noteOn(60, 100, 0)).toEqual({ ok: false, reason: "engine-unavailable" });
    expect(a.ctx.sources).toHaveLength(0);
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
