// The table engine core, driven with a fake Tone module, a fake room and fake voices.
// (An exception to the rule that engine code is not imported by tests: the Tone context
// handling cannot be checked any other way.) tableCore.ts imports no audio library, so this
// file never loads Tone.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import {
  createTableCore,
  GAIN_TIME_CONSTANT,
  LOOK_AHEAD,
  MASTER_TIME_CONSTANT,
  SCHEDULER_INTERVAL_MS,
  SWAP_LEAD,
} from "../../../src/app/engine/tableCore";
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
    expect(r.engine.playPad(0)).toEqual({ ok: false, reason: "unavailable" }); // no phrase yet, so no sound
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
    expect(r.engine.playPad(0)).toEqual({ ok: true });
    expect(r.engine.playPad(1)).toEqual({ ok: true }); // polyphonic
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

// ---- shop redesign: loop, end of track, volumes, pad reasons, reference lane ----

/** The gain nodes prime() makes, in order: master, out, then gain and vol for each Track. */
function gains(r: Rig) {
  const made = r.raw.createGain.mock.results.map((x) => x.value as ReturnType<typeof fakeGain>);
  return { master: made[0], out: made[1], lanes: (i: number) => ({ gain: made[2 + 2 * i], vol: made[3 + 2 * i] }) };
}

