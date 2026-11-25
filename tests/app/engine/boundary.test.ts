// Bar boundaries from the table engine's scheduler tick (task 4.1): every Bar of the transport,
// loop on or off, counted from the last play, seek or loop restart. Same fakes as table.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore, SCHEDULER_INTERVAL_MS, SWAP_LEAD } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { Voice } from "../../../src/app/engine/stretcher";
import type { Track } from "../../../src/app/lib/seance";

const TEMPO = 180; // one Bar = 240 / 180 s
const BAR = 240 / TEMPO;

function fakeVoice(): Voice {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    setRate: vi.fn(),
    dispose: vi.fn(),
    connect: vi.fn(),
    position: () => 0,
  } as unknown as Voice;
}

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
  vi.useRealTimers();
});

async function rig() {
  vi.useFakeTimers();
  const raw = { currentTime: 5, destination: {}, createGain: vi.fn(fakeGain) };
  const ctx = raw as unknown as AudioContext;
  const transport = { bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null };
  const deps: TableDeps = {
    tone: { setContext: vi.fn(), now: () => raw.currentTime, getTransport: () => transport },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list, o) => {
      const buffer = { duration: 4, sampleRate: 44100, numberOfChannels: 1, getChannelData: () => new Float32Array(16) };
      const out = list.map((t: Track) => ({ kind: t.kind, status: "ready" as const, buffer: buffer as unknown as AudioBuffer, format: "mp3" as const }));
      out.forEach((r) => o.onSettled?.(r));
      return out;
    },
    createBufferVoice: fakeVoice,
    createStretchVoice: async () => fakeVoice(),
    createKit: () => ({ dispose: vi.fn() }),
    renderSlices: async () => [],
  };
  const engine = createTableCore(deps, { tracks: [track], sessionTempo: TEMPO });
  engines.push(engine);
  await engine.whenLoaded();
  const seen: number[] = [];
  const off = engine.onNextBoundary((t) => seen.push(t));
  /** Moves the clock to `t` in scheduler-sized steps, so each tick sees a real step. */
  const runTo = (t: number): void => {
    while (raw.currentTime < t) {
      raw.currentTime = Math.min(t, raw.currentTime + SCHEDULER_INTERVAL_MS / 1000);
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
    }
  };
  return { engine, raw, transport, seen, off, runTo };
}

describe("table engine: Bar boundaries", () => {
  it("fires at each bar time from the start with the loop off, once each", async () => {
    const r = await rig();
    await r.engine.play();
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    r.runTo(at + 2.9);
    expect(r.seen).toHaveLength(2);
    expect(r.seen[0]).toBeCloseTo(at + BAR, 9);
    expect(r.seen[1]).toBeCloseTo(at + 2 * BAR, 9);
  });

  it("fires at bar times with the loop on, and a loop restart counts as the boundary once", async () => {
    const r = await rig();
    r.engine.setLoop(true); // 4 s stem at 180 bpm: 3 bars, a 4 s loop
    await r.engine.play();
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    r.runTo(at + 5.6);
    expect(r.seen).toHaveLength(4);
    [1, 2, 3, 4].forEach((k, i) => expect(r.seen[i]).toBeCloseTo(at + k * BAR, 9));
    expect(r.engine.getState().playing).toBe(true);
  });

  it("counts bars from the seek position in time", async () => {
    const r = await rig();
    await r.engine.play();
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    r.runTo(at + 0.5);
    r.engine.seek(1);
    const seekAt = r.raw.currentTime + SWAP_LEAD;
    r.runTo(seekAt + 2);
    expect(r.seen).toHaveLength(1);
    expect(r.seen[0]).toBeCloseTo(seekAt + BAR, 9);
  });

  it("re-anchors from the current bar when the tempo changes", async () => {
    const r = await rig();
    await r.engine.play();
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    r.runTo(at + BAR + 0.5); // Bar 1 reported; halfway through Bar 2
    r.engine.setTempo(120); // bars are now 2 s long
    r.runTo(at + BAR + 2.2);
    expect(r.seen).toHaveLength(2);
    expect(r.seen[1]).toBeCloseTo(at + BAR + 2, 9);
  });

  it("stops reporting after unsubscribe", async () => {
    const r = await rig();
    await r.engine.play();
    const at = r.transport.start.mock.calls[0]?.[0] as number;
    r.runTo(at + BAR + 0.1);
    expect(r.seen).toHaveLength(1);
    r.off();
    r.runTo(at + 2.9);
    expect(r.seen).toHaveLength(1);
  });
});
