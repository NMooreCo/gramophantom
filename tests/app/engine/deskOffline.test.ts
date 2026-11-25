// mixing-desk task 4.2 (R3.4, R3.5, R4.7, R4.9, R4.10, R5.1, R6.1, R6.5, R8.2): the offline desk builds only what a mix needs.
// A recording context counts the nodes it is asked for; no real AudioContext.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { resolveMix } from "../../../src/app/audio/mixParams.js";
import { bounce, planBounce } from "../../../src/app/engine/bounce.js";
import type { BounceInput } from "../../../src/app/engine/bounce.js";
import { buildOfflineDesk } from "../../../src/app/engine/deskOffline.js";
import { roomBuffers, roomCacheSize } from "../../../src/app/engine/roomCache.js";
import { stemBounce } from "../../../src/app/engine/stemBounce.js";
import { prepareGuests } from "../../../src/app/screens/SeanceTable/guestBounce.js";
import { digestOf, runFixtures } from "./frozenRun.js";
import type { FixtureImpl, FrozenOutput } from "./frozenRun.js";

class Param {
  value = 1;
}
class FakeNode {
  readonly outs: { node: unknown; output?: number; input?: number }[] = [];
  connect<T>(node: T, output?: number, input?: number): T {
    this.outs.push({ node, output, input });
    return node;
  }
}
class FakeGain extends FakeNode {
  readonly gain = new Param();
}
class FakeMerger extends FakeNode {
  constructor(readonly inputs: number) {
    super();
  }
}
class FakeConvolver extends FakeNode {
  normalize = true;
  /** Order in which normalize and buffer were set. */
  order: string[] = [];
  private b: unknown = null;
  get buffer(): unknown {
    return this.b;
  }
  set buffer(v: unknown) {
    this.order.push(`buffer(normalize=${String(this.normalize)})`);
    this.b = v;
  }
}
class FakeBuffer {
  readonly data: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  copyToChannel(src: Float32Array, c: number): void {
    this.data[c]?.set(src);
  }
}
class FakeContext {
  readonly sampleRate = 48000;
  readonly gains: FakeGain[] = [];
  readonly mergers: FakeMerger[] = [];
  readonly convolvers: FakeConvolver[] = [];
  readonly panners: unknown[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createChannelMerger(n: number): FakeMerger {
    const m = new FakeMerger(n);
    this.mergers.push(m);
    return m;
  }
  createConvolver(): FakeConvolver {
    const c = new FakeConvolver();
    this.convolvers.push(c);
    return c;
  }
  createStereoPanner(): unknown {
    const p = {};
    this.panners.push(p);
    return p;
  }
  createBuffer(channels: number, length: number, rate: number): FakeBuffer {
    return new FakeBuffer(channels, length, rate);
  }
  nodeCount(): number {
    return this.gains.length + this.mergers.length + this.convolvers.length + this.panners.length;
  }
}

const IDS: MixTrackId[] = ["lane:voice", "lane:band", "drums"];

function build(mix: DeskMix, over: { sounding?: MixTrackId[]; dry?: boolean; applyMaster?: boolean } = {}) {
  const ctx = new FakeContext();
  const dest = new FakeNode();
  const params = resolveMix(mix, IDS);
  const desk = buildOfflineDesk(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, {
    params,
    sounding: new Set(over.sounding ?? IDS),
    dry: over.dry ?? false,
    applyMaster: over.applyMaster ?? true,
  });
  return { ctx, dest, desk };
}

describe("buildOfflineDesk", () => {
  it("builds no node for a flat mix and routes every strip and the transitions to dest", () => {
    const { ctx, dest, desk } = build(DEFAULT_MIX);
    for (const id of [...IDS, "transitions" as const]) expect(desk.input(id)).toBe(dest);
    expect(ctx.nodeCount()).toBe(0);
  });

  it("builds a master gain only when the master is not 1 and the stem scope allows it", () => {
    const loud: DeskMix = { ...DEFAULT_MIX, master: -6 };
    const full = build(loud);
    expect(full.ctx.gains).toHaveLength(1);
    expect(full.ctx.gains[0]?.gain.value).toBeCloseTo(10 ** (-6 / 20), 12);
    expect(full.desk.input("transitions")).toBe(full.ctx.gains[0]);
    expect(full.desk.input("drums")).toBe(full.ctx.gains[0]);
    expect(build(loud, { applyMaster: false }).ctx.nodeCount()).toBe(0);
  });

  it("builds no source for a muted strip and leaves the others alone", () => {
    const { ctx, dest, desk } = build(withStrip(DEFAULT_MIX, "lane:voice", { mute: true }));
    expect(desk.input("lane:voice")).toBeNull();
    expect(desk.input("lane:band")).toBe(dest);
    expect(ctx.nodeCount()).toBe(0);
  });

  it("gives null to a strip silenced by solo elsewhere, and in dry mode only to a Silent_Strip", () => {
    const solo = withStrip(withStrip(DEFAULT_MIX, "lane:band", { solo: true }), "drums", { level: -20, pan: 40, send: 50 });
    const mixed = build(solo);
    expect(mixed.desk.input("lane:voice")).toBeNull();
    const dry = build({ ...solo, room: "parlour" }, { dry: true });
    expect(dry.desk.input("lane:voice")).toBeNull();
    expect(dry.desk.input("lane:band")).toBe(dry.dest);
    expect(dry.desk.input("drums")).toBeNull();
    expect(dry.ctx.nodeCount()).toBe(0);
  });

  it("pans with two gains into a two-input merger, with no StereoPannerNode", () => {
    const { ctx, dest, desk } = build(withStrip(DEFAULT_MIX, "lane:voice", { pan: -50 }));
    const head = desk.input("lane:voice");
    expect(head).not.toBe(dest);
    const params = resolveMix(withStrip(DEFAULT_MIX, "lane:voice", { pan: -50 }), IDS).strips[0];
    expect(ctx.mergers).toHaveLength(1);
    expect(ctx.mergers[0]?.inputs).toBe(2);
    const [, left, right] = ctx.gains;
    expect(left?.gain.value).toBe(params?.panLeft);
    expect(right?.gain.value).toBe(params?.panRight);
    expect(left?.outs[0]).toMatchObject({ output: 0, input: 0 });
    expect(right?.outs[0]).toMatchObject({ output: 0, input: 1 });
    expect(ctx.mergers[0]?.outs[0]?.node).toBe(dest);
    expect(ctx.panners).toHaveLength(0);
    // The unpanned strips are untouched.
    expect(desk.input("lane:band")).toBe(dest);
  });

  it("creates the nodes of a strip once, on first use", () => {
    const { ctx, desk } = build(withStrip(DEFAULT_MIX, "lane:voice", { level: -6 }));
    expect(ctx.nodeCount()).toBe(0);
    const a = desk.input("lane:voice");
    expect(desk.input("lane:voice")).toBe(a);
    expect(ctx.gains).toHaveLength(1);
  });

  it("creates no convolver when the Room is off, or when no sounding strip sends", () => {
    expect(build(withStrip(DEFAULT_MIX, "lane:voice", { send: 80 })).ctx.convolvers).toHaveLength(0);
    const roomNoSend = build({ ...DEFAULT_MIX, room: "dance-hall" });
    expect(roomNoSend.ctx.convolvers).toHaveLength(0);
    const silentSend = build({ ...withStrip(DEFAULT_MIX, "lane:voice", { send: 80, mute: true }), room: "parlour" });
    expect(silentSend.ctx.convolvers).toHaveLength(0);
    const notSounding = build({ ...withStrip(DEFAULT_MIX, "lane:voice", { send: 80 }), room: "parlour" }, { sounding: ["lane:band"] });
    expect(notSounding.ctx.convolvers).toHaveLength(0);
  });

  it("creates one convolver with normalize off, a stereo impulse, and a send gain per sending strip", () => {
    const mix = { ...withStrip(withStrip(DEFAULT_MIX, "lane:voice", { send: 50 }), "lane:band", { send: 100, level: -3 }), room: "parlour" as const };
    const { ctx, desk } = build(mix);
    const voice = desk.input("lane:voice");
    desk.input("lane:band");
    expect(ctx.convolvers).toHaveLength(1);
    const conv = ctx.convolvers[0] as FakeConvolver;
    expect(conv.normalize).toBe(false);
    expect(conv.order).toEqual(["buffer(normalize=false)"]);
    const buf = conv.buffer as FakeBuffer;
    expect(buf.numberOfChannels).toBe(2);
    expect(buf.data[0]).toEqual(roomBuffers("parlour", 48000).left);
    // Voice: one head gain (unity), a send gain at 0.5 that feeds the convolver.
    const sends = ctx.gains.filter((g) => g.outs.some((o) => o.node === conv));
    expect(sends.map((g) => g.gain.value).sort()).toEqual([0.5, 1]);
    expect((voice as unknown as FakeGain).gain.value).toBe(1);
  });
});

describe("roomBuffers", () => {
  it("generates each room and rate once", () => {
    const first = roomBuffers("picture-palace", 44100);
    const size = roomCacheSize();
    expect(roomBuffers("picture-palace", 44100)).toBe(first);
    expect(roomCacheSize()).toBe(size);
    expect(roomBuffers("picture-palace", 48000)).not.toBe(first);
    expect(roomCacheSize()).toBe(size + 1);
  });
  it("throws a RangeError for an unsupported rate", () => {
    expect(() => roomBuffers("parlour", 22050)).toThrow(RangeError);
  });
});

// ---- the default path stays byte-identical when a desk is present but neutral ----

interface Golden {
  project: string;
  file: string;
  sha256: string;
}
const goldens = JSON.parse(readFileSync("tests/app/engine/frozen/bounce-goldens.json", "utf8")) as { entries: Golden[] };
const FIXTURE_IDS: MixTrackId[] = ["lane:voice", "lane:band", "drums", "part:0", "bank:b1"];

function withDesk(mix: DeskMix): FixtureImpl {
  const desk = { mix, ids: FIXTURE_IDS };
  const wrap = (input: BounceInput): BounceInput => ({ ...input, desk });
  return {
    bounce: (input, deps, hooks) => bounce(wrap(input), deps, hooks),
    planBounce: (input) => planBounce(wrap(input)),
    stemBounce: (input, deps, hooks) => stemBounce(wrap(input), deps, hooks),
    prepareGuests,
  };
}

describe.each([
  ["the Default_Mix", DEFAULT_MIX],
  ["a mix that is neutral for every sounding strip", withStrip({ ...DEFAULT_MIX, room: "dance-hall" }, "lane:not-in-this-song", { level: -12, pan: 30, send: 60 })],
])("a desk with %s", (_name, mix) => {
  let outputs: FrozenOutput[] = [];
  beforeAll(async () => {
    outputs = await runFixtures(withDesk(mix));
  }, 300_000);

  it("writes the golden bytes for every fixture file", () => {
    const actual = new Map(outputs.map((o) => [`${o.project}/${o.file}`, digestOf(o.bytes).sha256]));
    const expected = new Map(goldens.entries.map((g) => [`${g.project}/${g.file}`, g.sha256]));
    expect([...actual.entries()].sort()).toEqual([...expected.entries()].sort());
  });
});
