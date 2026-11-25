import { describe, expect, it } from "vitest";
import { scheduleScene, scheduleSong } from "../../../src/app/audio/bounceSchedule.js";
import type { ScheduledEvent } from "../../../src/app/audio/bounceSchedule.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { emptyBank } from "../../../src/app/audio/padBank.js";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { RollNote, SynthPart } from "../../../src/app/audio/rollNotes.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";

const TEMPO = 120;
const STEP = 0.125; // 60 / (120 * 4)
const BAR = 16 * STEP; // 2 s

function part(bars: 1 | 2 | 3 | 4, notes: RollNote[]): SynthPart {
  return { patchId: "p", volume: 80, mute: false, snapMode: "chromatic", bars, notes };
}

function note(step: number, length = 1, pitch = 60): RollNote {
  return { pitch, step, length, velocity: 100 };
}

function withKick(scene: Scene, steps: number[]): Scene {
  const pattern = scene.pattern.map((row) => [...row]);
  for (const s of steps) (pattern[0] as boolean[])[s] = true;
  return { ...scene, pattern };
}

function times(events: ScheduledEvent[], kind: ScheduledEvent["kind"]): number[] {
  return events.filter((e) => e.kind === kind).map((e) => e.atSeconds);
}

describe("scheduleScene", () => {
  it("places events at step * 0.125 s at 120 BPM", () => {
    const scene = withKick(emptyScene("A"), [0, 4, 8]);
    const s = scheduleScene(scene, 1, TEMPO);
    expect(times(s.events, "drum")).toEqual([0, 4 * STEP, 8 * STEP]);
    expect(s.totalSeconds).toBeCloseTo(BAR, 10);
    expect(s.sections).toEqual([{ atSeconds: 0, sectionIndex: 0, sceneIndex: 0 }]);
  });

  it("repeats drums and the pad row every bar", () => {
    const padSteps = Array.from({ length: 16 }, () => null as { bank: string; pad: number } | null);
    padSteps[2] = { bank: "b1", pad: 2 };
    const scene = {
      ...withKick(emptyScene("A"), [0]),
      phrase: { kind: "voice", start: 0, end: 1 },
      padSteps,
    };
    const s = scheduleScene(scene, 3, TEMPO);
    expect(times(s.events, "drum")).toEqual([0, BAR, 2 * BAR]);
    expect(times(s.events, "pad")).toEqual([2 * STEP, BAR + 2 * STEP, 2 * BAR + 2 * STEP]);
    const pads = s.events.filter((e) => e.kind === "pad");
    expect(pads.every((e) => e.kind === "pad" && e.bankId === "b1" && e.padIndex === 2)).toBe(true);
  });

  it("keeps pads silent when the Pad they point at is empty (the-program: pads need no phrase)", () => {
    const padSteps = Array.from({ length: 16 }, () => null as { bank: string; pad: number } | null);
    padSteps[0] = { bank: "b1", pad: 0 };
    const scene = { ...emptyScene("A"), padSteps, parts: [part(1, [note(0)])] };
    const s = scheduleScene(scene, 1, TEMPO, { banks: [emptyBank("b1", "Bank A")] });
    expect(times(s.events, "pad")).toEqual([]);
    expect(times(s.events, "synth")).toEqual([0]);
  });

  it("repeats synth parts every sceneLengthBars", () => {
    // Longest part is 2 bars, so the scene is 2 bars; a 1-bar part still repeats within its own length.
    const scene = {
      ...emptyScene("A"),
      parts: [part(2, [note(0), note(20)]), part(1, [note(4, 1, 72)])],
    };
    const s = scheduleScene(scene, 4, TEMPO);
    const long = s.events.filter((e) => e.kind === "synth" && e.partIndex === 0).map((e) => e.atSeconds);
    expect(long).toEqual([0, 20 * STEP, 32 * STEP, 52 * STEP]);
    const short = s.events.filter((e) => e.kind === "synth" && e.partIndex === 1).map((e) => e.atSeconds);
    expect(short).toEqual([4 * STEP, 20 * STEP, 36 * STEP, 52 * STEP]);
  });

  it("cuts a synth note at the section end", () => {
    const scene = { ...emptyScene("A"), parts: [part(1, [note(14, 6), note(0, 2)])] };
    const s = scheduleScene(scene, 1, TEMPO);
    const synth = s.events.filter((e) => e.kind === "synth");
    expect(synth).toHaveLength(2);
    const [first, last] = synth;
    expect(first?.kind === "synth" && first.durationSeconds).toBeCloseTo(2 * STEP, 10);
    expect(last?.kind === "synth" && last.durationSeconds).toBeCloseTo(2 * STEP, 10);
    expect(last?.atSeconds).toBeCloseTo(14 * STEP, 10);
  });

  it("skips muted parts", () => {
    const muted = { ...part(1, [note(0)]), mute: true };
    const s = scheduleScene({ ...emptyScene("A"), parts: [muted], phrase: null }, 1, TEMPO);
    expect(s.events).toEqual([]);
  });

  it("returns events sorted by time", () => {
    const scene = {
      ...withKick(emptyScene("A"), [0, 5, 15]),
      parts: [part(1, [note(3), note(9), note(1)])],
    };
    const s = scheduleScene(scene, 2, TEMPO);
    const t = s.events.map((e) => e.atSeconds);
    expect(t).toEqual([...t].sort((a, b) => a - b));
    expect(t.length).toBeGreaterThan(0);
  });

  it("gives nothing for an empty scene, a bad tempo or bad bars", () => {
    expect(scheduleScene(emptyScene("A"), 2, TEMPO).events).toEqual([]);
    expect(scheduleScene(emptyScene("A"), 2, TEMPO).totalSeconds).toBeCloseTo(2 * BAR, 10);
    expect(scheduleScene(withKick(emptyScene("A"), [0]), 1, 0)).toEqual({ events: [], sections: [], totalSeconds: 0 });
    expect(scheduleScene(withKick(emptyScene("A"), [0]), 0, TEMPO).events).toEqual([]);
  });
});

