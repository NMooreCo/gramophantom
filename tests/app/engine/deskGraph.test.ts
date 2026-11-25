// mixing-desk task 6.4 (R3.7, R3.8, R3.9, R4.11, R5.7, R11.7, R11.12, R15.5, R15.6, R15.7, R15.8): the live desk graph.
// A recording context logs every node created, every direct value set and every connection, in order, and each
// AudioParam records its automation calls. A manual timer stands in for setTimeout. No real AudioContext.
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "../../../src/app/audio/deskModel.js";
import { resolveMix } from "../../../src/app/audio/mixParams.js";
import { createDeskGraph, DESK_RAMP_S, ROOM_DISCONNECT_MS, ROOM_FADE_S } from "../../../src/app/engine/deskGraph.js";
import type { DeskSet } from "../../../src/app/engine/deskGraph.js";
import { createMeterClock } from "../../../src/app/engine/meterClock.js";
import type { MeterSink } from "../../../src/app/engine/meterClock.js";

type Call =
  | { kind: "cancel"; time: number }
  | { kind: "set"; value: number; time: number }
  | { kind: "ramp"; value: number; time: number };

class FParam {
  readonly calls: Call[] = [];
  private v = 1;
  constructor(private readonly owner: string, private readonly log: string[], private readonly label: string) {}
  get value(): number {
    return this.v;
  }
  set value(x: number) {
    this.v = x;
    this.log.push(`set:${this.owner}.${this.label}=${x}`);
  }
  cancelScheduledValues(time: number): FParam {
    this.calls.push({ kind: "cancel", time });
    return this;
  }
  setValueAtTime(value: number, time: number): FParam {
    this.calls.push({ kind: "set", value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): FParam {
    this.calls.push({ kind: "ramp", value, time });
    return this;
  }
}

class FNode {
  readonly outs: FNode[] = [];
  constructor(readonly name: string, protected readonly log: string[]) {}
  connect<T>(dest: T): T {
    const d = dest as unknown as FNode;
    this.outs.push(d);
    this.log.push(`connect:${this.name}->${d.name}`);
    return dest;
  }
  disconnect(dest?: unknown): void {
    if (dest === undefined) {
      this.outs.length = 0;
      this.log.push(`disconnect:${this.name}`);
      return;
    }
    const d = dest as FNode;
    const i = this.outs.indexOf(d);
    if (i >= 0) this.outs.splice(i, 1);
    this.log.push(`disconnect:${this.name}->${d.name}`);
  }
}
class FGain extends FNode {
  readonly gain: FParam;
  constructor(name: string, log: string[]) {
    super(name, log);
    this.gain = new FParam(name, log, "gain");
  }
}
class FMerger extends FNode {}
class FAnalyser extends FNode {
  fftSize = 0;
  getFloatTimeDomainData(): void {}
}
class FConvolver extends FNode {
  private n = true;
  private b: unknown = null;
  get normalize(): boolean {
    return this.n;
  }
  set normalize(x: boolean) {
    this.n = x;
    this.log.push(`normalize:${this.name}=${String(x)}`);
  }
  get buffer(): unknown {
    return this.b;
  }
  set buffer(x: unknown) {
    this.b = x;
    this.log.push(`buffer:${this.name}`);
  }
}
class FBuffer {
  constructor(readonly channels: number, readonly length: number, readonly sampleRate: number) {}
  copyToChannel(): void {}
}

class FContext {
  sampleRate = 48000;
  currentTime = 0;
  readonly log: string[] = [];
  readonly gains: FGain[] = [];
  readonly mergers: FMerger[] = [];
  readonly convolvers: FConvolver[] = [];
  readonly analysers: FAnalyser[] = [];
  readonly panners: unknown[] = [];
  private n = 0;
  private name(kind: string): string {
    const name = `${kind}#${this.n++}`;
    this.log.push(`create:${name}`);
    return name;
  }
  createGain(): FGain {
    const g = new FGain(this.name("gain"), this.log);
    this.gains.push(g);
    return g;
  }
  createChannelMerger(): FMerger {
    const m = new FMerger(this.name("merger"), this.log);
    this.mergers.push(m);
    return m;
  }
  createConvolver(): FConvolver {
    const c = new FConvolver(this.name("convolver"), this.log);
    this.convolvers.push(c);
    return c;
  }
  createAnalyser(): FAnalyser {
    const a = new FAnalyser(this.name("analyser"), this.log);
    this.analysers.push(a);
    return a;
  }
  createStereoPanner(): unknown {
    const p = {};
    this.panners.push(p);
    return p;
  }
  createBuffer(channels: number, length: number, rate: number): FBuffer {
    return new FBuffer(channels, length, rate);
  }
}

function manualTimer() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map<number, { due: number; fn: () => void }>();
  return {
    setTimer(fn: () => void, ms: number): unknown {
      const id = nextId++;
      tasks.set(id, { due: now + ms, fn });
      return id;
    },
    clearTimer(handle: unknown): void {
      tasks.delete(handle as number);
    },
    pending: () => tasks.size,
    advance(ms: number): void {
      now += ms;
      for (const [id, t] of Array.from(tasks)) {
        if (t.due <= now) {
          tasks.delete(id);
          t.fn();
        }
      }
    },
  };
}

function frameless() {
  return createMeterClock({ request: () => 0, cancel: () => undefined, now: () => 0 });
}

function rig(opts: { sampleRate?: number } = {}) {
  const ctx = new FContext();
  if (opts.sampleRate !== undefined) ctx.sampleRate = opts.sampleRate;
  const out = new FGain("out", ctx.log);
  const timer = manualTimer();
  const clock = frameless();
  const sets: DeskSet[] = [];
  const notices: Array<string | null> = [];
  const graph = createDeskGraph(ctx as unknown as AudioContext, out as unknown as AudioNode, {
    meterClock: clock,
    setTimer: timer.setTimer,
    clearTimer: timer.clearTimer,
    onSet: (s) => {
      sets.push(s);
      ctx.log.push(`onSet:${s.key}`);
    },
    onNotice: (n) => void notices.push(n),
  });
  return { ctx, out, timer, clock, sets, notices, graph };
}

const IDS: readonly MixTrackId[] = ["original", "drums", "lane:a", "bank:x"];

function mixOf(patches: Array<[MixTrackId, Partial<DeskMix["strips"][number]>]>, room: RoomChoice = "off", master = 0): DeskMix {
  let mix: DeskMix = { ...DEFAULT_MIX, room, master };
  for (const [id, p] of patches) mix = withStrip(mix, id, p);
  return mix;
}

function creates(ctx: FContext): number {
  return ctx.log.filter((l) => l.startsWith("create:")).length;
}

/** Position in the log of the node that took `key`'s value: create, the value set, the first connect from it. */
function order(ctx: FContext, key: string): { create: number; set: number; connect: number } {
  const at = ctx.log.indexOf(`onSet:${key}`);
  expect(at).toBeGreaterThan(0);
  const setLine = ctx.log[at - 1] ?? "";
  const m = /^set:(.+)\.gain=/.exec(setLine);
  expect(m).not.toBeNull();
  const name = m?.[1] ?? "";
  return {
    create: ctx.log.indexOf(`create:${name}`),
    set: at - 1,
    connect: ctx.log.findIndex((l) => l.startsWith(`connect:${name}->`)),
  };
}

function gainParamCalls(ctx: FContext): number {
  return ctx.gains.reduce((n, g) => n + g.gain.calls.length, 0);
}

describe("deskGraph: the Default_Mix", () => {
  it("a visit creates no convolver, analyser, panner or merger, and no StereoPannerNode ever", () => {
    const { ctx, graph } = rig();
    for (const id of IDS) graph.head(id);
    graph.apply(resolveMix(DEFAULT_MIX, IDS));
    expect(ctx.convolvers).toHaveLength(0);
    expect(ctx.analysers).toHaveLength(0);
    expect(ctx.panners).toHaveLength(0);
    expect(ctx.mergers).toHaveLength(0);
    // deskOut and one unity head per id, nothing else
    expect(ctx.gains).toHaveLength(1 + IDS.length);
  });

  it("apply of the Default_Mix sets nothing", () => {
    const { ctx, sets, graph } = rig();
    for (const id of IDS) graph.head(id);
    const before = creates(ctx);
    graph.apply(resolveMix(DEFAULT_MIX, IDS));
    graph.apply(resolveMix(DEFAULT_MIX, IDS));
    expect(sets).toEqual([]);
    expect(gainParamCalls(ctx)).toBe(0);
    expect(creates(ctx)).toBe(before);
    expect(graph.snapshot().get("master")).toBe(1);
  });

  it("apply of the Default_Mix without any head builds no strip at all", () => {
    const { ctx, sets, graph } = rig();
    graph.apply(resolveMix(DEFAULT_MIX, IDS));
    expect(sets).toEqual([]);
    expect(ctx.gains).toHaveLength(1);
  });
});

describe("deskGraph: lazy creation and reuse", () => {
  it("creates each node, sets its value, then connects it, in that order", () => {
    const { ctx, graph } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { pan: 50, send: 40 }]], "parlour"), IDS));
    for (const key of ["pan-left:lane:a", "pan-right:lane:a", "send:lane:a", "return:parlour"]) {
      const o = order(ctx, key);
      expect(o.create, key).toBeGreaterThanOrEqual(0);
      expect(o.set, key).toBeGreaterThan(o.create);
      expect(o.connect, key).toBeGreaterThan(o.set);
    }
    const conv = ctx.convolvers[0];
    expect(conv).toBeDefined();
    const name = conv?.name ?? "";
    const create = ctx.log.indexOf(`create:${name}`);
    const norm = ctx.log.indexOf(`normalize:${name}=false`);
    const buf = ctx.log.indexOf(`buffer:${name}`);
    const link = ctx.log.findIndex((l) => l.startsWith(`connect:${name}->`));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(norm).toBeGreaterThan(create);
    expect(buf).toBeGreaterThan(norm);
    expect(link).toBeGreaterThan(buf);
    expect(ctx.mergers).toHaveLength(1);
    expect(ctx.panners).toHaveLength(0);
  });

  it("a new node takes its value directly, with no ramp", () => {
    const { sets, ctx, graph } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { pan: 50, send: 40 }]], "parlour"), IDS));
    const direct = sets.filter((s) => s.how === "direct").map((s) => s.key);
    expect(direct).toEqual(expect.arrayContaining(["pan-left:lane:a", "pan-right:lane:a", "send:lane:a", "return:parlour"]));
    expect(ctx.gains.filter((g) => g.gain.calls.length > 0)).toHaveLength(0);
  });

  it("a second apply reuses every node and ramps the existing ones", () => {
    const { ctx, sets, graph } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { pan: 50, send: 40 }]], "parlour"), IDS));
    const made = creates(ctx);
    sets.length = 0;
    graph.apply(resolveMix(mixOf([["lane:a", { pan: -30, send: 10, level: -6 }]], "parlour"), IDS));
    expect(creates(ctx)).toBe(made);
    expect(ctx.convolvers).toHaveLength(1);
    expect(ctx.mergers).toHaveLength(1);
    expect(sets.every((s) => s.how === "ramp")).toBe(true);
    expect(sets.map((s) => s.key).sort()).toEqual(["level:lane:a", "pan-left:lane:a", "pan-right:lane:a", "send:lane:a"]);
  });

  it("head(id) returns the same node every time", () => {
    const { graph } = rig();
    expect(graph.head("drums")).toBe(graph.head("drums"));
    expect(graph.head("drums")).not.toBe(graph.head("original"));
  });
});

