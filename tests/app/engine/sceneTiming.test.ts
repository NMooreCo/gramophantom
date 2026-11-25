// Scene content changes land at the boundary's audio time, not when the scheduler tick runs.
// Fakes only. Covers tableCore's timed getters, synthPlayer.resetAt, sceneApplier and songPlayer.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableCore } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import { createSynthSequence } from "../../../src/app/engine/synthPlayer";
import { createSceneApplier } from "../../../src/app/engine/sceneApplier";
import type { SceneTable } from "../../../src/app/engine/sceneApplier";
import { createSongPlayer } from "../../../src/app/engine/songPlayer";
import type { SongTable } from "../../../src/app/engine/songPlayer";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import { emptyPattern } from "../../../src/app/audio/grid";
import type { Pattern } from "../../../src/app/audio/grid";
import type { PadStepRow } from "../../../src/app/audio/padStepRow";
import type { RollNote, SynthPart } from "../../../src/app/audio/rollNotes";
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

type Getter<T> = (time?: number) => T;

function tableRig() {
  const ctx = { currentTime: 3, state: "running", destination: {}, createGain: vi.fn(fakeGain) } as unknown as AudioContext;
  const got: { pattern?: Getter<Pattern>; row?: Getter<PadStepRow>; parts?: Getter<readonly SynthPart[]> } = {};
  const seq = { reset: vi.fn(), resetAt: vi.fn(), dispose: vi.fn() };
  const track: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/a.mp3", bytes: 1 }], tempoBpm: null };
  const deps = {
    tone: { setContext: vi.fn(), now: () => 3, getTransport: () => ({ bpm: { value: 0 }, start: vi.fn(), stop: vi.fn() }) },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list: readonly Track[]) => list.map((t) => ({ kind: t.kind, status: "unavailable" as const })),
    createBufferVoice: vi.fn(),
    createStretchVoice: async () => {
      throw new Error("x");
    },
    createKit: (_d: unknown, getPattern: Getter<Pattern>) => {
      got.pattern = getPattern;
      return { dispose: vi.fn() };
    },
    renderSlices: async () => [],
    createPadSequence: (getRow: Getter<PadStepRow>) => {
      got.row = getRow;
      return { dispose: vi.fn() };
    },
    createSynthSequence: (getParts: Getter<readonly SynthPart[]>) => {
      got.parts = getParts;
      return seq;
    },
  } as unknown as TableDeps;
  const engine = createTableCore(deps, { tracks: [track] });
  engines.push(engine);
  engine.prime();
  return { engine, got, seq, ctx };
}

const patternWithKick = (): Pattern => emptyPattern().map((v, i) => (i === 0 ? v.map((_, s) => s === 0) : v));
const part = (): SynthPart => ({ patchId: "p", volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes: [] });

describe("timed scene content", () => {
  it("a pattern set with `at` is seen only by steps at or after `at`", () => {
    const r = tableRig();
    const next = patternWithKick();
    r.engine.setPattern(next, 10);
    expect(r.got.pattern?.(9.9)).not.toBe(next);
    expect(r.got.pattern?.(10)).toBe(next);
    expect(r.got.pattern?.(9.99999)).toBe(next); // epsilon, and it stays promoted
  });

  it("a pattern set without `at` is immediate", () => {
    const r = tableRig();
    const next = patternWithKick();
    r.engine.setPattern(next);
    expect(r.got.pattern?.(0)).toBe(next);
  });

  it("the pad row follows `at`", () => {
    const r = tableRig();
    const row: PadStepRow = Array.from({ length: 16 }, (_, i) => (i === 0 ? { bank: "b1", pad: 0 } : null));
    r.engine.setPadSteps(row, 5);
    expect(r.got.row?.(4.5)).not.toBe(row);
    expect(r.got.row?.(5.2)).toBe(row);
  });

  it("the synth parts follow `at`", () => {
    const r = tableRig();
    const parts = [part()];
    r.engine.setSynthParts(parts, () => null, 8);
    expect(r.got.parts?.(7.9)).toEqual([]);
    expect(r.got.parts?.(8)).toBe(parts);
  });

  it("resetSynthSequence forwards `at` to resetAt, and reset without it", () => {
    const r = tableRig();
    r.engine.resetSynthSequence(12);
    expect(r.seq.resetAt).toHaveBeenCalledWith(12);
    r.engine.resetSynthSequence();
    expect(r.seq.reset).toHaveBeenCalledTimes(1);
  });

  it("setMix with `at` starts the lane gain change at `at`", () => {
    const r = tableRig();
    r.engine.setMix({ solo: [], mute: ["voice"] }, 9);
    const gains = (r.ctx.createGain as unknown as ReturnType<typeof vi.fn>).mock.results.map((x) => x.value);
    const calls = gains.flatMap((g) => g.gain.setTargetAtTime.mock.calls as number[][]);
    expect(calls.some((c) => c[1] === 9)).toBe(true);
  });
});