describe("table engine: loop and end of track (requirements 4.7, 4.9, 4.10)", () => {
  it("schedules every loop restart at the boundary exactly, never earlier, and only inside the look-ahead", async () => {
    vi.useFakeTimers();
    try {
      const r = rig([track("voice", null), track("band", null)]);
      await r.engine.whenLoaded();
      r.engine.setLoop(true);
      await r.engine.play();
      const at = r.transport.start.mock.calls[0]?.[0] as number;
      const voice = r.bufferVoices[0] as FakeVoice;
      const band = r.bufferVoices[1] as FakeVoice;
      expect(voice.start).toHaveBeenCalledTimes(1);

      // 4 s stem at 90 BPM: 2 bars, 240 * 2 / 90 seconds.
      const period = (2 * 240) / 90;

      // Far from the first boundary: no restart.
      r.raw.currentTime = at + 1;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(voice.start).toHaveBeenCalledTimes(1);

      // Inside the look-ahead of the first boundary: one restart, at the boundary, from 0.
      r.raw.currentTime = at + period - LOOK_AHEAD / 2;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(voice.start).toHaveBeenCalledTimes(2);
      expect(band.start).toHaveBeenCalledTimes(2);
      const first = voice.start.mock.calls[1] as [number, number];
      expect(first[0]).toBeCloseTo(at + period, 9);
      expect(first[1]).toBe(0);
      expect(band.start.mock.calls[1]?.[0]).toBe(first[0]);
      expect(r.transport.stop).toHaveBeenCalledWith(first[0]);

      // The same boundary is not scheduled twice.
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(voice.start).toHaveBeenCalledTimes(2);

      // The next one is exactly one period later.
      r.raw.currentTime = at + 2 * period - LOOK_AHEAD / 2;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(voice.start).toHaveBeenCalledTimes(3);
      expect(voice.start.mock.calls[2]?.[0]).toBeCloseTo(at + 2 * period, 9);
      expect(r.engine.getState().playing).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops at the end of the longest stem with loop off and rests at 0", async () => {
    vi.useFakeTimers();
    try {
      const r = rig([track("voice", null), track("band", null)]);
      await r.engine.whenLoaded();
      await r.engine.play();
      const at = r.transport.start.mock.calls[0]?.[0] as number;

      r.raw.currentTime = at + 3.9;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(r.engine.getState().playing).toBe(true);

      r.raw.currentTime = at + 4.05;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(r.engine.getState().playing).toBe(false);
      expect(r.engine.position()).toBe(0);
      expect(r.transport.stop).toHaveBeenCalled();
      for (const v of r.bufferVoices) expect(v.stop).toHaveBeenCalled();

      // The scheduler is off: no restart happens afterwards.
      const starts = (r.bufferVoices[0] as FakeVoice).start.mock.calls.length;
      r.raw.currentTime = at + 100;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS * 4);
      expect((r.bufferVoices[0] as FakeVoice).start.mock.calls.length).toBe(starts);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not stop at the end of the track when loop is on", async () => {
    vi.useFakeTimers();
    try {
      const r = rig([track("voice", null)]);
      await r.engine.whenLoaded();
      r.engine.setLoop(true);
      await r.engine.play();
      const at = r.transport.start.mock.calls[0]?.[0] as number;
      r.raw.currentTime = at + 4.05; // past the 4 s stem, inside the 5.33 s loop
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
      expect(r.engine.getState().playing).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("table engine: volumes (requirements 4.11, 4.16)", () => {
  it("master volume eases the master stage and leaves every lane volume alone", async () => {
    const r = rig([track("voice", null), track("band", null)]);
    await r.engine.whenLoaded();
    r.engine.prime();
    const g = gains(r);

    r.engine.setLaneVolume("voice", 0.3);
    const laneCalls = g.lanes(0).vol?.gain.setTargetAtTime.mock.calls.length;
    expect(laneCalls).toBe(1);
    expect(g.lanes(0).vol?.gain.setTargetAtTime).toHaveBeenCalledWith(0.3, now, GAIN_TIME_CONSTANT);

    r.engine.setMasterVolume(0.5);
    expect(g.out?.gain.setTargetAtTime).toHaveBeenCalledWith(0.5, now, MASTER_TIME_CONSTANT);
    expect(g.lanes(0).vol?.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
    expect(g.lanes(1).vol?.gain.setTargetAtTime).not.toHaveBeenCalled();
    expect(g.lanes(1).vol?.gain.value).toBe(1);

    // And the other way round: a lane volume never touches the master stage.
    r.engine.setLaneVolume("band", 0.8);
    expect(g.out?.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
  });

  it("clamps volumes to 0..1 and ignores a value that is not a number", async () => {
    const r = rig([track("voice", null)]);
    r.engine.prime();
    const g = gains(r);
    r.engine.setMasterVolume(2);
    r.engine.setMasterVolume(Number.NaN);
    expect(g.out?.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
    expect(g.out?.gain.setTargetAtTime.mock.calls[0]?.[0]).toBe(1);
    r.engine.setLaneVolume("voice", -1);
    expect(g.lanes(0).vol?.gain.setTargetAtTime.mock.calls[0]?.[0]).toBe(0);
  });

  it("a master volume set before the context exists is applied when it is made", async () => {
    const r = rig([track("voice", null)]);
    r.engine.setMasterVolume(0.25);
    r.engine.prime();
    expect(gains(r).out?.gain.value).toBe(0.25);
  });
});

describe("table engine: playPad reasons (requirements 5.22)", () => {
  it("answers unavailable with no phrase, rendering while the pads are cut, then ok", async () => {
    const r = rig([track("voice", null)]);
    await r.engine.whenLoaded();
    expect(r.engine.playPad(0)).toEqual({ ok: false, reason: "unavailable" });

    let release: (b: AudioBuffer[]) => void = () => undefined;
    (r.deps.renderSlices as Mock).mockImplementationOnce(
      () => new Promise<AudioBuffer[]>((resolve) => (release = resolve)),
    );
    const pending = r.engine.setPhrase({ kind: "voice", start: 0, end: 1 });
    expect(r.engine.playPad(3)).toEqual({ ok: false, reason: "rendering" });
    expect(r.sources).toHaveLength(0);

    release(Array.from({ length: 8 }, () => fakeBuffer(0.1)));
    expect(await pending).toBe("ok");
    expect(r.engine.playPad(3)).toEqual({ ok: true });
    expect(r.sources).toHaveLength(1);
  });

  it("answers unavailable for a pad that does not exist and after dispose", async () => {
    const r = rig([track("voice", null)]);
    await r.engine.whenLoaded();
    await r.engine.setPhrase({ kind: "voice", start: 0, end: 1 });
    expect(r.engine.playPad(8)).toEqual({ ok: false, reason: "unavailable" });
    r.engine.dispose();
    expect(r.engine.playPad(0)).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("table engine: the reference lane in solo and mute (requirements 4.19, 4.20, 4.21)", () => {
  const lanes = () => [track("voice", null), track("band", null), track("original", null)];
  const audible = (r: Rig) => Object.fromEntries(r.engine.getState().tracks.map((t) => [t.kind, t.audible]));

  it("starts with the original muted and everything else heard", async () => {
    const r = rig(lanes());
    await r.engine.whenLoaded();
    expect(audible(r)).toEqual({ voice: true, band: true, original: false });
  });

  it("soloing the reference lane silences the stems", async () => {
    const r = rig(lanes());
    await r.engine.whenLoaded();
    r.engine.setMix({ solo: ["original"], mute: [] });
    expect(audible(r)).toEqual({ voice: false, band: false, original: true });
  });

  it("soloing a stem silences the reference lane even when it is not muted", async () => {
    const r = rig(lanes());
    await r.engine.whenLoaded();
    r.engine.setMix({ solo: ["voice"], mute: [] });
    expect(audible(r)).toEqual({ voice: true, band: false, original: false });
  });

  it("muting the reference lane keeps it silent when it is also soloed", async () => {
    const r = rig(lanes());
    await r.engine.whenLoaded();
    r.engine.setMix({ solo: ["original"], mute: ["original"] });
    expect(audible(r)).toEqual({ voice: false, band: false, original: false });
  });

  it("an unavailable reference lane that is soloed does not silence the stems", async () => {
    const r = rig(lanes(), { unavailable: ["original"] });
    await r.engine.whenLoaded();
    r.engine.setMix({ solo: ["original"], mute: [] });
    expect(audible(r)).toEqual({ voice: true, band: true, original: true });
  });
});