describe("deskGraph: parameter ramps", () => {
  it("ramps a changed Level over at least 5 ms and reaches it within 30 ms", () => {
    expect(DESK_RAMP_S).toBe(0.01);
    const { ctx, graph } = rig();
    const head = graph.head("drums") as unknown as FGain;
    ctx.currentTime = 2;
    graph.apply(resolveMix(mixOf([["drums", { level: -6 }]]), IDS));
    const calls = head.gain.calls;
    expect(calls.map((c) => c.kind)).toEqual(["cancel", "set", "ramp"]);
    const ramp = calls[2];
    expect(ramp?.kind).toBe("ramp");
    if (ramp?.kind !== "ramp") return;
    const seconds = ramp.time - ctx.currentTime;
    expect(seconds).toBeGreaterThanOrEqual(0.005);
    expect(seconds).toBeLessThanOrEqual(0.03);
    expect(ramp.value).toBeCloseTo(10 ** (-6 / 20), 10);
    expect(graph.snapshot().get("level:drums")).toBe(ramp.value);
  });

  it("an unchanged value schedules nothing", () => {
    const { ctx, graph } = rig();
    graph.apply(resolveMix(mixOf([["drums", { level: -6 }]]), IDS));
    const n = gainParamCalls(ctx);
    graph.apply(resolveMix(mixOf([["drums", { level: -6 }]]), IDS));
    expect(gainParamCalls(ctx)).toBe(n);
  });

  it("a Silent_Strip ramps its Level gain to 0", () => {
    const { ctx, graph } = rig();
    const head = graph.head("lane:a") as unknown as FGain;
    ctx.currentTime = 1;
    graph.apply(resolveMix(mixOf([["lane:a", { mute: true }]]), IDS));
    const ramp = head.gain.calls.find((c) => c.kind === "ramp");
    expect(ramp).toEqual({ kind: "ramp", value: 0, time: 1 + DESK_RAMP_S });
    expect(graph.snapshot().get("level:lane:a")).toBe(0);
  });

  it("a strip silenced by another strip's solo ramps to 0 and the soloed strip stays at 1", () => {
    const { graph, sets } = rig();
    graph.head("drums");
    graph.head("lane:a");
    graph.apply(resolveMix(mixOf([["lane:a", { solo: true }]]), ["drums", "lane:a"]));
    expect(sets).toEqual([{ key: "level:drums", value: 0, how: "ramp" }]);
    expect(graph.snapshot().get("level:lane:a")).toBe(1);
  });
});

