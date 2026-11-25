// The synth parts' Sequence (synthPlayer.ts). Fake Tone Sequence capturing its callback.
// **Validates: Requirements 6.15, 6.16**
import { describe, expect, it, vi } from "vitest";
import { createSynthSequence, notesAtStep, sceneSteps } from "../../../src/app/engine/synthPlayer";
import * as schedule from "../../../src/app/audio/bounceSchedule";
import type { SynthPart, RollNote } from "../../../src/app/audio/rollNotes";

class FakeSequence {
  static instances: FakeSequence[] = [];
  static get last(): FakeSequence {
    return FakeSequence.instances[FakeSequence.instances.length - 1] as FakeSequence;
  }
  loop: boolean | number = false;
  startedAt: number | null = null;
  disposed = false;
  constructor(
    public callback: (time: number, step: number) => void,
    public events: number[],
    public subdivision: string,
  ) {
    FakeSequence.instances.push(this);
  }
  start(at: number) {
    this.startedAt = at;
    return this;
  }
  dispose() {
    this.disposed = true;
  }
}

const tone = { Sequence: FakeSequence } as never;

function part(bars: 1 | 2 | 3 | 4, notes: RollNote[], mute = false): SynthPart {
  return { patchId: "p", volume: 80, mute, snapMode: "chromatic", bars, notes };
}
const note = (step: number, pitch = 60, length = 2, velocity = 100): RollNote => ({ step, pitch, length, velocity });

function rig(parts: SynthPart[]) {
  const noteOn = vi.fn();
  const noteOff = vi.fn();
  const made = createSynthSequence(tone, { getParts: () => parts, noteOn, noteOff, getStepSeconds: () => 0.125 });
  /** Run `n` ticks, each at time n * 0.125. */
  const run = (n: number, from = 0) => {
    for (let i = from; i < from + n; i++) FakeSequence.last.callback(i * 0.125, i % 16);
  };
  return { made, noteOn, noteOff, run };
}

describe("createSynthSequence", () => {
  it("builds one looping 16-step Sequence at 16n starting at 0, and dispose disposes it", () => {
    const before = FakeSequence.instances.length;
    const { made } = rig([]);
    expect(FakeSequence.instances.length - before).toBe(1);
    const seq = FakeSequence.last;
    expect(seq.events).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(seq.subdivision).toBe("16n");
    expect(seq.loop).toBe(true);
    expect(seq.startedAt).toBe(0);
    made.dispose();
    expect(seq.disposed).toBe(true);
  });

  it("fires noteOn at the passed time and noteOff at time + length * stepSeconds", () => {
    const { noteOn, noteOff, run } = rig([part(1, [note(0, 60, 3, 90), note(4, 64, 1, 70)])]);
    run(5);
    expect(noteOn).toHaveBeenNthCalledWith(1, 0, 60, 90, 0);
    expect(noteOff).toHaveBeenNthCalledWith(1, 0, 60, 0 + 3 * 0.125);
    expect(noteOn).toHaveBeenNthCalledWith(2, 0, 64, 70, 4 * 0.125);
    expect(noteOff).toHaveBeenNthCalledWith(2, 0, 64, 4 * 0.125 + 0.125);
    expect(noteOn).toHaveBeenCalledTimes(2);
  });

  it("uses Tone.Time('16n') for the step length when getStepSeconds is not given", () => {
    const noteOff = vi.fn();
    const t = { Sequence: FakeSequence, Time: () => ({ toSeconds: () => 0.5 }) } as never;
    createSynthSequence(t, { getParts: () => [part(1, [note(0, 60, 2)])], noteOn: vi.fn(), noteOff });
    FakeSequence.last.callback(10, 0);
    expect(noteOff).toHaveBeenCalledWith(0, 60, 11);
  });

  it("a muted part is silent while an unmuted one plays", () => {
    const { noteOn, run } = rig([part(1, [note(0, 50)], true), part(1, [note(0, 70)])]);
    run(1);
    expect(noteOn).toHaveBeenCalledTimes(1);
    expect(noteOn).toHaveBeenCalledWith(1, 70, 100, 0);
  });

  it("a 1-bar roll repeats inside a 2-bar scene", () => {
    const { noteOn, run } = rig([part(1, [note(0, 60)]), part(2, [note(20, 72)])]);
    run(32);
    const steps = (pitch: number) =>
      noteOn.mock.calls.filter((c) => c[1] === pitch).map((c) => Math.round((c[3] as number) / 0.125));
    expect(steps(60)).toEqual([0, 16]);
    expect(steps(72)).toEqual([20]);
  });

  it("the scene wraps after its length, so bar 3 plays like bar 1", () => {
    const { noteOn, run } = rig([part(2, [note(0, 60), note(17, 61)])]);
    run(64);
    expect(noteOn.mock.calls.filter((c) => c[1] === 60)).toHaveLength(2);
    expect(noteOn.mock.calls.filter((c) => c[1] === 61)).toHaveLength(2);
  });

  it("reset() restarts the counter at step 0", () => {
    const { made, noteOn, run } = rig([part(2, [note(0, 60)])]);
    run(5);
    expect(noteOn).toHaveBeenCalledTimes(1);
    made.reset();
    FakeSequence.last.callback(9, 5);
    expect(noteOn).toHaveBeenCalledTimes(2);
    expect(noteOn).toHaveBeenLastCalledWith(0, 60, 100, 9);
  });

  it("an empty scene fires nothing and keeps the counter at 0", () => {
    let parts: SynthPart[] = [];
    const noteOn = vi.fn();
    createSynthSequence(tone, { getParts: () => parts, noteOn, noteOff: vi.fn(), getStepSeconds: () => 0.1 });
    FakeSequence.last.callback(1, 0);
    FakeSequence.last.callback(2, 1);
    parts = [part(1, [note(0, 60)])];
    FakeSequence.last.callback(3, 2);
    expect(noteOn).toHaveBeenCalledTimes(1);
  });

  it("one Sequence per player: many ticks never build another", () => {
    const before = FakeSequence.instances.length;
    const { made, run } = rig([part(1, [note(0)])]);
    run(40);
    made.reset();
    run(40);
    expect(FakeSequence.instances.length - before).toBe(1);
  });
});

describe("re-exports", () => {
  it("notesAtStep and sceneSteps are the bounceSchedule functions", () => {
    expect(notesAtStep).toBe(schedule.notesAtStep);
    expect(sceneSteps).toBe(schedule.sceneSteps);
    expect(sceneSteps([part(1, []), part(3, [])])).toBe(48);
    expect(sceneSteps([])).toBe(16);
  });
});
