// The table engine core, driven with a fake Tone module, a fake room and fake voices.
// (An exception to the rule that engine code is not imported by tests: the Tone context
// handling cannot be checked any other way.) tableCore.ts imports no audio library, so this
// file never loads Tone.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { createTableCore, SWAP_LEAD } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { Voice } from "../../../src/app/engine/stretcher";
import type { StemResult } from "../../../src/app/engine/stems";
import type { Track } from "../../../src/app/lib/seance";

// ---- fakes ----

const now = 5;

function fakeBuffer(duration = 4): AudioBuffer {
  return {
    duration,
    sampleRate: 44100,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(16),
  } as unknown as AudioBuffer;
}

function fakeGain() {
  return {
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function fakeContext() {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const ctx = {
    currentTime: now,
    destination: {},
    createGain: vi.fn(fakeGain),
    createBufferSource: vi.fn(() => {
      const s = { buffer: null, onended: null, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    }),
  };
  return { ctx: ctx as unknown as AudioContext, raw: ctx, sources };
}

/** A Tone module that builds one stray context on import and closes it only when asked to. */
function fakeTone(log: string[], native: () => AudioContext) {
  const stray = { closed: false };
  const transport = { bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const setContext = vi.fn((_ctx: AudioContext, disposeOld?: boolean) => {
    log.push("setContext");
    if (disposeOld === true) stray.closed = true;
  });
  const tone = {
    setContext,
    now: () => (native() as unknown as { currentTime: number }).currentTime,
    getTransport: () => {
      log.push("getTransport");
      return transport;
    },
  };
  return { tone, stray, transport, setContext };
}

interface FakeVoice extends Voice {
  kind: "buffer" | "stretch";
  start: Mock<(at: number, offset?: number) => void>;
  stop: Mock<(at?: number) => void>;
  setRate: Mock<(rate: number, at?: number) => void>;
  dispose: Mock<() => void>;
  pos: number;
}

function fakeVoice(kind: "buffer" | "stretch", pos = 0): FakeVoice {
  const v = {
    kind,
    pos,
    start: vi.fn(),
    stop: vi.fn(),
    setRate: vi.fn(),
    dispose: vi.fn(),
    connect: vi.fn(),
    position() {
      return v.pos;
    },
  };
  return v as unknown as FakeVoice;
}

function track(kind: string, tempoBpm: number | null): Track {
  return { kind, label: kind, sources: [{ format: "mp3", url: `/audio/${kind}.mp3`, bytes: 1 }], tempoBpm };
}

interface Rig {
  engine: TableEngine;
  log: string[];
  stray: { closed: boolean };
  transport: ReturnType<typeof fakeTone>["transport"];
  setContext: ReturnType<typeof fakeTone>["setContext"];
  room: { ensure: ReturnType<typeof vi.fn>; resumed: ReturnType<typeof vi.fn> };
  raw: ReturnType<typeof fakeContext>["raw"];
  ctx: AudioContext;
  sources: ReturnType<typeof fakeContext>["sources"];
  bufferVoices: FakeVoice[];
  stretchVoices: FakeVoice[];
  stretchRequests: number[];
  kitBuilt: ReturnType<typeof vi.fn>;
  deps: TableDeps;
}

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

function rig(
  tracks: Track[],
  opts: { stretchFails?: boolean; unavailable?: string[]; tone?: ReturnType<typeof fakeTone> } = {},
): Rig {
  const { ctx, raw, sources } = fakeContext();
  const log: string[] = [];
  const t = opts.tone ?? fakeTone(log, () => ctx);
  const bufferVoices: FakeVoice[] = [];
  const stretchVoices: FakeVoice[] = [];
  const stretchRequests: number[] = [];
  const kitBuilt = vi.fn(() => {
    log.push("kit");
    return { dispose: vi.fn() };
  });
  const room = {
    ensure: vi.fn(() => {
      log.push("ensure");
      return ctx;
    }),
    resumed: vi.fn(() => Promise.resolve()),
  };
  const deps: TableDeps = {
    tone: t.tone,
    room,
    loadStems: vi.fn(async (list, o) => {
      const out: StemResult[] = list.map((tr: Track) =>
        opts.unavailable?.includes(tr.kind) === true
          ? { kind: tr.kind, status: "unavailable" as const }
          : { kind: tr.kind, status: "ready" as const, buffer: fakeBuffer(), format: "mp3" as const },
      );
      out.forEach((r) => o.onSettled?.(r));
      return out;
    }),
    createBufferVoice: () => {
      const v = fakeVoice("buffer");
      bufferVoices.push(v);
      return v;
    },
    createStretchVoice: async (_c, _ch, rate) => {
      stretchRequests.push(rate);
      if (opts.stretchFails === true) throw new Error("worklet failed");
      const v = fakeVoice("stretch");
      stretchVoices.push(v);
      return v;
    },
    createKit: kitBuilt,
    renderSlices: vi.fn(async () => Array.from({ length: 8 }, () => fakeBuffer(0.1))),
    rerenderDebounceMs: 5,
  };
  const engine = createTableCore(deps, { tracks });
  engines.push(engine);
  return {
    engine,
    log,
    stray: t.stray,
    transport: t.transport,
    setContext: t.setContext,
    room,
    raw,
    ctx,
    sources,
    bufferVoices,
    stretchVoices,
    stretchRequests,
    kitBuilt,
    deps,
  };
}

// ---- tests ----

describe("table engine: Tone context", () => {
  it("calls setContext once, with the native context and true, before any Tone node is built", async () => {
    const r = rig([track("voice", 100)]);
    await r.engine.whenLoaded();
    r.engine.prime();
    r.engine.prime();
    await r.engine.play();
    r.engine.playPad(0);

    expect(r.setContext).toHaveBeenCalledTimes(1);
    expect(r.setContext).toHaveBeenCalledWith(r.ctx, true);
    const first = (name: string) => r.log.indexOf(name);
    expect(first("setContext")).toBeGreaterThanOrEqual(0);
    expect(first("setContext")).toBeLessThan(first("getTransport"));
    expect(first("setContext")).toBeLessThan(first("kit"));
  });

  it("closes the stray Tone-owned context, and only because the true flag is passed", async () => {
    const r = rig([track("voice", 100)]);
    expect(r.stray.closed).toBe(false);
    r.engine.prime();
    expect(r.stray.closed).toBe(true);

    // The fake models Tone: without `true` the stray context stays open.
    const log: string[] = [];
    const bare = fakeTone(log, () => r.ctx);
    bare.tone.setContext(r.ctx);
    expect(bare.stray.closed).toBe(false);
  });

  it("does not call setContext again for a second table on the same Tone module and context", () => {
    const first = rig([track("voice", 100)]);
    first.engine.prime();
    const second = rig([track("voice", 100)], { tone: undefined });
    second.engine.prime();
    // Each rig has its own Tone module, so each binds once.
    expect(first.setContext).toHaveBeenCalledTimes(1);
    expect(second.setContext).toHaveBeenCalledTimes(1);

    const shared = rig([track("voice", 100)]);
    const twin = createTableCore({ ...shared.deps }, { tracks: [track("voice", 100)] });
    engines.push(twin);
    shared.engine.prime();
    twin.prime();
    expect(shared.setContext).toHaveBeenCalledTimes(1);
  });
});

describe("table engine: nothing plays unprompted (requirement 3.9)", () => {
  it("makes no context, no transport start and no voice until play() or playPad()", async () => {
    const r = rig([track("voice", 100), track("band", null)]);
    await r.engine.whenLoaded();
    expect(r.room.ensure).not.toHaveBeenCalled();

    r.engine.prime();
    r.engine.setTempo(120);
    r.engine.setMix({ solo: ["voice"], mute: [] });
    await r.engine.lockTrack("voice");

    expect(r.transport.start).not.toHaveBeenCalled();
    expect(r.bufferVoices).toHaveLength(0);
    expect(r.stretchVoices).toHaveLength(0);
    expect(r.raw.createBufferSource).not.toHaveBeenCalled();
    expect(r.engine.playPad(0)).toBe(false); // no phrase yet, so no sound
    expect(r.raw.createBufferSource).not.toHaveBeenCalled();
    expect(r.engine.getState().playing).toBe(false);
  });

  it("starts the transport and every voice from one shared time on play()", async () => {
    const r = rig([track("voice", 100), track("band", null)]);
    await r.engine.whenLoaded();
    await r.engine.play();

    expect(r.transport.start).toHaveBeenCalledTimes(1);
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    expect(at).toBeCloseTo(now + 0.1, 9);
    expect(r.bufferVoices).toHaveLength(2);
    for (const v of r.bufferVoices) expect(v.start).toHaveBeenCalledWith(at, 0);
    expect(r.engine.getState().playing).toBe(true);
  });
});

describe("table engine: tempo and lock while playing", () => {
  it("a tempo change sets Transport.bpm and each locked stretch voice's rate, with no restart", async () => {
    const r = rig([track("voice", 100), track("band", 100)]);
    await r.engine.whenLoaded();
    await r.engine.lockTrack("voice"); // 100 BPM stem at the default 90: rate 0.9
    await r.engine.play();
    expect(r.stretchRequests).toEqual([0.9]);
    expect(r.stretchVoices).toHaveLength(1);
    const stretch = r.stretchVoices[0] as FakeVoice;
    expect(r.transport.bpm.value).toBe(90);

    r.engine.setTempo(120);

    expect(r.transport.bpm.value).toBe(120);
    expect(stretch.setRate).toHaveBeenCalledTimes(1);
    const [rate, when] = stretch.setRate.mock.calls[0] as [number, number];
    expect(rate).toBeCloseTo(1.2, 9);
    expect(when).toBeGreaterThan(now);
    // No restart: nothing started or stopped again.
    expect(stretch.start).toHaveBeenCalledTimes(1);
    expect(stretch.stop).not.toHaveBeenCalled();
    expect(r.transport.start).toHaveBeenCalledTimes(1);
    expect(r.transport.stop).not.toHaveBeenCalled();
    // The unlocked Track plays at its own speed and is not asked to change.
    expect((r.bufferVoices[0] as FakeVoice).setRate).not.toHaveBeenCalled();
    expect(r.engine.getState().tracks[0]?.lock?.rate).toBeCloseTo(1.2, 9);
  });

  it("lock and unlock while playing swap the voice at its current position", async () => {
    const r = rig([track("band", 100)]);
    await r.engine.whenLoaded();
    await r.engine.play();
    const original = r.bufferVoices[0] as FakeVoice;
    original.pos = 12.5;

    await r.engine.lockTrack("band");

    const stretch = r.stretchVoices[0] as FakeVoice;
    expect(original.stop).toHaveBeenCalledWith(now + SWAP_LEAD);
    expect(stretch.start).toHaveBeenCalledTimes(1);
    const [at, offset] = stretch.start.mock.calls[0] as [number, number];
    expect(at).toBeCloseTo(now + SWAP_LEAD, 9);
    expect(offset).toBeCloseTo(12.5 + SWAP_LEAD, 9);
    expect(r.engine.getState().tracks[0]?.locked).toBe(true);

    stretch.pos = 20;
    await r.engine.unlockTrack("band");

    const back = r.bufferVoices[1] as FakeVoice;
    expect(stretch.stop).toHaveBeenCalledWith(now + SWAP_LEAD);
    const [, backOffset] = back.start.mock.calls[0] as [number, number];
    expect(backOffset).toBeGreaterThanOrEqual(20);
    expect(backOffset).toBeLessThan(20.1);
    expect(r.engine.getState().tracks[0]?.locked).toBe(false);
  });
});

describe("table engine: stretch failure", () => {
  it("falls back to a BufferVoice and reports stretchFailed", async () => {
    const r = rig([track("voice", 100)], { stretchFails: true });
    await r.engine.whenLoaded();
    await r.engine.lockTrack("voice");
    await r.engine.play();

    expect(r.stretchRequests).toHaveLength(1);
    expect(r.stretchVoices).toHaveLength(0);
    expect(r.bufferVoices).toHaveLength(1);
    expect((r.bufferVoices[0] as FakeVoice).start).toHaveBeenCalled();
    const t = r.engine.getState().tracks[0];
    expect(t?.stretchFailed).toBe(true);
    expect(t?.locked).toBe(false);
    expect(r.engine.getState().playing).toBe(true);
  });

  it("falls back when the lock is asked for while playing", async () => {
    const r = rig([track("voice", 100)], { stretchFails: true });
    await r.engine.whenLoaded();
    await r.engine.play();
    await r.engine.lockTrack("voice");

    expect(r.engine.getState().tracks[0]?.stretchFailed).toBe(true);
    expect(r.bufferVoices).toHaveLength(2);
    expect((r.bufferVoices[1] as FakeVoice).start).toHaveBeenCalled();
  });
});

describe("table engine: mix and pads", () => {
  it("sets each Track's gain target from the mix, ignoring unavailable Tracks", async () => {
    const r = rig([track("voice", null), track("band", null)], { unavailable: ["voice"] });
    await r.engine.whenLoaded();
    r.engine.prime();
    // The unavailable voice is soloed, but it cannot play, so it must not silence the band.
    r.engine.setMix({ solo: ["voice"], mute: [] });
    expect(r.engine.getState().tracks.map((t) => t.audible)).toEqual([true, true]);
    r.engine.setMix({ solo: [], mute: ["band"] });
    expect(r.engine.getState().tracks[1]?.audible).toBe(false);
  });

  it("stops pad sources still sounding when the phrase is replaced", async () => {
    const r = rig([track("voice", null)]);
    await r.engine.whenLoaded();
    expect(await r.engine.setPhrase({ kind: "voice", start: 0, end: 1 })).toBe("ok");
    expect(r.engine.getState().padsReady).toBe(true);
    expect(r.engine.playPad(0)).toBe(true);
    expect(r.engine.playPad(1)).toBe(true); // polyphonic
    expect(r.sources).toHaveLength(2);

    await r.engine.setPhrase({ kind: "voice", start: 1, end: 2 });
    for (const s of r.sources) expect(s.stop).toHaveBeenCalled();
  });

  it("rejects a phrase under 80 ms and changes nothing", async () => {
    const r = rig([track("voice", null)]);
    await r.engine.whenLoaded();
    expect(await r.engine.setPhrase({ kind: "voice", start: 0, end: 0.05 })).toBe("too-short");
    expect(r.engine.getState().phrase).toBeNull();
  });
});