describe("deskGraph: Rooms", () => {
  const timeOf = (c: Call | undefined) => (c === undefined ? NaN : c.time);

  it("the first Room takes full return directly and removes nothing", () => {
    const { ctx, graph, timer } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "parlour"), IDS));
    expect(graph.snapshot().get("return:parlour")).toBe(1);
    expect(ctx.convolvers).toHaveLength(1);
    expect(timer.pending()).toBe(0);
  });

  it("crossfades over 50 ms and disconnects the old Room after 60 ms", () => {
    expect(ROOM_FADE_S).toBe(0.05);
    expect(ROOM_DISCONNECT_MS).toBe(60);
    const { ctx, graph, timer } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "parlour"), IDS));
    const oldConv = ctx.convolvers[0] as FConvolver;
    const oldRet = oldConv.outs[0] as FGain;
    ctx.currentTime = 3;
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "dance-hall"), IDS));
    expect(ctx.convolvers).toHaveLength(2);
    const newRet = (ctx.convolvers[1] as FConvolver).outs[0] as FGain;
    const fadeOut = oldRet.gain.calls.at(-1);
    const fadeIn = newRet.gain.calls.at(-1);
    expect(fadeOut).toEqual({ kind: "ramp", value: 0, time: 3 + ROOM_FADE_S });
    expect(fadeIn).toEqual({ kind: "ramp", value: 1, time: 3 + ROOM_FADE_S });
    expect(timeOf(fadeOut) - 3).toBeCloseTo(0.05, 10);
    const bus = ctx.gains.find((g) => g.outs.includes(newRet === undefined ? oldConv : (ctx.convolvers[1] as FConvolver)));
    expect(bus).toBeDefined();
    timer.advance(ROOM_DISCONNECT_MS - 1);
    expect(ctx.log).not.toContain(`disconnect:${bus?.name}->${oldConv.name}`);
    expect(ctx.log).not.toContain(`disconnect:${oldRet.name}->${ctx.gains[0]?.name}`);
    timer.advance(1);
    expect(ctx.log).toContain(`disconnect:${bus?.name}->${oldConv.name}`);
    expect(oldRet.outs).toHaveLength(0);
    expect(newRet.outs).toHaveLength(1);
    expect(timer.pending()).toBe(0);
  });

  it("off fades the return to 0 and removes it the same way", () => {
    const { ctx, graph, timer } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "parlour"), IDS));
    const conv = ctx.convolvers[0] as FConvolver;
    const ret = conv.outs[0] as FGain;
    ctx.currentTime = 5;
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "off"), IDS));
    // the send itself drops to 0 (Room off), and the return fades over 50 ms
    expect(ret.gain.calls.at(-1)).toEqual({ kind: "ramp", value: 0, time: 5 + ROOM_FADE_S });
    expect(ret.outs).toHaveLength(1);
    timer.advance(ROOM_DISCONNECT_MS);
    expect(ret.outs).toHaveLength(0);
    expect(ctx.log.some((l) => l.endsWith(`->${conv.name}`) && l.startsWith("disconnect:"))).toBe(true);
    expect(graph.snapshot().get("send:lane:a")).toBe(0);
    expect(timer.pending()).toBe(0);
  });

  it("switching back before 60 ms keeps the room connected and does not rebuild it", () => {
    const { ctx, graph, timer } = rig();
    const send: Array<[MixTrackId, { send: number }]> = [["lane:a", { send: 50 }]];
    graph.apply(resolveMix(mixOf(send, "parlour"), IDS));
    const parlour = ctx.convolvers[0] as FConvolver;
    const parlourRet = parlour.outs[0] as FGain;
    graph.apply(resolveMix(mixOf(send, "dance-hall"), IDS));
    timer.advance(30);
    ctx.currentTime = 7;
    graph.apply(resolveMix(mixOf(send, "parlour"), IDS));
    expect(ctx.convolvers).toHaveLength(2);
    expect(parlourRet.gain.calls.at(-1)).toEqual({ kind: "ramp", value: 1, time: 7 + ROOM_FADE_S });
    timer.advance(ROOM_DISCONNECT_MS * 2);
    expect(parlourRet.outs).toHaveLength(1);
    expect(ctx.log.some((l) => l.startsWith("disconnect:") && l.endsWith(`->${parlour.name}`))).toBe(false);
    // the Room that was left (dance-hall) is the one that went away
    const hall = ctx.convolvers[1] as FConvolver;
    expect((hall.outs[0] as FGain).outs).toHaveLength(0);
  });

  it("an unsupported sample rate keeps the previous Room, sets a notice and the Song keeps playing", () => {
    const { ctx, graph, notices, timer } = rig();
    const send: Array<[MixTrackId, Partial<DeskMix["strips"][number]>]> = [["lane:a", { send: 50 }]];
    graph.apply(resolveMix(mixOf(send, "parlour"), IDS));
    const parlourRet = (ctx.convolvers[0] as FConvolver).outs[0] as FGain;
    ctx.sampleRate = 22050;
    const calls = gainParamCalls(ctx);
    expect(() => graph.apply(resolveMix(mixOf([["lane:a", { send: 50, level: -6 }]], "dance-hall"), IDS))).not.toThrow();
    expect(graph.notice).toMatch(/22050/);
    expect(notices).toEqual([graph.notice]);
    expect(ctx.convolvers).toHaveLength(1);
    expect(parlourRet.outs).toHaveLength(1);
    expect(parlourRet.gain.calls).toHaveLength(0);
    expect(timer.pending()).toBe(0);
    // the rest of the Mix still applied
    expect(gainParamCalls(ctx)).toBeGreaterThan(calls);
    expect(graph.snapshot().get("level:lane:a")).toBeCloseTo(10 ** (-6 / 20), 10);
    expect(graph.snapshot().get("return:parlour")).toBe(1);
    // choosing off clears the notice
    graph.apply(resolveMix(mixOf(send, "off"), IDS));
    expect(graph.notice).toBeNull();
    expect(notices.at(-1)).toBeNull();
  });
});

