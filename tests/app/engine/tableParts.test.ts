// setSynthParts on the Table_API (task 7.2): scene parts map to live parts, and the Sequence's
// noteOn reaches playSynthNote on the right part at the passed time. Fakes only.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { SynthPart as LivePart, SynthPartDeps } from "../../../src/app/engine/synthVoices";
import type { SynthPart } from "../../../src/app/audio/rollNotes";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { Track } from "../../../src/app/lib/seance";

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

function fakeGain() {
  return {
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function rig() {
  const ctx = { currentTime: 3, state: "running", destination: {}, createGain: vi.fn(fakeGain) } as unknown as AudioContext;
  const live: LivePart[] = [];
  const createSynthPart = vi.fn((_c: AudioContext, _d: AudioNode, _deps: SynthPartDeps): LivePart => {
    const p = {
      noteOn: vi.fn(() => ({ ok: true }) as const),
      noteOff: vi.fn(),
      releaseAll: vi.fn(),
      setVolume: vi.fn(),
      activeCount: () => 0,
      dispose: vi.fn(),
    };
    live.push(p);
    return p;
  });
  let hooks: { noteOn: (i: number, p: number, v: number, t: number) => void; noteOff: (i: number, p: number, t: number) => void; getParts: () => readonly SynthPart[] } | undefined;
  const seq = { reset: vi.fn(), dispose: vi.fn() };
  const createSynthSequence = vi.fn((getParts, noteOn, noteOff) => {
    hooks = { getParts, noteOn, noteOff };
    return seq;
  });
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null };
  const deps = {
    tone: { setContext: vi.fn(), now: () => 3, getTransport: () => ({ bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() }) },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list: readonly Track[]) => list.map((t) => ({ kind: t.kind, status: "unavailable" as const })),
    createBufferVoice: vi.fn(),
    createStretchVoice: async () => {
      throw new Error("x");
    },
    createKit: () => ({ dispose: vi.fn() }),
    renderSlices: async () => [],
    createSynthPart,
    createSynthSequence,
  } as unknown as TableDeps;
  const engine = createTableCore(deps, { tracks: [track] });
  engines.push(engine);
  return { engine, live, createSynthSequence, seq, hooks: () => hooks };
}

const part = (patchId: string, volume: number, mute: boolean): SynthPart => ({
  patchId,
  volume,
  mute,
  snapMode: "sixteenth",
  bars: 1,
  notes: [],
}) as unknown as SynthPart;

const patchOf = (id: string): Patch => ({ name: id }) as unknown as Patch;

describe("table engine: setSynthParts", () => {
  it("maps part i to live part String(i) with volume / 100 and mute", () => {
    const r = rig();
    r.engine.prime();
    r.engine.setSynthParts([part("a", 50, false), part("b", 80, true)], patchOf);
    expect(r.live).toHaveLength(2);
    expect(r.live[0]?.setVolume).toHaveBeenLastCalledWith(0.5);
    expect(r.live[1]?.setVolume).toHaveBeenLastCalledWith(0);
    expect(r.engine.playSynthNote("1", 60, 100).ok).toBe(true);
  });

  it("removes live parts beyond the new length, and keeps other ids", () => {
    const r = rig();
    r.engine.prime();
    r.engine.setSynthParts([part("a", 100, false), part("b", 100, false), part("c", 100, false)], patchOf);
    r.engine.setSynthPart("keys", { patch: null, volume: 1, mute: false });
    r.engine.setSynthParts([part("a", 100, false)], patchOf);
    expect(r.live[1]?.dispose).toHaveBeenCalled();
    expect(r.live[2]?.dispose).toHaveBeenCalled();
    expect(r.live[0]?.dispose).not.toHaveBeenCalled();
    expect(r.engine.playSynthNote("2", 60, 100).ok).toBe(false);
    expect(r.engine.playSynthNote("keys", 60, 100).ok).toBe(true);
    r.engine.setSynthParts([], patchOf);
    expect(r.live[0]?.dispose).toHaveBeenCalled();
  });

  it("the Sequence's noteOn and noteOff reach the right part at the passed time", () => {
    const r = rig();
    const parts = [part("a", 100, false), part("b", 100, false)];
    r.engine.setSynthParts(parts, patchOf);
    r.engine.prime();
    expect(r.createSynthSequence).toHaveBeenCalledTimes(1);
    expect(r.hooks()?.getParts()).toBe(parts);
    r.hooks()?.noteOn(1, 64, 90, 7.25);
    expect(r.live[1]?.noteOn).toHaveBeenCalledWith(64, 90, 7.25);
    expect(r.live[0]?.noteOn).not.toHaveBeenCalled();
    r.hooks()?.noteOff(1, 64, 7.5);
    expect(r.live[1]?.noteOff).toHaveBeenCalledWith(64, 7.5);
  });

  it("resets and disposes the Sequence", () => {
    const r = rig();
    r.engine.prime();
    r.engine.resetSynthSequence();
    expect(r.seq.reset).toHaveBeenCalledTimes(1);
    r.engine.dispose();
    expect(r.seq.dispose).toHaveBeenCalled();
  });
});
