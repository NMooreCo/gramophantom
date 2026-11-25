// Bounce tests: the real bounce() with a fake OfflineAudioContext and fake voices.
import { describe, expect, it } from "vitest";
import { bounce, bounceLimit, formatLength } from "../../../src/app/engine/bounce";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../../src/app/engine/bounce";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { Scene } from "../../../src/app/audio/sceneModel";

const SR = 48000;

function node(): Record<string, unknown> {
  const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
  return { gain: param, connect() {}, disconnect() {}, start() {}, stop() {} };
}

interface Fake {
  deps: BounceDeps;
  contexts: number;
  buffersAsked: AudioBuffer[];
  drumHits: number;
}

function fakeBuffer(seconds = 2): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * SR)).fill(0.1);
  return {
    numberOfChannels: 1,
    sampleRate: SR,
    length: data.length,
    duration: seconds,
    getChannelData: () => data,
  } as unknown as AudioBuffer;
}

function makeFake(opts: { renderError?: boolean; peak?: number; tiny?: boolean } = {}): Fake {
  const fake: Fake = { deps: null as unknown as BounceDeps, contexts: 0, buffersAsked: [], drumHits: 0 };
  fake.deps = {
    createContext(length: number, sampleRate: number): OfflineContextLike {
      fake.contexts++;
      const ctx = {
        sampleRate,
        destination: node(),
        currentTime: 0,
        createGain: node,
        createBufferSource: node,
        createBuffer: (ch: number, len: number) => ({
          numberOfChannels: ch, length: len, sampleRate, duration: len / sampleRate,
          getChannelData: () => new Float32Array(len), copyToChannel() {},
        }),
        suspend: () => Promise.resolve(),
        resume: () => Promise.resolve(),
        async startRendering() {
          await new Promise((r) => setTimeout(r, 0));
          if (opts.renderError === true) throw new Error("render broke");
          const data = new Float32Array(opts.tiny === true ? 16 : length).fill(opts.peak ?? 0.2);
          return { getChannelData: () => data } as unknown as AudioBuffer;
        },
      };
      return ctx as unknown as OfflineContextLike;
    },
    createBufferVoice: (_ctx, buffer) => {
      fake.buffersAsked.push(buffer);
      return { start() {}, stop() {}, setRate() {}, position: () => 0, connect() {}, dispose() {} };
    },
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async () => [],
    createSynthPart: () => ({
      noteOn: () => ({ ok: true }), noteOff() {}, releaseAll() {}, setVolume() {}, activeCount: () => 0, dispose() {},
    }),
    createOfflineDrumKit: () => ({
      hit() { fake.drumHits++; }, scheduleBar() {}, setLevel() {}, dispose() {},
    }),
    createMasterChain: () => ({
      input: node(), output: node(), compressor: node(), gain: node(), dispose() {},
    }) as never,
  };
  return fake;
}

function drumScene(): Scene {
  const s = emptyScene("A");
  const pattern = s.pattern.map((row) => [...row]);
  pattern[0]![0] = true;
  return { ...s, pattern };
}

function inputFor(scenes: Scene[], bars: number[], extra: Partial<BounceInput> = {}): BounceInput {
  return {
    target: { kind: "song" },
    song: bars.map((b, i) => ({ sceneIndex: i, bars: b })),
    scenes,
    tempo: 120,
    key: null,
    resolvePatch: () => null,
    stems: new Map(),
    laneRates: new Map(),
    credits: {
      title: "Some Title", artist: "Some Artist", date: "1925",
      players: ["A. Player", "B. Player"],
      archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
    },
    ...extra,
  };
}

const hooks = () => {
  const seen: number[] = [];
  return { seen, hooks: { onProgress: (p: number) => seen.push(p) } };
};

describe("bounce limits and length", () => {
  it("formats m:ss and states the limit", () => {
    expect(formatLength(75)).toBe("1:15");
    expect(bounceLimit(600).ok).toBe(true);
    const over = bounceLimit(640);
    expect(over.ok).toBe(false);
    expect(over.message).toContain("10:40");
    expect(over.message).toContain("10:00");
  });
});

describe("bounce refusals", () => {
  it("refuses a song over 10:00 before creating a context", async () => {
    const f = makeFake();
    const r = await bounce(inputFor([drumScene(), drumScene()], [160, 160]), f.deps, hooks().hooks);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("too-long");
      expect(r.message).toContain("10:00");
    }
    expect(f.contexts).toBe(0);
  });

  it("refuses an empty song before creating a context", async () => {
    const f = makeFake();
    const none = await bounce(inputFor([], []), f.deps, hooks().hooks);
    const blank = await bounce(inputFor([emptyScene("A")], [2]), f.deps, hooks().hooks);
    for (const r of [none, blank]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("empty");
    }
    expect(f.contexts).toBe(0);
  });
});