describe("synthPlayer resetAt", () => {
  class FakeSequence {
    static last: FakeSequence;
    constructor(public callback: (time: number, step: number) => void) {
      FakeSequence.last = this;
    }
    loop = false;
    start() {
      return this;
    }
    dispose() {}
  }
  it("restarts the counter on the first step whose time is at or after `at`", () => {
    const note: RollNote = { step: 0, pitch: 60, length: 1, velocity: 100 };
    const long: SynthPart = { ...part(), bars: 2, notes: [note, { ...note, step: 16, pitch: 72 }] };
    const noteOn = vi.fn();
    const made = createSynthSequence({ Sequence: FakeSequence } as never, {
      getParts: () => [long],
      noteOn,
      noteOff: vi.fn(),
      getStepSeconds: () => 0.125,
    });
    const tick = (i: number) => FakeSequence.last.callback(i * 0.125, i % 16);
    tick(0); // counter step 0
    tick(1); // step 1
    made.resetAt(0.25); // before the step at 0.25
    tick(2); // time 0.25: restarts, plays step 0 again
    expect(noteOn.mock.calls.map((c) => c[1])).toEqual([60, 60]);
    tick(3);
    expect(made.sequence).toBeDefined();
  });

  it("does not restart on steps before `at`", () => {
    const note: RollNote = { step: 0, pitch: 60, length: 1, velocity: 100 };
    const p: SynthPart = { ...part(), bars: 2, notes: [note, { ...note, step: 2, pitch: 72 }] };
    const noteOn = vi.fn();
    const made = createSynthSequence({ Sequence: FakeSequence } as never, {
      getParts: () => [p],
      noteOn,
      noteOff: vi.fn(),
      getStepSeconds: () => 0.125,
    });
    const tick = (i: number) => FakeSequence.last.callback(i * 0.125, i % 16);
    tick(0);
    tick(1);
    made.resetAt(0.5);
    tick(2); // time 0.25 < 0.5: counter continues, plays step 2 (pitch 72)
    expect(noteOn.mock.calls.map((c) => c[1])).toEqual([60, 72]);
  });
});

describe("boundary time reaches the engine", () => {
  it("sceneApplier passes the boundary time to every timed call", async () => {
    const calls: Array<[string, unknown]> = [];
    let cb: ((t: number) => void) | undefined;
    const table = {
      getState: () => ({ playing: true, tracks: [] }),
      onNextBoundary: (c: (t: number) => void) => {
        cb = c;
        return () => undefined;
      },
      setMix: (_m: unknown, at?: number) => calls.push(["setMix", at]),
      lockTrack: async () => undefined,
      unlockTrack: async () => undefined,
      setPhrase: async () => "ok",
      setPattern: (_p: unknown, at?: number) => calls.push(["setPattern", at]),
      setPadSteps: (_r: unknown, at?: number) => calls.push(["setPadSteps", at]),
      setSynthParts: (_p: unknown, _r: unknown, at?: number) => calls.push(["setSynthParts", at]),
      resetSynthSequence: (at?: number) => calls.push(["resetSynthSequence", at]),
    } as unknown as SceneTable;
    const applier = createSceneApplier({
      table,
      laneKinds: ["voice"],
      withheldKinds: [],
      resolvePatch: () => null,
      getDuration: () => 10,
      announce: () => undefined,
    });
    applier.apply(emptyScene("A"), 0);
    cb?.(42.5);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(calls.map((c) => c[0])).toEqual(["setMix", "setPattern", "setPadSteps", "setSynthParts", "resetSynthSequence"]);
    expect(calls.every((c) => c[1] === 42.5)).toBe(true);
  });

  it("sceneApplier passes no time when stopped", async () => {
    const calls: Array<unknown> = [];
    const table = {
      getState: () => ({ playing: false, tracks: [] }),
      onNextBoundary: () => () => undefined,
      setMix: (_m: unknown, at?: number) => calls.push(at),
      lockTrack: async () => undefined,
      unlockTrack: async () => undefined,
      setPhrase: async () => "ok",
      setPattern: (_p: unknown, at?: number) => calls.push(at),
      setPadSteps: (_r: unknown, at?: number) => calls.push(at),
      setSynthParts: (_p: unknown, _r: unknown, at?: number) => calls.push(at),
      resetSynthSequence: (at?: number) => calls.push(at),
    } as unknown as SceneTable;
    const applier = createSceneApplier({
      table,
      laneKinds: ["voice"],
      withheldKinds: [],
      resolvePatch: () => null,
      getDuration: () => 10,
      announce: () => undefined,
    });
    applier.apply(emptyScene("A"), 0);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(5);
    expect(calls.every((a) => a === undefined)).toBe(true);
  });

  it("songPlayer passes atTime to applyNow at a section boundary", async () => {
    let cb: ((t: number) => void) | undefined;
    const table = {
      play: async () => undefined,
      stop: () => undefined,
      seek: () => undefined,
      setLoop: () => undefined,
      getState: () => ({ playing: false }),
      onNextBoundary: (c: (t: number) => void) => {
        cb = c;
        return () => undefined;
      },
    } as unknown as SongTable;
    const applyNow = vi.fn();
    const player = createSongPlayer({
      table,
      applyNow,
      getSong: () => [
        { sceneIndex: 0, bars: 1 },
        { sceneIndex: 1, bars: 1 },
      ],
      getScenes: () => [emptyScene("A"), emptyScene("B")],
      announce: () => undefined,
    });
    await player.playSong(0);
    expect(applyNow).toHaveBeenCalledTimes(1);
    expect(applyNow.mock.calls[0]).toHaveLength(2); // the start applies at once
    cb?.(7.25);
    expect(applyNow).toHaveBeenCalledTimes(2);
    expect(applyNow.mock.calls[1]?.[1]).toBe(1);
    expect(applyNow.mock.calls[1]?.[2]).toBe(7.25);
    player.dispose();
  });
});
