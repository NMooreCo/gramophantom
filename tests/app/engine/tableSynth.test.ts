// Synth notes on the Table_API (task 6.6): routing to parts, no context before prime, key cents,
// stop releases everything, master chain placement, audioError. Fakes only.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { SynthPart, SynthPartDeps } from "../../../src/app/engine/synthVoices";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { RecordKey } from "../../../src/app/audio/recordKey";
import type { Track } from "../../../src/app/lib/seance";

function fakeGain() {
  return {
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

const PATCH = { name: "p", engine: "theremin", params: {}, schemaVersion: 1 } as unknown as Patch;

function rig(opts: { state?: string; ensureThrows?: boolean } = {}) {
  const raw = { currentTime: 3, state: opts.state ?? "running", destination: {}, createGain: vi.fn(fakeGain) };
  const ctx = raw as unknown as AudioContext;
  const ensure = vi.fn(() => {
    if (opts.ensureThrows) throw new Error("no audio");
    return ctx;
  });
  const transport = { bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const part: SynthPart = {
    noteOn: vi.fn(() => ({ ok: true }) as const),
    noteOff: vi.fn(),
    releaseAll: vi.fn(),
    setVolume: vi.fn(),
    activeCount: () => 0,
    dispose: vi.fn(),
  };
  let partDeps: SynthPartDeps | undefined;
  let partDest: unknown;
  const chain = { input: { id: "in" }, output: { connect: vi.fn() }, dispose: vi.fn() };
  const createSynthPart = vi.fn((_c: AudioContext, dest: AudioNode, d: SynthPartDeps) => {
    partDeps = d;
    partDest = dest;
    return part;
  });
  const createMasterChain = vi.fn(() => chain);
  const createKit = vi.fn((..._args: unknown[]) => ({ dispose: vi.fn() }));
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null };
  const deps = {
    tone: { setContext: vi.fn(), now: () => raw.currentTime, getTransport: () => transport },
    room: { ensure, resumed: () => Promise.resolve() },
    loadStems: async (list: readonly Track[]) => list.map((t) => ({ kind: t.kind, status: "unavailable" as const })),
    createBufferVoice: () => ({ start: vi.fn(), stop: vi.fn(), setRate: vi.fn(), dispose: vi.fn(), connect: vi.fn(), position: () => 0 }),
    createStretchVoice: async () => { throw new Error("x"); },
    createKit,
    renderSlices: async () => [],
    createSynthPart,
    createMasterChain,
  } as unknown as TableDeps;
  const engine = createTableCore(deps, { tracks: [track] });
  engines.push(engine);
  return { engine, raw, ensure, createKit, part, createSynthPart, createMasterChain, chain, getDeps: () => partDeps, getDest: () => partDest };
}

describe("table engine: synth notes", () => {
  it("creates no context and no part before prime, and refuses notes", () => {
    const r = rig();
    r.engine.setSynthPart("a", { patch: PATCH, volume: 0.5, mute: false });
    expect(r.ensure).not.toHaveBeenCalled();
    expect(r.createSynthPart).not.toHaveBeenCalled();
    expect(r.engine.playSynthNote("a", 60, 100)).toEqual({ ok: false, reason: "engine-unavailable" });
    expect(r.ensure).not.toHaveBeenCalled();
  });

  it("builds configured parts on prime and routes notes to the part at now by default", () => {
    const r = rig();
    r.engine.setSynthPart("a", { patch: PATCH, volume: 0.5, mute: false });
    r.engine.prime();
    expect(r.createSynthPart).toHaveBeenCalledTimes(1);
    expect(r.part.setVolume).toHaveBeenLastCalledWith(0.5);
    expect(r.engine.playSynthNote("a", 60, 100)).toEqual({ ok: true });
    expect(r.part.noteOn).toHaveBeenCalledWith(60, 100, 3);
    r.engine.playSynthNote("a", 62, 90, 4.5);
    expect(r.part.noteOn).toHaveBeenLastCalledWith(62, 90, 4.5);
    r.engine.releaseSynthNote("a", 60);
    expect(r.part.noteOff).toHaveBeenCalledWith(60, 3);
    expect(r.engine.playSynthNote("zzz", 60, 100)).toEqual({ ok: false, reason: "engine-unavailable" });
  });

  it("applies mute and volume, and removes a part", () => {
    const r = rig();
    r.engine.prime();
    r.engine.setSynthPart("a", { patch: PATCH, volume: 0.7, mute: false });
    r.engine.setSynthPart("a", { patch: PATCH, volume: 0.7, mute: true });
    expect(r.part.setVolume).toHaveBeenLastCalledWith(0);
    r.engine.setSynthPart("a", null);
    expect(r.part.dispose).toHaveBeenCalled();
    expect(r.engine.playSynthNote("a", 60, 100).ok).toBe(false);
  });

  it("passes the patch and the record key to the part", () => {
    const r = rig();
    const key: RecordKey = { tonic: 9, mode: "minor", cents: -12 };
    r.engine.setSynthPart("a", { patch: PATCH, volume: 1, mute: false });
    r.engine.prime();
    expect(r.getDeps()?.getPatch()).toBe(PATCH);
    expect(r.getDeps()?.key()).toBeNull();
    r.engine.setRecordKey(key);
    expect(r.getDeps()?.key()).toEqual(key);
    expect(r.getDeps()?.getSource(0)).toBeNull(); // no phrase
    expect(r.getDeps()?.getSource(3)).toBeNull(); // no pads
  });

  it("stop releases every synth part", () => {
    const r = rig();
    r.engine.setSynthPart("a", { patch: PATCH, volume: 1, mute: false });
    r.engine.prime();
    r.engine.stop();
    expect(r.part.releaseAll).toHaveBeenCalledWith(3);
  });

  it("builds the drum kit on deskOut, which joins the master chain input, not the destination", () => {
    const r = rig();
    r.engine.prime();
    const deskOut = r.createKit.mock.calls[0]?.[0] as { connect: { mock: { calls: unknown[][] } } };
    expect(deskOut).not.toBe(r.chain.input);
    expect(deskOut.connect.mock.calls.some((c) => c[0] === r.chain.input)).toBe(true);
  });

  it("puts synths and the master gain through the master chain", () => {
    const r = rig();
    r.engine.setSynthPart("0", { patch: PATCH, volume: 1, mute: false });
    r.engine.prime();
    expect(r.createMasterChain).toHaveBeenCalledTimes(1);
    expect(r.chain.output.connect).toHaveBeenCalledTimes(1);
    // The part's destination is its desk head; deskOut (the kit's destination) joins the chain input.
    const head = r.getDest() as { connect: { mock: { calls: unknown[][] } } };
    const deskOut = r.createKit.mock.calls[0]?.[0] as { connect: { mock: { calls: unknown[][] } } };
    expect(head.connect.mock.calls.some((c) => c[0] === deskOut)).toBe(true);
    expect(deskOut.connect.mock.calls.some((c) => c[0] === r.chain.input)).toBe(true);
    r.engine.dispose();
    expect(r.chain.dispose).toHaveBeenCalled();
    expect(r.part.dispose).toHaveBeenCalled();
  });

  it("sets audioError instead of throwing when the context cannot start", async () => {
    const bad = rig({ ensureThrows: true });
    bad.engine.prime();
    expect(bad.engine.getState().audioError).toBe("could-not-start");
    await expect(bad.engine.play()).resolves.toBeUndefined();

    const suspended = rig({ state: "suspended" });
    await expect(suspended.engine.play()).resolves.toBeUndefined();
    expect(suspended.engine.getState().audioError).toBe("could-not-start");
    expect(suspended.engine.getState().playing).toBe(false);

    const ok = rig();
    expect(ok.engine.getState().audioError).toBeNull();
  });
});
