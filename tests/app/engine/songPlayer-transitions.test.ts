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

// song-form-polish R2: the transport's own start is not a Bar boundary callback, so the first Bar's
// effects are scheduled from playSong, at the audio time the transport started.
async function runFromTop(song: Song, opts: { startedAt: number | null; from?: number; nextBars?: number }) {
  const played: { effect: TransitionEffect; origin: number }[] = [];
  const drums: { p: unknown; at: number | undefined }[] = [];
  const mutes: { m: SectionMutes; at: number | undefined }[] = [];
  let bar: ((t: number) => void) | null = null;
  const table: SongTable = {
    play: async () => undefined,
    stop: () => undefined,
    seek: () => undefined,
    setLoop: () => undefined,
    getState: () => ({ playing: true, tempo: TEMPO }) as ReturnType<SongTable["getState"]>,
    startedAt: () => opts.startedAt,
    onNextBoundary: (cb) => {
      bar = cb;
      return () => {
        bar = null;
      };
    },
    setDrumsOverride: (p, at) => drums.push({ p, at }),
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
  await player.playSong(opts.from ?? 0);
  const first = opts.from ?? 0;
  const before = song.slice(0, first).reduce((n, s) => n + s.bars, 0);
  for (let b = 1; b <= (opts.nextBars ?? 0); b++) (bar as ((t: number) => void) | null)?.((opts.startedAt ?? 0) + b * 2);
  return { played, drums, mutes, before };
}

describe("a transition in the first Bar of the Song", () => {
  it("a riser in a 1-Bar first Section plays once, at the start time of the transport", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 1, overrides: { transition: "riser" } }, { sceneIndex: 1, bars: 2 }];
    const { played } = await runFromTop(song, { startedAt: 10, nextBars: 2 });
    expect(played.map((p) => p.effect)).toEqual(scheduleTransitions(song, TEMPO, { voiceLane: "voice" }));
    expect(played).toHaveLength(1);
    expect(played[0]?.effect.startSeconds).toBe(0);
    expect(played[0]?.origin).toBeCloseTo(10, 9);
  });
  it("a tape stop in a 1-Bar first Section plays once, at the start time of the transport", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 1, overrides: { transition: "tape-stop" } }, { sceneIndex: 1, bars: 1 }];
    const { played } = await runFromTop(song, { startedAt: 3.5, nextBars: 1 });
    expect(played).toHaveLength(1);
    expect(played[0]?.effect.kind).toBe("tape-stop");
    expect(played[0]?.origin).toBeCloseTo(3.5, 9);
  });
  it("starting from a later Section schedules that Section's first Bar with the same origin as later Bars", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 2 },
      { sceneIndex: 1, bars: 1, overrides: { transition: "riser" } },
      { sceneIndex: 0, bars: 2, overrides: { transition: "tape-stop" } },
    ];
    const { played } = await runFromTop(song, { startedAt: 20, from: 1, nextBars: 1 });
    const want = scheduleTransitions(song, TEMPO, { voiceLane: "voice" });
    expect(played.map((p) => p.effect.kind)).toEqual(["riser"]); // the tape stop is in Bar 2 of the Section after, not reached yet
    expect(played[0]?.effect).toEqual(want[0]);
    expect(played[0]?.origin).toBeCloseTo(20 - 2 * 2, 9); // song second 0 is 2 Bars before the start
  });
  it("schedules nothing when the table did not start", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 1, overrides: { transition: "riser" } }, { sceneIndex: 1, bars: 1 }];
    const { played } = await runFromTop(song, { startedAt: null });
    expect(played).toEqual([]);
  });
  it("a fill in a 1-Bar first Section plays in that Bar, and a Drop before the starting Section silences its first Bar", async () => {
    const fillSong: Song = [{ sceneIndex: 0, bars: 1, overrides: { fill: 7 } }, { sceneIndex: 1, bars: 1 }];
    const f = await runFromTop(fillSong, { startedAt: 1 });
    expect(f.drums.length).toBeGreaterThan(0);
    expect(f.drums[0]?.p).not.toBeNull();
    const dropSong: Song = [{ sceneIndex: 0, bars: 2, overrides: { transition: "drop" } }, { sceneIndex: 1, bars: 2 }];
    const d = await runFromTop(dropSong, { startedAt: 1, from: 1 });
    expect(d.mutes.some((m) => m.m.lanes.has("band"))).toBe(true);
  });
});