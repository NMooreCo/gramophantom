// The Pad_Step_Row's Sequence (padStepPlayer.ts) and its wiring in the table core (setPadSteps).
// Fakes only: a Tone with a Sequence class that captures its callback, and the table-core fakes.
// **Validates: Requirements 3.3, 3.4, 9.5**
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPadSequence, padIndexOf } from "../../../src/app/engine/padStepPlayer";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { PadStepRow } from "../../../src/app/audio/padStepRow";
import type { StemResult } from "../../../src/app/engine/stems";
import type { Track } from "../../../src/app/lib/seance";

function row(cells: Record<number, number>): PadStepRow {
  return Array.from({ length: 16 }, (_, i) => cells[i] ?? null);
}

class FakeSequence {
  static last: FakeSequence | null = null;
  loop: boolean | number = false;
  startedAt: number | null = null;
  disposed = false;
  constructor(
    public callback: (time: number, step: number) => void,
    public events: number[],
    public subdivision: string,
  ) {
    FakeSequence.last = this;
  }
  start(at: number) {
    this.startedAt = at;
    return this;
  }
  dispose() {
    this.disposed = true;
  }
}

describe("createPadSequence", () => {
  it("builds one looping 16-step Sequence at 16n starting at transport time 0", () => {
    const tone = { Sequence: FakeSequence } as never;
    const made = createPadSequence(tone, () => row({}), vi.fn());
    const seq = FakeSequence.last as FakeSequence;
    expect(seq.events).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(seq.subdivision).toBe("16n");
    expect(seq.loop).toBe(true);
    expect(seq.startedAt).toBe(0);
    made.dispose();
    expect(seq.disposed).toBe(true);
  });

  it("fires the step's pad (number 1..8 becomes index 0..7) at the time the Sequence passes in", () => {
    const fire = vi.fn();
    createPadSequence({ Sequence: FakeSequence } as never, () => row({ 0: 1, 5: 8 }), fire);
    const seq = FakeSequence.last as FakeSequence;
    seq.callback(12.5, 0);
    seq.callback(12.75, 5);
    expect(fire).toHaveBeenNthCalledWith(1, 0, 12.5);
    expect(fire).toHaveBeenNthCalledWith(2, 7, 12.75);
  });

  it("fires nothing on empty steps, and reads the row afresh each step", () => {
    const fire = vi.fn();
    let current = row({});
    createPadSequence({ Sequence: FakeSequence } as never, () => current, fire);
    const seq = FakeSequence.last as FakeSequence;
    seq.callback(1, 3);
    expect(fire).not.toHaveBeenCalled();
    current = row({ 3: 2 });
    seq.callback(2, 3);
    expect(fire).toHaveBeenCalledWith(1, 2);
  });

  it("padIndexOf ignores cells outside 1..8", () => {
    expect([padIndexOf(null), padIndexOf(0), padIndexOf(9), padIndexOf(1.5)]).toEqual([null, null, null, null]);
    expect(padIndexOf(4)).toBe(3);
  });
});

// ---- table core wiring ----

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

function buffer(duration: number): AudioBuffer {
  return {
    duration,
    sampleRate: 44100,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(16),
  } as unknown as AudioBuffer;
}

function gainNode() {
  return {
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function tableRig() {
  const starts: number[] = [];
  const ctx = {
    currentTime: 5,
    destination: {},
    createGain: vi.fn(gainNode),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      onended: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: (t: number) => starts.push(t),
      stop: vi.fn(),
    })),
  } as unknown as AudioContext;
  const tracks: Track[] = [
    { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null },
  ];
  let fire: ((index: number, time: number) => void) | null = null;
  let getRow: (() => PadStepRow) | null = null;
  const deps: TableDeps = {
    tone: {
      setContext: vi.fn(),
      now: () => 5,
      getTransport: () => ({ bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() }),
    },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list, o) => {
      const out: StemResult[] = list.map((t: Track) => ({
        kind: t.kind,
        status: "ready" as const,
        buffer: buffer(4),
        format: "mp3" as const,
      }));
      out.forEach((r) => o.onSettled?.(r));
      return out;
    },
    createBufferVoice: () => ({ start: vi.fn(), stop: vi.fn(), setRate: vi.fn(), dispose: vi.fn(), connect: vi.fn(), position: () => 0 }) as never,
    createStretchVoice: async () => {
      throw new Error("no");
    },
    createKit: () => ({ dispose: vi.fn() }),
    createPadSequence: (g, f) => {
      getRow = g;
      fire = f;
      return { dispose: vi.fn() };
    },
    renderSlices: async () => Array.from({ length: 8 }, () => buffer(0.1)),
    rerenderDebounceMs: 5,
  };
  const engine = createTableCore(deps, { tracks });
  engines.push(engine);
  return { engine, starts, fire: (i: number, t: number) => fire?.(i, t), row: () => getRow?.() };
}

describe("table core: setPadSteps", () => {
  it("is built in prime and reads the row given to setPadSteps", async () => {
    const r = tableRig();
    await r.engine.whenLoaded();
    r.engine.prime();
    r.engine.setPadSteps(row({ 2: 3 }));
    expect(r.row()?.[2]).toBe(3);
  });

  it("starts the pad source at the Sequence's time, not now", async () => {
    const r = tableRig();
    await r.engine.whenLoaded();
    expect(await r.engine.setPhrase({ kind: "voice", start: 0, end: 1 })).toBe("ok");
    r.fire(0, 5.15);
    expect(r.starts).toEqual([5.15]);
  });

  it("fires nothing with no Phrase_Selection, or with pads not ready", async () => {
    const r = tableRig();
    await r.engine.whenLoaded();
    r.engine.prime();
    r.fire(0, 5.15);
    expect(r.starts).toEqual([]);
    await r.engine.setPhrase({ kind: "voice", start: 0, end: 1 });
    await r.engine.setPhrase(null);
    r.fire(1, 5.2);
    expect(r.starts).toEqual([]);
  });

  it("a table without createPadSequence still primes and accepts setPadSteps", async () => {
    const r = tableRig();
    r.engine.setPadSteps(row({}));
    r.engine.prime();
    expect(r.engine.getState().playing).toBe(false);
  });
});
