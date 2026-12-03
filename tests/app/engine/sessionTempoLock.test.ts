// song-timing part 1 (2.2): a table built at the song's tempo locks a Lane against that tempo, the rule the séance
// uses, so a mustStretch Lane on the Song_Page is stretched to the song and not to 90 BPM.
import { afterEach, describe, expect, it, vi } from "vitest";
import { lockFor } from "../../../src/app/audio/tempo";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { Voice } from "../../../src/app/engine/stretcher";
import type { Track } from "../../../src/app/lib/seance";

function fakeVoice(): Voice {
  return { start: vi.fn(), stop: vi.fn(), setRate: vi.fn(), dispose: vi.fn(), connect: vi.fn(), position: () => 0 } as unknown as Voice;
}
const fakeGain = () => ({
  gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
  connect: vi.fn(),
  disconnect: vi.fn(),
});

const engines: TableEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.dispose();
});

async function engineAt(sessionTempo: number | undefined): Promise<TableEngine> {
  const raw = { currentTime: 1, destination: {}, createGain: vi.fn(fakeGain) };
  const ctx = raw as unknown as AudioContext;
  const transport = { bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: 100 };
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
  const engine = createTableCore(deps, sessionTempo === undefined ? { tracks: [track] } : { tracks: [track], sessionTempo });
  engines.push(engine);
  await engine.whenLoaded();
  return engine;
}

describe("table engine: lock at the session tempo it was built with (song-timing 1)", () => {
  it("locks a Lane against 118 when built at 118", async () => {
    const e = await engineAt(118);
    expect(e.getState().tempo).toBe(118);
    await e.lockTrack("voice");
    expect(e.getState().tracks[0]?.lock?.rate).toBeCloseTo(lockFor(100, 118)!.rate, 9);
  });

  it("still locks against 90 when built with no tempo", async () => {
    const e = await engineAt(undefined);
    expect(e.getState().tempo).toBe(90);
    await e.lockTrack("voice");
    expect(e.getState().tracks[0]?.lock?.rate).toBeCloseTo(lockFor(100, 90)!.rate, 9);
  });
});
