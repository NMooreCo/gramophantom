import { describe, expect, it } from "vitest";
import { scheduleSong } from "../../../src/app/audio/bounceSchedule.js";
import { STEPS, emptyPattern, stepSeconds, voicesAt } from "../../../src/app/audio/grid.js";
import type { Pattern } from "../../../src/app/audio/grid.js";
import { makeFill } from "../../../src/app/audio/drumFill.js";
import type { RollNote, SynthPart } from "../../../src/app/audio/rollNotes.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel.js";
import { sectionBarPlan } from "../../../src/app/audio/songTimeline.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { createSongPlayer } from "../../../src/app/engine/songPlayer.js";
import type { SongTable } from "../../../src/app/engine/songPlayer.js";

const TEMPO = 120;

function part(notes: RollNote[]): SynthPart {
  return { patchId: "p", volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes };
}

const kicks: Pattern = emptyPattern().map((row, v) => (v === 0 ? row.map((_, s) => s % 4 === 0) : [...row]));
const scene: Scene = {
  ...emptyScene("A"),
  pattern: kicks,
  parts: [part([{ pitch: 60, step: 0, length: 1, velocity: 100 }]), part([{ pitch: 64, step: 2, length: 1, velocity: 100 }])],
};
const scenes: readonly SceneSlot[] = [scene];

interface DrumCall {
  pattern: Pattern | null;
  at: number | undefined;
}
interface MuteCall {
  mutes: ReadonlySet<number>;
  at: number | undefined;
}

function setup(song: Song) {
  const drumCalls: DrumCall[] = [];
  const muteCalls: MuteCall[] = [];
  const callbacks: ((t: number) => void)[] = [];
  let playing = false;
  const table = {
    play: async () => {
      playing = true;
    },
    stop: () => {
      playing = false;
    },
    seek: () => undefined,
    setLoop: () => undefined,
    getState: () => ({ playing }),
    onNextBoundary: (cb: (t: number) => void) => {
      callbacks.push(cb);
      return () => {
        const i = callbacks.indexOf(cb);
        if (i >= 0) callbacks.splice(i, 1);
      };
    },
    setDrumsOverride: (pattern: Pattern | null, at?: number) => drumCalls.push({ pattern, at }),
    setPartMutes: (mutes: ReadonlySet<number>, at?: number) => muteCalls.push({ mutes, at }),
  } as unknown as SongTable;
  const player = createSongPlayer({
    table,
    applyNow: () => undefined,
    getSong: () => song,
    getScenes: () => scenes,
    announce: () => undefined,
  });
  const bar = (t: number): void => callbacks[0]?.(t);
  return { player, drumCalls, muteCalls, bar };
}

describe("song player overrides", () => {
  it("drums off sends an empty pattern at the first bar, and a muted part is sent with it", async () => {
    const { player, drumCalls, muteCalls } = setup([{ sceneIndex: 0, bars: 2, overrides: { drumsOff: true, mutedParts: [1] } }]);
    await player.playSong();
    expect(drumCalls).toEqual([{ pattern: emptyPattern(), at: undefined }]);
    expect([...(muteCalls[0]?.mutes ?? [])]).toEqual([1]);
  });

  it("sends the fill on the last bar only, with the boundary time", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 3, overrides: { fill: 7 } }];
    const { player, drumCalls, bar } = setup(song);
    await player.playSong();
    expect(drumCalls).toEqual([{ pattern: null, at: undefined }]); // bar 0: the Scene's own pattern
    bar(2);
    expect(drumCalls).toHaveLength(1); // bar 1: nothing new
    bar(4);
    expect(drumCalls).toHaveLength(2);
    expect(drumCalls[1]).toEqual({ pattern: makeFill(kicks, 7), at: 4 });
  });

  it("repeats the fill on every pass of a looped section", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 2, overrides: { fill: 7 } }];
    const { player, drumCalls, bar } = setup(song);
    player.setLoopSection(0);
    await player.playSong();
    bar(2); // last bar: fill
    bar(4); // loop restart: back to the Scene's pattern
    bar(6); // last bar again: fill
    expect(drumCalls.map((c) => (c.pattern === null ? "scene" : "fill"))).toEqual(["scene", "fill", "scene", "fill"]);
  });

  it("clears every override at the next section", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 1, overrides: { drumsOff: true, mutedParts: [0] } },
      { sceneIndex: 0, bars: 1 },
    ];
    const { player, drumCalls, muteCalls, bar } = setup(song);
    await player.playSong();
    bar(2);
    expect(drumCalls[1]).toEqual({ pattern: null, at: 2 });
    expect(muteCalls[1]?.mutes.size).toBe(0);
    expect(muteCalls[1]?.at).toBe(2);
  });

  it("sends nothing for songs without overrides", async () => {
    const { player, drumCalls, muteCalls, bar } = setup([{ sceneIndex: 0, bars: 2 }]);
    await player.playSong();
    bar(2);
    expect(drumCalls).toEqual([]);
    expect(muteCalls).toEqual([]);
  });

  it("skips the overrides while a live scene override is active", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 3, overrides: { fill: 7, mutedParts: [0] } }];
    const { player, drumCalls, muteCalls, bar } = setup(song);
    await player.playSong();
    const drumsBefore = drumCalls.length;
    const mutesBefore = muteCalls.length;
    player.overrideScene(0); // clears what the Section sent, once
    bar(2);
    bar(4); // the fill bar
    expect(drumCalls.slice(drumsBefore).every((c) => c.pattern === null)).toBe(true); // only the clear from the override
    expect(drumCalls).toHaveLength(drumsBefore + 1);
    expect(muteCalls).toHaveLength(mutesBefore + 1);
    expect(muteCalls.at(-1)?.mutes.size).toBe(0);
  });

  it("gives the same drums per bar as scheduleSong and sectionBarPlan", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 3, overrides: { fill: 99, mutedParts: [0] } },
      { sceneIndex: 0, bars: 2 },
      { sceneIndex: 0, bars: 2, overrides: { drumsOff: true } },
    ];
    const { player, drumCalls, bar } = setup(song);
    await player.playSong();
    // What the table plays in each bar: the latest override, else the Scene's pattern.
    const played: Pattern[] = [];
    const current = (): Pattern => drumCalls.at(-1)?.pattern ?? kicks;
    played.push(current());
    for (let b = 1; b < 7; b++) {
      bar(b);
      played.push(current());
    }
    const schedule = scheduleSong(song, scenes, TEMPO);
    const secs = stepSeconds(TEMPO);
    const barSeconds = STEPS * secs;
    let barIndex = 0;
    song.forEach((section) => {
      for (let b = 0; b < section.bars; b++, barIndex++) {
        const plan = sectionBarPlan(section, scene, b);
        const expected = plan.drums ?? emptyPattern();
        expect(played[barIndex]).toEqual(expected);
        for (let s = 0; s < STEPS; s++) {
          const at = barIndex * barSeconds + s * secs;
          const fromSchedule = schedule.events
            .filter((e) => e.kind === "drum" && Math.abs(e.atSeconds - at) < 1e-9)
            .map((e) => (e.kind === "drum" ? e.voice : ""));
          expect(fromSchedule).toEqual(voicesAt(played[barIndex] as Pattern, s));
        }
      }
    });
  });
});