describe("scheduleSong", () => {
  const a = withKick(emptyScene("A"), [0]);
  const b: Scene = { ...emptyScene("B"), parts: [part(1, [note(0, 32)])] };
  const slots: SceneSlot[] = [a, b, null, emptyScene("D")];

  it("gives section boundaries and totalSeconds", () => {
    const song: Song = [
      { sceneIndex: 0, bars: 2 },
      { sceneIndex: 1, bars: 1 },
      { sceneIndex: 0, bars: 3 },
    ];
    const s = scheduleSong(song, slots, TEMPO);
    expect(s.sections).toEqual([
      { atSeconds: 0, sectionIndex: 0, sceneIndex: 0 },
      { atSeconds: 2 * BAR, sectionIndex: 1, sceneIndex: 1 },
      { atSeconds: 3 * BAR, sectionIndex: 2, sceneIndex: 0 },
    ]);
    expect(s.totalSeconds).toBeCloseTo(6 * BAR, 10);
    expect(times(s.events, "drum")).toEqual([0, BAR, 3 * BAR, 4 * BAR, 5 * BAR]);
  });

  it("clips a long synth note at the end of its section", () => {
    const song: Song = [
      { sceneIndex: 1, bars: 1 },
      { sceneIndex: 0, bars: 1 },
    ];
    const s = scheduleSong(song, slots, TEMPO);
    const synth = s.events.find((e) => e.kind === "synth");
    expect(synth?.kind === "synth" && synth.durationSeconds).toBeCloseTo(BAR, 10);
  });

  it("restarts the scene counter at each section", () => {
    const c: Scene = { ...emptyScene("C"), parts: [part(2, [note(0)])] };
    const song: Song = [
      { sceneIndex: 0, bars: 1 },
      { sceneIndex: 1, bars: 1 },
    ];
    const s = scheduleSong(song, [c, c], TEMPO);
    expect(times(s.events, "synth")).toEqual([0, BAR]);
  });

  it("gives no events for an empty song", () => {
    expect(scheduleSong([], slots, TEMPO)).toEqual({ events: [], sections: [], totalSeconds: 0 });
  });

  it("gives no events for empty or null scenes, but their sections still take time", () => {
    const song: Song = [
      { sceneIndex: 2, bars: 2 },
      { sceneIndex: 3, bars: 1 },
      { sceneIndex: 7, bars: 1 },
    ];
    const s = scheduleSong(song, slots, TEMPO);
    expect(s.events).toEqual([]);
    expect(s.sections.map((x) => x.atSeconds)).toEqual([0, 2 * BAR, 3 * BAR]);
    expect(s.totalSeconds).toBeCloseTo(4 * BAR, 10);
  });

  it("sorts events by time across sections", () => {
    const song: Song = [
      { sceneIndex: 1, bars: 2 },
      { sceneIndex: 0, bars: 2 },
    ];
    const s = scheduleSong(song, slots, TEMPO);
    const t = s.events.map((e) => e.atSeconds);
    expect(t).toEqual([...t].sort((x, y) => x - y));
  });

  it("returns an empty schedule for an invalid tempo", () => {
    expect(scheduleSong([{ sceneIndex: 0, bars: 1 }], slots, -5)).toEqual({ events: [], sections: [], totalSeconds: 0 });
  });
});

