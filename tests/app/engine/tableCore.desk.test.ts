// mixing-desk task 6.5: the desk wired into the live table (design, "Live graph"). Fakes only: a context that
// records every node it makes and every connection, so the tests can walk the graph.
// A Default_Mix visit adds only unity heads and deskOut; every source still reaches the chain input, through unity
// gains only; the kit joins deskOut; the first edit activates the desk (analysers may exist from then on).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel";
import { withStrip } from "../../../src/app/audio/deskModel";
import { resolveMix } from "../../../src/app/audio/mixParams";
import type { Track } from "../../../src/app/lib/seance";
import type { SynthPart } from "../../../src/app/engine/synthVoices";

interface FakeNode {
  id: number;
  type: string;
  gain?: { value: number };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function rig() {
  const nodes: FakeNode[] = [];
  const edges: [FakeNode, unknown][] = [];
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const make = (type: string, extra: object = {}): FakeNode => {
    const n: FakeNode = {
      id: nodes.length,
      type,
      connect: vi.fn(),
      disconnect: vi.fn(),
      ...extra,
    };
    n.connect = vi.fn((dest: unknown) => {
      edges.push([n, dest]);
    });
    nodes.push(n);
    return n;
  };
  const ctx = {
    currentTime: 3,
    state: "running",
    sampleRate: 48000,
    destination: { type: "destination" },
    createGain: vi.fn(() => make("gain", { gain: param() })),
    createAnalyser: vi.fn(() => make("analyser", { fftSize: 0, getFloatTimeDomainData: vi.fn() })),
    createStereoPanner: vi.fn(() => make("panner")),
    createConvolver: vi.fn(() => make("convolver")),
    createChannelMerger: vi.fn(() => make("merger")),
  };
  const chain = { input: { type: "chain-input" }, output: { connect: vi.fn() }, dispose: vi.fn() };
  const kitDest: unknown[] = [];
  const partDest: unknown[] = [];
  const part: SynthPart = {
    noteOn: vi.fn(() => ({ ok: true }) as never),
    noteOff: vi.fn(),
    releaseAll: vi.fn(),
    setVolume: vi.fn(),
    dispose: vi.fn(),
  } as unknown as SynthPart;
  const tracks: Track[] = ["voice", "original"].map((kind) => ({
    kind,
    label: kind,
    sources: [{ format: "mp3", url: `/${kind}.mp3`, bytes: 1 }],
    tempoBpm: null,
  }));
  const deps = {
    tone: {
      setContext: vi.fn(),
      now: () => 3,
      getTransport: () => ({ bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() }),
    },
    room: { ensure: vi.fn(() => ctx), resumed: () => Promise.resolve() },
    loadStems: async (list: readonly Track[]) => list.map((t) => ({ kind: t.kind, status: "unavailable" as const })),
    createBufferVoice: () => ({ start: vi.fn(), stop: vi.fn(), setRate: vi.fn(), dispose: vi.fn(), connect: vi.fn(), position: () => 0 }),
    createStretchVoice: async () => {
      throw new Error("x");
    },
    createKit: vi.fn((dest: unknown) => {
      kitDest.push(dest);
      return { dispose: vi.fn() };
    }),
    renderSlices: async () => [],
    createSynthPart: vi.fn((_c: unknown, dest: unknown) => {
      partDest.push(dest);
      return part;
    }),
    createMasterChain: vi.fn(() => chain),
  } as unknown as TableDeps;
  const engine = createTableCore(deps, { tracks });
  engines.push(engine);
  /** The nodes between `from` and the chain input along every path; null when the chain input is not reached. */
  const between = (from: unknown): FakeNode[] | null => {
    const onPath = new Set<FakeNode>();
    const visited = new Map<unknown, boolean>();
    const reaches = (n: unknown): boolean => {
      const known = visited.get(n);
      if (known !== undefined) return known;
      visited.set(n, false);
      let any = false;
      for (const [a, b] of edges) {
        if (a !== n) continue;
        if (b === chain.input) any = true;
        else if (reaches(b)) {
          any = true;
          onPath.add(b as FakeNode);
        }
      }
      visited.set(n, any);
      return any;
    };
    return reaches(from) ? [...onPath] : null;
  };
  return { engine, ctx, nodes, edges, chain, kitDest, partDest, between, deps };
}

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

describe("table desk wiring: a Default_Mix visit", () => {
  it("adds only unity heads and deskOut, and no panner, convolver, merger or extra analyser", () => {
    const r = rig();
    r.engine.setSynthPart("0", { patch: null, volume: 1, mute: false });
    r.engine.prime();
    // master, out, the pad tap analyser, then gain and vol for each of 2 tracks: made before the desk.
    const before = 3 + 2 * 2;
    const added = r.nodes.slice(before).filter((n) => n.type !== "analyser");
    expect(added.every((n) => n.type === "gain")).toBe(true);
    expect(added.every((n) => n.gain?.value === 1)).toBe(true);
    // deskOut + heads for lane:voice, original and part:0
    expect(added).toHaveLength(1 + 3);
    expect(r.ctx.createStereoPanner).not.toHaveBeenCalled();
    expect(r.ctx.createConvolver).not.toHaveBeenCalled();
    expect(r.ctx.createChannelMerger).not.toHaveBeenCalled();
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(1); // the pad meter tap that was always there
  });

  it("applying the Default_Mix changes no value and creates no node", () => {
    const r = rig();
    r.engine.prime();
    const count = r.nodes.length;
    r.engine.setDesk(resolveMix(DEFAULT_MIX, ["lane:voice", "original", "drums"]));
    expect(r.nodes).toHaveLength(count);
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(1);
  });

  it("every source reaches the chain input through unity gains only, and master never does", () => {
    const r = rig();
    r.engine.setSynthPart("0", { patch: null, volume: 1, mute: false });
    r.engine.prime();
    const lanes = r.nodes.filter((n) => n.type === "gain").slice(2, 6); // gain, vol for voice and original
    for (const vol of [lanes[1], lanes[3]]) {
      const path = r.between(vol);
      expect(path).not.toBeNull();
      expect(path?.every((n) => n.type === "gain" && n.gain?.value === 1)).toBe(true);
      expect(path).toHaveLength(2); // head, deskOut
    }
    const synthPath = r.between(r.partDest[0]);
    expect(synthPath === null ? null : synthPath.length).toBe(1); // deskOut after the head the part got
    expect(r.between(r.partDest[0])).not.toBeNull();
    const master = r.nodes[0] as FakeNode;
    expect(r.between(master)).toBeNull();
  });

  it("builds the drum kit on deskOut, which connects to the chain input", () => {
    const r = rig();
    r.engine.prime();
    const sum = r.kitDest[0] as FakeNode;
    expect(sum).not.toBe(r.chain.input);
    expect(sum.type).toBe("gain");
    expect(r.edges.some(([a, b]) => a === sum && b === r.chain.input)).toBe(true);
  });

  it("creates no context before the user acts", () => {
    const r = rig();
    r.engine.setDesk(resolveMix(DEFAULT_MIX, ["lane:voice"]));
    r.engine.watchDesk("master", { set: vi.fn(), unavailable: vi.fn() });
    r.engine.setMetersRunning(true, true, true);
    r.engine.activateDesk();
    expect(r.deps.room.ensure).not.toHaveBeenCalled();
    expect(r.nodes).toHaveLength(0);
  });
});

describe("table desk wiring: the first edit", () => {
  it("activates the desk: a watched strip gets its analyser only after an edit", () => {
    const r = rig();
    r.engine.prime();
    r.engine.watchDesk("lane:voice", { set: vi.fn(), unavailable: vi.fn() });
    r.engine.setDesk(resolveMix(DEFAULT_MIX, ["lane:voice"]));
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(1); // still only the pad tap

    r.engine.setDesk(resolveMix(withStrip(DEFAULT_MIX, "lane:voice", { level: -6 }), ["lane:voice"]));
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(2);
  });

  it("an edit made before prime is applied, and activates, when the table is primed", () => {
    const r = rig();
    r.engine.watchDesk("master", { set: vi.fn(), unavailable: vi.fn() });
    r.engine.setDesk(resolveMix(withStrip(DEFAULT_MIX, "lane:voice", { level: -6 }), ["lane:voice"]));
    r.engine.prime();
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(2);
    const ramped = r.nodes.some((n) => {
      const g = n.gain as { linearRampToValueAtTime?: ReturnType<typeof vi.fn> } | undefined;
      return (g?.linearRampToValueAtTime?.mock.calls.length ?? 0) > 0;
    });
    expect(ramped).toBe(true);
  });

  it("activateDesk activates without an edit, and dispose leaves no notice", () => {
    const r = rig();
    r.engine.prime();
    r.engine.watchDesk("original", { set: vi.fn(), unavailable: vi.fn() });
    r.engine.activateDesk();
    expect(r.ctx.createAnalyser).toHaveBeenCalledTimes(2);
    expect(r.engine.deskNotice).toBeNull();
    r.engine.dispose();
    expect(r.engine.deskNotice).toBeNull();
  });
});
