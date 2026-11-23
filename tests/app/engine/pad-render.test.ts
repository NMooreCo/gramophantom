// Pad render test (shop-redesign R5.19, R5.21).
//
// Runs in the `node` project, which has no browser. The code under test is the real one:
// `renderSliceData` and `toAudioBuffers` from stretcher.ts, and the real `createTableCore`
// silent-render guard in tableCore.ts. Rate 1 is plain typed-array work and needs nothing
// faked. At a lock rate the real renderer builds an OfflineAudioContext and a Signalsmith node,
// so this file stands in for just those two: a minimal OfflineAudioContext, and a stretch node
// that passes the loaded window straight through (or renders zeros, to model the old bug).
// Everything after that (frameRanges, cutSlices, the guard, the fallback) is the real code.
// The phrase is the eight-tone phrase from scripts/make-fixture-stems.ts, rebuilt here because
// tests do not import from scripts/.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({ mode: "passthrough" as "passthrough" | "zeros" }));

vi.mock("signalsmith-stretch", () => ({
  default: async (ctx: { destination: { source: unknown } }) => {
    let loaded: Float32Array[] = [];
    let rate = 1;
    const node = {
      addBuffers: async (channels: Float32Array[]) => {
        loaded = channels;
        return channels[0]?.length ?? 0;
      },
      connect: (dest: { source: unknown }) => {
        dest.source = node;
      },
      disconnect: () => undefined,
      schedule: async (p: { rate?: number }) => {
        rate = p.rate ?? rate;
      },
      render(length: number): Float32Array[] {
        return loaded.map((ch) => {
          const out = new Float32Array(length);
          if (sim.mode === "zeros") return out;
          for (let i = 0; i < length; i++) out[i] = ch[Math.round(i * rate)] ?? 0;
          return out;
        });
      },
    };
    void ctx;
    return node;
  },
}));

import { peakOf } from "../../../src/app/audio/level";
import { sliceSelection } from "../../../src/app/audio/chop";
import { renderSliceData, toAudioBuffers } from "../../../src/app/engine/stretcher";
import type { RenderSlicesInput } from "../../../src/app/engine/stretcher";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { Track } from "../../../src/app/lib/seance";

// ---- stand-ins for the two browser-only pieces ----

class StandInOfflineContext {
  readonly destination: { source: { render(length: number): Float32Array[] } | null } = { source: null };
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {}
  async startRendering() {
    const data = this.destination.source?.render(this.length) ?? [];
    return {
      numberOfChannels: this.numberOfChannels,
      getChannelData: (c: number) => data[c] ?? new Float32Array(this.length),
    };
  }
}

function standInBufferContext(): BaseAudioContext {
  return {
    createBuffer(channels: number, length: number, sampleRate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (c: number) => data[c] as Float32Array,
        copyToChannel: (src: Float32Array, c: number) => (data[c] as Float32Array).set(src),
      };
    },
  } as unknown as BaseAudioContext;
}