describe("bounce rendering", () => {
  it("never asks for original or withheld lanes", async () => {
    const f = makeFake();
    const voice = fakeBuffer();
    const original = fakeBuffer(3);
    const scene: Scene = {
      ...emptyScene("A"),
      lanes: {
        voice: { mute: false, solo: false, locked: false },
        original: { mute: false, solo: false, locked: false },
        band: { mute: false, solo: false, locked: false },
      },
    };
    const stems = new Map<string, AudioBuffer>([["voice", voice], ["original", original]]);
    const r = await bounce(inputFor([scene], [1], { stems }), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    expect(f.buffersAsked).toEqual([voice]);
  });

  it("sets synth part volume as volume / 100, and 0 for a muted part", async () => {
    const f = makeFake();
    const volumes: number[] = [];
    f.deps = {
      ...f.deps,
      createSynthPart: () => ({
        noteOn: () => ({ ok: true }), noteOff() {}, releaseAll() {},
        setVolume: (v: number) => { volumes.push(v); },
        activeCount: () => 0, dispose() {},
      }),
    };
    const base = { patchId: "p", snapMode: "scale" as const, bars: 1 as const, notes: [] };
    const scene: Scene = {
      ...drumScene(),
      parts: [
        { ...base, volume: 40, mute: false },
        { ...base, volume: 80, mute: true },
      ],
    };
    const r = await bounce(inputFor([scene], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    expect(volumes).toEqual([0.4, 0]);
  });

  it("reports whole percents up to 100", async () => {
    const f = makeFake();
    const h = hooks();
    const r = await bounce(inputFor([drumScene()], [2]), f.deps, h.hooks);
    expect(r.ok).toBe(true);
    expect(f.drumHits).toBeGreaterThan(0);
    expect(h.seen.at(-1)).toBe(100);
    expect(h.seen.every((p) => Number.isInteger(p) && p >= 0 && p <= 100)).toBe(true);
    expect([...h.seen].sort((a, b) => a - b)).toEqual(h.seen);
    expect(h.seen.length).toBeGreaterThan(2);
  });

  it("returns cancelled with no wav when aborted", async () => {
    const f = makeFake();
    const ac = new AbortController();
    const r = await bounce(inputFor([drumScene()], [2]), f.deps, {
      onProgress: (p) => { if (p > 0) ac.abort(); },
      signal: ac.signal,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("cancelled");
    expect("wav" in r).toBe(false);
  });

  it("returns failed when the render throws", async () => {
    const f = makeFake({ renderError: true });
    const r = await bounce(inputFor([drumScene()], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("failed");
      expect(r.message.length).toBeGreaterThan(0);
    }
  });

  it("writes a 48000 Hz 24-bit WAV carrying the archive credit and players", async () => {
    const f = makeFake({ peak: 0.5 });
    const r = await bounce(inputFor([drumScene()], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const view = new DataView(r.wav.buffer, r.wav.byteOffset, r.wav.byteLength);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);
    const text = new TextDecoder("latin1").decode(r.wav);
    expect(text).toContain("ICMT");
    expect(text).toContain("UCSB DAHR");
    expect(text).toContain("Players: A. Player, B. Player");
  });

  it("attenuates a hot render to at most -1 dBFS", async () => {
    const f = makeFake({ peak: 1 });
    const r = await bounce(inputFor([drumScene()], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.gainDb).toBeLessThan(0);
  });
});

describe("bounce refusals and cancel (10.13)", () => {
  it("refuses a silent Scene target as empty before creating a context", async () => {
    const f = makeFake();
    const r = await bounce(inputFor([emptyScene("A")], [2], { target: { kind: "scene", sceneIndex: 0 } }), f.deps, hooks().hooks);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("empty");
    expect(f.contexts).toBe(0);
  });

  it("accepts a song of exactly 600 s and refuses 600.5 s", async () => {
    // 300 bars of 4 beats at 120 BPM is 600 s.
    const ok = makeFake({ tiny: true });
    const at = await bounce(inputFor([drumScene()], [300]), ok.deps, hooks().hooks);
    expect(at.ok).toBe(true);
    if (at.ok) expect(at.seconds).toBeCloseTo(600, 6);

    const over = makeFake({ tiny: true });
    const tempo = (300 * 240) / 600.5;
    const r = await bounce(inputFor([drumScene()], [300], { tempo }), over.deps, hooks().hooks);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("too-long");
    expect(over.contexts).toBe(0);
  });

  it("resolves cancelled with no file when aborted before start", async () => {
    const f = makeFake();
    const ac = new AbortController();
    ac.abort();
    const r = await bounce(inputFor([drumScene()], [2]), f.deps, { onProgress: () => undefined, signal: ac.signal });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("cancelled");
    expect("wav" in r).toBe(false);
    expect(f.contexts).toBe(0);
  });

  it("ships nothing when the render fails", async () => {
    const f = makeFake({ renderError: true });
    const r = await bounce(inputFor([drumScene()], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(false);
    expect("wav" in r).toBe(false);
  });

  it("requests only stem kinds in the provided map", async () => {
    const f = makeFake();
    const band = fakeBuffer();
    const scene: Scene = {
      ...emptyScene("A"),
      lanes: {
        voice: { mute: false, solo: false, locked: false },
        band: { mute: false, solo: false, locked: false },
        original: { mute: false, solo: false, locked: false },
      },
    };
    const r = await bounce(inputFor([scene], [1], { stems: new Map([["band", band]]) }), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    expect(f.buffersAsked).toEqual([band]);
  });

  it("holds the archive credit text and its link in ICMT", async () => {
    const f = makeFake({ peak: 0.5 });
    const r = await bounce(inputFor([drumScene()], [1]), f.deps, hooks().hooks);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const text = new TextDecoder("latin1").decode(r.wav);
    const i = text.indexOf("ICMT");
    expect(i).toBeGreaterThan(-1);
    const chunk = text.slice(i, i + 200);
    expect(chunk).toContain("UCSB DAHR");
    expect(chunk).toContain("https://adp.library.ucsb.edu/");
  });
});