describe("deskGraph: meters", () => {
  const sink = (): MeterSink => ({ set: () => undefined, unavailable: () => undefined });

  it("creates no analyser before activate()", () => {
    const { ctx, graph } = rig();
    graph.head("drums");
    graph.apply(resolveMix(mixOf([["drums", { level: -3 }]]), IDS));
    expect(ctx.analysers).toHaveLength(0);
    graph.activate();
    expect(ctx.analysers).toHaveLength(0);
  });

  it("a watch placed before activate() is registered on activate(), once, as a tap", () => {
    const { ctx, graph } = rig();
    graph.watch("drums", sink());
    graph.watch("master", sink());
    expect(ctx.analysers).toHaveLength(0);
    graph.activate();
    graph.activate();
    expect(ctx.analysers).toHaveLength(2);
    const [a, b] = ctx.analysers;
    expect(a?.fftSize).toBe(2048);
    expect(a?.outs).toHaveLength(0);
    expect(b?.outs).toHaveLength(0);
    expect((graph.head("drums") as unknown as FGain).outs).toContain(a);
    expect((graph.sum as unknown as FGain).outs).toContain(b);
  });

  it("a watch after activate() registers at once", () => {
    const { ctx, graph } = rig();
    graph.activate();
    graph.watch("drums", sink());
    expect(ctx.analysers).toHaveLength(1);
  });

  it("the stop function disconnects that analyser", () => {
    const { ctx, graph } = rig();
    graph.activate();
    const stop = graph.watch("drums", sink());
    const head = graph.head("drums") as unknown as FGain;
    const analyser = ctx.analysers[0] as FAnalyser;
    expect(head.outs).toContain(analyser);
    stop();
    stop();
    expect(head.outs).not.toContain(analyser);
    expect(ctx.log.filter((l) => l === `disconnect:${head.name}->${analyser.name}`)).toHaveLength(1);
  });

  it("dispose disconnects every analyser, and a stop afterwards does nothing more", () => {
    const { ctx, graph } = rig();
    graph.activate();
    const stopA = graph.watch("drums", sink());
    graph.watch("master", sink());
    const [a, b] = ctx.analysers as [FAnalyser, FAnalyser];
    graph.dispose();
    expect((graph.head("drums") as unknown as FGain).outs).not.toContain(a);
    expect((graph.sum as unknown as FGain).outs).not.toContain(b);
    const lines = ctx.log.length;
    stopA();
    graph.dispose();
    expect(ctx.log).toHaveLength(lines);
  });

  it("disposing with a Room pending clears its timer and apply afterwards does nothing", () => {
    const { ctx, graph, timer, sets } = rig();
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "parlour"), IDS));
    graph.apply(resolveMix(mixOf([["lane:a", { send: 50 }]], "dance-hall"), IDS));
    expect(timer.pending()).toBe(1);
    graph.dispose();
    expect(timer.pending()).toBe(0);
    const n = sets.length;
    const made = ctx.gains.length;
    graph.apply(resolveMix(mixOf([["drums", { level: -9 }]]), IDS));
    expect(sets).toHaveLength(n);
    expect(ctx.gains).toHaveLength(made);
  });

  it("the meter clock can stop the analysers with the graph still alive", () => {
    const { ctx, clock, graph } = rig();
    graph.activate();
    graph.watch("drums", sink());
    const analyser = ctx.analysers[0] as FAnalyser;
    const head = graph.head("drums") as unknown as FGain;
    expect(head.outs).toContain(analyser);
    clock.dispose();
    expect(head.outs).not.toContain(analyser);
  });
});