beforeEach(() => {
  sim.mode = "passthrough";
  (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = StandInOfflineContext;
});
afterEach(() => {
  delete (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext;
});

// ---- source and helpers ----

const SAMPLE_RATE = 44100;
const TONES_HZ = [262, 294, 330, 349, 392, 440, 494, 523];
const AUDIBLE = 0.001;
const LOCK_RATE = 0.9;

/** Eight 0.5 s tones with short fades, as in scripts/make-fixture-stems.ts. Stereo. */
function eightTonePhrase(): Float32Array[] {
  const each = Math.round(0.5 * SAMPLE_RATE);
  const fade = Math.round(0.01 * SAMPLE_RATE);
  const mono = new Float32Array(each * TONES_HZ.length);
  TONES_HZ.forEach((hz, n) => {
    for (let i = 0; i < each; i++) {
      const edge = Math.min(1, i / fade, (each - 1 - i) / fade);
      mono[n * each + i] = 0.5 * edge * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE);
    }
  });
  return [mono, mono.slice()];
}

function inputFor(channels: Float32Array[], rate: number): RenderSlicesInput {
  const end = (channels[0]?.length ?? 0) / SAMPLE_RATE;
  return {
    channels,
    sampleRate: SAMPLE_RATE,
    slices: sliceSelection({ start: 0, end }),
    phraseStart: 0,
    phraseEnd: end,
    rate,
  };
}

/** Peak of each slice over its channels, using the app's own peakOf. */
function slicePeaks(data: Float32Array[][]): number[] {
  return data.map((chs) => Math.max(0, ...chs.map((ch) => peakOf(ch))));
}

/** Throws unless every one of the 8 slices has a peak above 0.001. */
function assertAllAudible(data: Float32Array[][]): void {
  if (data.length !== 8) throw new Error(`expected 8 slices, got ${data.length}`);
  slicePeaks(data).forEach((p, i) => {
    if (!(p > AUDIBLE)) throw new Error(`slice ${i} is silent (peak ${p})`);
  });
}

// ---- tests ----

describe("pad slices through the real renderer", () => {
  it.each([
    ["rate 1", 1],
    ["a lock rate below 1", LOCK_RATE],
    ["a lock rate above 1", 1.25],
  ])("all 8 slices of the eight-tone phrase are audible at %s", async (_name, rate) => {
    const { data } = await renderSliceData(inputFor(eightTonePhrase(), rate));
    expect(data).toHaveLength(8);
    for (const p of slicePeaks(data)) expect(p).toBeGreaterThan(AUDIBLE);
    expect(() => assertAllAudible(data)).not.toThrow();
  });

  it("the assertion helper rejects an all-zero render", async () => {
    sim.mode = "zeros";
    const { data } = await renderSliceData(inputFor(eightTonePhrase(), LOCK_RATE));
    expect(slicePeaks(data).every((p) => p === 0)).toBe(true);
    expect(() => assertAllAudible(data)).toThrow(/silent/);
  });

  it("the assertion helper rejects a render with one silent slice", async () => {
    const { data } = await renderSliceData(inputFor(eightTonePhrase(), 1));
    (data[3] as Float32Array[]).forEach((ch) => ch.fill(0));
    expect(() => assertAllAudible(data)).toThrow(/slice 3/);
  });
});

// ---- the silent-render guard in the engine ----

const noop = () => undefined;

function engineWith(channels: Float32Array[], rates: number[]): TableEngine {
  const length = channels[0]?.length ?? 0;
  const stem = {
    duration: length / SAMPLE_RATE,
    sampleRate: SAMPLE_RATE,
    length,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c] as Float32Array,
  } as unknown as AudioBuffer;
  const gain = () => ({
    gain: { value: 1, setValueAtTime: noop, linearRampToValueAtTime: noop, setTargetAtTime: noop },
    connect: noop,
    disconnect: noop,
  });
  const ctx = { currentTime: 1, destination: {}, createGain: gain } as unknown as AudioContext;
  const voice = () => ({ start: noop, stop: noop, setRate: noop, dispose: noop, connect: noop, position: () => 0 });
  const tone = {
    setContext: noop,
    now: () => 1,
    getTransport: () => ({ bpm: { value: 0 }, start: noop, stop: noop }),
  };
  const bufferCtx = standInBufferContext();
  const deps = {
    tone,
    room: { ensure: () => ctx, resumed: async () => undefined },
    loadStems: async (list: readonly Track[], o: { onSettled?: (r: unknown) => void }) => {
      const out = list.map((t) => ({ kind: t.kind, status: "ready" as const, buffer: stem, format: "mp3" as const }));
      out.forEach((r) => o.onSettled?.(r));
      return out;
    },
    createBufferVoice: voice,
    createStretchVoice: async () => voice(),
    createKit: () => ({ dispose: noop }),
    renderSlices: async (_c: AudioContext, input: RenderSlicesInput) => {
      rates.push(input.rate);
      return toAudioBuffers(bufferCtx, await renderSliceData(input));
    },
    rerenderDebounceMs: 5,
  } as unknown as TableDeps;
  const track: Track = {
    kind: "voice",
    label: "voice",
    sources: [{ format: "mp3", url: "/audio/voice.mp3", bytes: 1 }],
    tempoBpm: 100,
  };
  return createTableCore(deps, { tracks: [track] });
}

describe("silent-render guard", () => {
  it("a locked lane whose stretched render comes back silent falls back to rate 1 and the pads sound", async () => {
    sim.mode = "zeros"; // the stretch path renders silence
    const rates: number[] = [];
    const engine = engineWith(eightTonePhrase(), rates);
    await engine.whenLoaded();
    await engine.lockTrack("voice"); // 100 BPM stem at the default 90: rate 0.9
    expect(await engine.setPhrase({ kind: "voice", start: 0, end: 4 })).toBe("ok");
    expect(rates).toEqual([LOCK_RATE, 1]);
    expect(engine.getState().padsReady).toBe(true);
    engine.dispose();
  });

  it("a silent source does not trigger the fallback (there is nothing to recover)", async () => {
    const rates: number[] = [];
    const silent = [new Float32Array(4 * SAMPLE_RATE), new Float32Array(4 * SAMPLE_RATE)];
    const engine = engineWith(silent, rates);
    await engine.whenLoaded();
    await engine.lockTrack("voice");
    expect(await engine.setPhrase({ kind: "voice", start: 0, end: 4 })).toBe("ok");
    expect(rates).toEqual([LOCK_RATE]);
    engine.dispose();
  });

  it("a healthy stretched render is kept at the lock rate", async () => {
    const rates: number[] = [];
    const engine = engineWith(eightTonePhrase(), rates);
    await engine.whenLoaded();
    await engine.lockTrack("voice");
    expect(await engine.setPhrase({ kind: "voice", start: 0, end: 4 })).toBe("ok");
    expect(rates).toEqual([LOCK_RATE]);
    engine.dispose();
  });
});
