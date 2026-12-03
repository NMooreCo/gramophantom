// song-timing part 2: the table's Bar-locked mode, setPhrase(next, at) and stopAt, over the boundary.test.ts fakes.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore, SCHEDULER_INTERVAL_MS } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import { createSongPlayer } from "../../../src/app/engine/songPlayer";
import type { SongTable } from "../../../src/app/engine/songPlayer";
import type { Voice } from "../../../src/app/engine/stretcher";
import type { Track } from "../../../src/app/lib/seance";

const TEMPO = 120; // one Bar = 2 s
const BAR = 240 / TEMPO;

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
  vi.useRealTimers();
});

async function rig() {
  vi.useFakeTimers();
  const raw = { currentTime: 5, destination: {}, createGain: vi.fn(() => ({ gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() })) };
  const ctx = raw as unknown as AudioContext;
  const transport = { bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const voices: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
  const fakeVoice = (): Voice => {
    const v = { start: vi.fn(), stop: vi.fn(), setRate: vi.fn(), dispose: vi.fn(), connect: vi.fn(), position: () => 0 };
    voices.push(v);
    return v as unknown as Voice;
  };
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null };
  const deps: TableDeps = {
    tone: { setContext: vi.fn(), now: () => raw.currentTime, getTransport: () => transport },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list, o) => {
      const buffer = { duration: 60, sampleRate: 44100, numberOfChannels: 1, getChannelData: () => new Float32Array(16) };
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
  engine.onNextBoundary((t) => seen.push(t));
  const runTo = async (t: number): Promise<void> => {
    while (raw.currentTime < t) {
      raw.currentTime = Math.min(t, raw.currentTime + SCHEDULER_INTERVAL_MS / 1000);
      await vi.advanceTimersByTimeAsync(SCHEDULER_INTERVAL_MS);
    }
  };
  const restarts = (): number[] => transport.start.mock.calls.slice(1).map((c) => c[0] as number);
  const at0 = (): number => transport.start.mock.calls[0]?.[0] as number;
  return { engine, raw, transport, voices, seen, runTo, restarts, at0 };
}

describe("Bar-locked mode (song-timing 2)", () => {
  it.each([
    [1.0, 1],
    [1.4, 1],
    [1.5, 2],
    [2.0000001, 2],
    [0.2, 1],
  ])("a phrase of %s Bars loops every %s whole Bars", async (phraseBars, loopBars) => {
    const r = await rig();
    await r.engine.setPhrase({ kind: "voice", start: 3, end: 3 + phraseBars * BAR });
    r.engine.setBarLocked(true);
    r.engine.setLoop(true);
    await r.engine.play();
    await r.runTo(r.at0() + 4 * loopBars * BAR + 0.1);
    expect(r.restarts()).toHaveLength(4);
    r.restarts().forEach((t, i) => expect(t).toBeCloseTo(r.at0() + (i + 1) * loopBars * BAR, 9));
    r.seen.forEach((t, i) => expect(t).toBeCloseTo(r.at0() + (i + 1) * BAR, 9));
    // The pass starts at the loop start, not at 0.
    expect(r.voices.at(-1)!.start.mock.calls[0]).toEqual([r.at0(), 3]);
  });

  it("setPhrase with a Bar line still ahead restarts on it; one already passed restarts on the next", async () => {
    const r = await rig();
    await r.engine.setPhrase({ kind: "voice", start: 0, end: 4 * BAR });
    r.engine.setBarLocked(true);
    r.engine.setLoop(true);
    await r.engine.play();
    await r.runTo(r.at0() + BAR - 0.1); // Bar 1 reported, still ahead
    expect(r.seen).toEqual([r.at0() + BAR]);
    void r.engine.setPhrase({ kind: "voice", start: 10, end: 11 }, r.at0() + BAR);
    expect(r.restarts()).toEqual([r.at0() + BAR]);
    await r.runTo(r.at0() + BAR + 0.5); // now past Bar 1
    void r.engine.setPhrase({ kind: "voice", start: 20, end: 21 }, r.at0() + BAR);
    await r.runTo(r.at0() + 2 * BAR + 0.1);
    expect(r.restarts()).toEqual([r.at0() + BAR, r.at0() + 2 * BAR]);
  });

  it("setPhrase ignores `at` when not Bar-locked or not playing", async () => {
    const r = await rig();
    await r.engine.setPhrase({ kind: "voice", start: 0, end: 4 * BAR }, 99);
    r.engine.setLoop(true);
    await r.engine.play();
    void r.engine.setPhrase({ kind: "voice", start: 1, end: 1 + 4 * BAR }, r.at0() + 0.5);
    expect(r.restarts()).toEqual([]);
  });

  it("stopAt stops on the given time, restarts nothing at or after it, and rewinds to 0", async () => {
    const r = await rig();
    await r.engine.setPhrase({ kind: "voice", start: 0, end: BAR });
    r.engine.setBarLocked(true);
    r.engine.setLoop(true);
    await r.engine.play();
    await r.runTo(r.at0() + 2 * BAR - 0.3); // before the look-ahead reaches Bar line 2
    r.engine.stopAt(r.at0() + 2 * BAR);
    expect(r.transport.stop).toHaveBeenLastCalledWith(r.at0() + 2 * BAR);
    expect(r.engine.getState().playing).toBe(true);
    await r.runTo(r.at0() + 3 * BAR);
    expect(r.engine.getState().playing).toBe(false);
    expect(r.restarts().every((t) => t < r.at0() + 2 * BAR - 1e-9)).toBe(true);
    expect(r.engine.position()).toBe(0);
  });

  it("stopAt with a time already passed stops at once; any stop leaves Bar-locked mode", async () => {
    const r = await rig();
    r.engine.setBarLocked(true);
    await r.engine.play();
    r.engine.stopAt(r.raw.currentTime - 1);
    expect(r.engine.getState().playing).toBe(false);
    // After the stop the table loops by its own rule again: a 1.5-Bar phrase is not rounded.
    await r.engine.setPhrase({ kind: "voice", start: 0, end: 1.5 * BAR });
    r.engine.setLoop(true);
    await r.engine.play();
    const at = r.transport.start.mock.calls.at(-1)![0] as number;
    await r.runTo(at + 1.5 * BAR + 0.1);
    expect(r.transport.start.mock.calls.at(-1)![0]).toBeCloseTo(at + 1.5 * BAR, 9);
  });
});

describe("song player with and without the timed members (song-timing 2)", () => {
  const fake = (withTimed: boolean) => {
    let cb: ((t: number) => void) | null = null;
    const calls: string[] = [];
    const table: SongTable = {
      play: async () => undefined,
      stop: () => calls.push("stop"),
      seek: (s) => calls.push(`seek ${s}`),
      setLoop: () => undefined,
      getState: () => ({ playing: false, tempo: TEMPO }) as ReturnType<SongTable["getState"]>,
      onNextBoundary: (f) => {
        cb = f;
        return () => {
          cb = null;
        };
      },
      ...(withTimed
        ? { setBarLocked: (on: boolean) => calls.push(`locked ${on}`), stopAt: (at: number) => calls.push(`stopAt ${at}`) }
        : {}),
    };
    return { table, calls, bar: (t: number) => cb?.(t) };
  };
  const scenes = [null];
  const song = [{ sceneIndex: 0, bars: 1 }];

  it("locks the Bar grid for the song and stops on the last Bar line", async () => {
    const f = fake(true);
    const p = createSongPlayer({ table: f.table, applyNow: () => undefined, getSong: () => song, getScenes: () => scenes, announce: () => undefined });
    await p.playSong();
    expect(f.calls).toContain("locked true");
    f.bar(12);
    expect(f.calls.at(-1)).toBe("stopAt 12");
    expect(f.calls).not.toContain("stop");
  });

  it("falls back to stop and seek(0) for a table without stopAt", async () => {
    const f = fake(false);
    const p = createSongPlayer({ table: f.table, applyNow: () => undefined, getSong: () => song, getScenes: () => scenes, announce: () => undefined });
    await p.playSong();
    f.bar(12);
    expect(f.calls.slice(-2)).toEqual(["stop", "seek 0"]);
  });

  it("stopSong leaves Bar-locked mode", async () => {
    const f = fake(true);
    const p = createSongPlayer({ table: f.table, applyNow: () => undefined, getSong: () => song, getScenes: () => scenes, announce: () => undefined });
    await p.playSong();
    p.stopSong();
    expect(f.calls).toContain("locked false");
  });
});