describe("deskGraph: 64 strips", () => {
  const ids: MixTrackId[] = Array.from({ length: 64 }, (_, i) => `lane:s${String(i).padStart(2, "0")}` as MixTrackId);

  it("applying one changed Level sets exactly one parameter", () => {
    const { ctx, graph, sets } = rig();
    for (const id of ids) graph.head(id);
    graph.apply(resolveMix(DEFAULT_MIX, ids));
    const touched = (): number => ctx.gains.filter((g) => g.gain.calls.length > 0).length;
    expect(touched()).toBe(0);
    graph.apply(resolveMix(mixOf([["lane:s07", { level: -6 }]]), ids));
    expect(sets).toHaveLength(1);
    expect(sets[0]?.key).toBe("level:lane:s07");
    expect(touched()).toBe(1);
    const again = resolveMix(mixOf([["lane:s07", { level: -6 }]]), ids);
    graph.apply(again);
    expect(sets).toHaveLength(1);
  });

  it("resolveMix + apply takes under 5 ms (best of 25 runs)", () => {
    const { graph } = rig();
    for (const id of ids) graph.head(id);
    graph.apply(resolveMix(DEFAULT_MIX, ids));
    const a = mixOf([["lane:s07", { level: -6 }]]);
    const b = mixOf([["lane:s07", { level: -3 }]]);
    graph.apply(resolveMix(a, ids)); // warm up
    let best = Infinity;
    for (let run = 0; run < 25; run++) {
      const mix = run % 2 === 0 ? b : a;
      const t0 = performance.now();
      graph.apply(resolveMix(mix, ids));
      best = Math.min(best, performance.now() - t0);
    }
    console.info(`deskGraph 64-strip resolveMix + apply, best of 25: ${best.toFixed(3)} ms`);
    expect(best).toBeLessThan(5);
  });
});
