// the-program R19.6, R20.4, R20.5: the song player plays the same Transitions, at the same song times,
// as the bounce schedule, through the Bar boundary callback (no extra timer); a Drop bar silences every
// Track but the voice and the next Bar brings them back.
import { describe, expect, it } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { scheduleTransitions } from "../../../src/app/audio/transitions.js";
import type { TransitionEffect } from "../../../src/app/audio/transitions.js";
import { createSongPlayer } from "../../../src/app/engine/songPlayer.js";
import type { SongTable } from "../../../src/app/engine/songPlayer.js";
import type { SectionMutes } from "../../../src/app/audio/trackPlan.js";

const TEMPO = 120; // 2 s Bars
const scene = { ...emptyScene("A"), pattern: emptyScene("x").pattern.map((r, i) => r.map((_, s) => i === 0 && s === 0)) };

async function run(song: Song, startAt: number) {
  const played: { effect: TransitionEffect; origin: number }[] = [];
  const mutes: { m: SectionMutes; at: number | undefined }[] = [];
  let bar: ((t: number) => void) | null = null;
  const table: SongTable = {
    play: async () => undefined,
    stop: () => undefined,
    seek: () => undefined,
    setLoop: () => undefined,
    getState: () => ({ playing: true, tempo: TEMPO }) as ReturnType<SongTable["getState"]>,
    onNextBoundary: (cb) => {
      bar = cb;
      return () => {
        bar = null;
      };
    },
    setDrumsOverride: () => undefined,
    setPartMutes: () => undefined,
    setSectionMutes: (m, at) => mutes.push({ m, at }),
    playTransition: (effect, origin) => played.push({ effect, origin }),
  };
  const player = createSongPlayer({
    table,
    applyNow: () => undefined,
    getSong: () => song,
    getScenes: () => [scene, scene, null, null, null, null, null, null],
    announce: () => undefined,
    voiceLane: () => "voice",
    dropMutes: () => ({ lanes: new Set(["band"]), banks: new Set(["b1"]) }),
  });
  await player.playSong();
  const totalBars = song.reduce((n, s) => n + s.bars, 0);
  for (let b = 1; b < totalBars; b++) (bar as ((t: number) => void) | null)?.(startAt + b * 2);
  return { played, mutes };
}

describe("song player transitions", () => {
  const song: Song = [
    { sceneIndex: 0, bars: 2, overrides: { transition: "riser" } },
    { sceneIndex: 1, bars: 2, overrides: { transition: "drop" } },
    { sceneIndex: 0, bars: 2, overrides: { transition: "tape-stop" } },
    { sceneIndex: 1, bars: 1 },
  ];
  it("plays each Riser and Tape stop once, at the same song time as the bounce schedule", async () => {
    const startAt = 10; // the song's second 0 is context time 10
    const { played } = await run(song, startAt);
    const want = scheduleTransitions(song, TEMPO, { voiceLane: "voice" }).filter((e) => e.kind !== "drop");
    expect(played.map((p) => p.effect)).toEqual(want);
    for (const p of played) expect(p.origin).toBeCloseTo(startAt, 9);
  });
  it("a Drop bar silences every Track but the voice, and the next Bar brings them back", async () => {
    const { mutes } = await run(song, 0);
    const drop = mutes.find((m) => m.m.lanes.has("band"));
    expect(drop?.at).toBeCloseTo(8, 9); // section 3 starts at bar 4 = 8 s
    expect([...(drop?.m.banks ?? [])]).toEqual(["b1"]);
    const back = mutes.find((m) => m.at !== undefined && Math.abs(m.at - 10) < 1e-9);
    expect(back?.m.lanes.size).toBe(0);
  });
});