describe("scheduleSong section overrides (Requirement 21)", () => {
  const scene: Scene = {
    ...withKick(emptyScene("A"), [0, 8]),
    parts: [part(1, [note(0)]), part(1, [note(4, 1, 72)])],
  };
  const kickTimes = (s: { events: ScheduledEvent[] }) => times(s.events, "drum");

  it("gives the same events for no overrides field as before", () => {
    const plain: Song = [{ sceneIndex: 0, bars: 3 }];
    const explicit: Song = [{ sceneIndex: 0, bars: 3, overrides: undefined }];
    expect(scheduleSong(explicit, [scene], TEMPO)).toEqual(scheduleSong(plain, [scene], TEMPO));
  });

  it("removes drum events when drums are off", () => {
    const s = scheduleSong([{ sceneIndex: 0, bars: 2, overrides: { drumsOff: true } }], [scene], TEMPO);
    expect(kickTimes(s)).toEqual([]);
    expect(times(s.events, "synth")).toHaveLength(4);
  });

  it("removes a muted part's synth events and keeps the other part", () => {
    const s = scheduleSong([{ sceneIndex: 0, bars: 2, overrides: { mutedParts: [0, 3] } }], [scene], TEMPO);
    const parts = s.events.flatMap((e) => (e.kind === "synth" ? [e.partIndex] : []));
    expect(parts).toEqual([1, 1]);
    expect(kickTimes(s)).toEqual([0, 8 * STEP, BAR, BAR + 8 * STEP]);
  });

  it("plays the fill in the last bar only", () => {
    const s = scheduleSong([{ sceneIndex: 0, bars: 2, overrides: { fill: 12345 } }], [scene], TEMPO);
    const drums = s.events.filter((e) => e.kind === "drum");
    const first = drums.filter((e) => e.atSeconds < BAR).map((e) => e.atSeconds);
    expect(first).toEqual([0, 8 * STEP]);
    const last = drums.filter((e) => e.atSeconds >= BAR);
    expect(last.length).toBeGreaterThan(0);
    // The fill keeps Steps 0 to 7 of the pattern and replaces Step 8 (the kick there) with snare and clap hits.
    expect(last.some((e) => e.kind === "drum" && e.voice === "kick" && e.atSeconds === BAR + 8 * STEP)).toBe(false);
    expect(last.some((e) => e.atSeconds >= BAR + 12 * STEP)).toBe(true);
  });
});
