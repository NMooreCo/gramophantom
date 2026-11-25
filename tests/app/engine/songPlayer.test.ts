import { describe, expect, it } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import {
  advance,
  createSongPlayer,
  IDLE_SONG_STATE,
} from "../../../src/app/engine/songPlayer.js";
import type { SongPlayerState, SongTable } from "../../../src/app/engine/songPlayer.js";

const playing = (over: Partial<SongPlayerState> = {}): SongPlayerState => ({
  ...IDLE_SONG_STATE,
  playing: true,
  ...over,
});

describe("advance", () => {
  const song: Song = [
    { sceneIndex: 0, bars: 2 },
    { sceneIndex: 1, bars: 1 },
  ];

  it("does nothing while idle", () => {
    const r = advance(IDLE_SONG_STATE, song);
    expect(r.state).toBe(IDLE_SONG_STATE);
    expect(r.action).toEqual({ type: "none" });
  });

  it("counts bars inside a section, then applies the next section", () => {
    const a = advance(playing(), song);
    expect(a.action).toEqual({ type: "none" });
    expect(a.state.barInSection).toBe(1);
    const b = advance(a.state, song);
    expect(b.action).toEqual({ type: "apply", sectionIndex: 1 });
    expect(b.state).toMatchObject({ sectionIndex: 1, barInSection: 0, override: null });
  });

  it("clears an override at the section boundary", () => {
    const r = advance(playing({ sectionIndex: 1, override: 3 }), song);
    expect(r.action).toEqual({ type: "end" });
    const r2 = advance(playing({ barInSection: 1, override: 3 }), song);
    expect(r2.state.override).toBeNull();
  });

  it("repeats a looped section and re-applies it", () => {
    const r = advance(playing({ barInSection: 1, loopSection: 0 }), song);
    expect(r.action).toEqual({ type: "apply", sectionIndex: 0 });
    expect(r.state).toMatchObject({ sectionIndex: 0, barInSection: 0, playing: true });
  });

  it("ends after the last section and resets to section 0, keeping the loop choice", () => {
    const r = advance(playing({ sectionIndex: 1, loopSection: 0 }), song);
    expect(r.action).toEqual({ type: "end" });
    expect(r.state).toEqual({ ...IDLE_SONG_STATE, loopSection: 0 });
  });

  it("ends when the section no longer exists", () => {
    const r = advance(playing({ sectionIndex: 5 }), song);
    expect(r.action).toEqual({ type: "end" });
    expect(r.state.sectionIndex).toBe(0);
  });
});

function setup(song: Song, scenes: readonly SceneSlot[]) {
  const calls: string[] = [];
  const applied: { scene: Scene; index: number; atTime: number | undefined }[] = [];
  const announced: string[] = [];
  const callbacks: ((t: number) => void)[] = [];
  let tablePlaying = false;
  const table: SongTable = {
    play: async () => {
      tablePlaying = true;
      calls.push("play");
    },
    stop: () => {
      tablePlaying = false;
      calls.push("stop");
    },
    seek: (s: number) => {
      calls.push(`seek:${s}`);
    },
    setLoop: (on: boolean) => {
      calls.push(`loop:${on}`);
    },
    getState: () => ({ playing: tablePlaying }) as ReturnType<SongTable["getState"]>,
    onNextBoundary: (cb: (t: number) => void) => {
      callbacks.push(cb);
      return () => {
        const i = callbacks.indexOf(cb);
        if (i >= 0) callbacks.splice(i, 1);
      };
    },
  } as unknown as SongTable;
  const player = createSongPlayer({
    table,
    applyNow: (scene, index, atTime) => {
      applied.push({ scene, index, atTime });
      calls.push(`apply:${index}`);
    },
    getSong: () => song,
    getScenes: () => scenes,
    announce: (m) => announced.push(m),
  });
  /** Fires the pending boundary callback, as the table does at each bar (it re-arms itself). */
  const bar = (t = 1): void => {
    const cb = callbacks[0];
    if (cb) cb(t);
  };
  return { player, calls, applied, announced, callbacks, bar };
}

const sceneA: Scene = emptyScene("A");
const sceneB: Scene = emptyScene("B");

describe("createSongPlayer", () => {
  it("playSong starts at section 0 bar 0: applies at once, loop on, then plays", async () => {
    const { player, calls, applied } = setup([{ sceneIndex: 0, bars: 2 }], [sceneA]);
    await player.playSong();
    expect(applied).toHaveLength(1);
    expect(applied[0]?.scene).toBe(sceneA);
    expect(applied[0]?.atTime).toBeUndefined();
    expect(calls.indexOf("apply:0")).toBeLessThan(calls.indexOf("play"));
    expect(calls).toContain("loop:true");
    expect(player.getState()).toMatchObject({ playing: true, sectionIndex: 0, barInSection: 0 });
  });

  it("playSong from a section starts there", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 1 },
      { sceneIndex: 1, bars: 1 },
    ];
    const { player, applied } = setup(song, [sceneA, sceneB]);
    await player.playSong(1);
    expect(applied[0]).toMatchObject({ index: 1 });
    expect(applied[0]?.scene).toBe(sceneB);
    expect(player.getState().sectionIndex).toBe(1);
  });

  it("changes section after the right number of boundary callbacks", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 2 },
      { sceneIndex: 1, bars: 1 },
    ];
    const { player, applied, bar } = setup(song, [sceneA, sceneB]);
    await player.playSong();
    bar(1);
    expect(applied).toHaveLength(1);
    expect(player.getState().sectionIndex).toBe(0);
    bar(2);
    expect(applied).toHaveLength(2);
    expect(applied[1]).toMatchObject({ index: 1, atTime: 2 });
    expect(player.getState().sectionIndex).toBe(1);
  });

  it("an empty or missing scene slot applies an empty scene but takes its bars", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 1 },
      { sceneIndex: 1, bars: 2 },
      { sceneIndex: 7, bars: 1 },
    ];
    const { player, applied, bar } = setup(song, [sceneA, null]);
    await player.playSong();
    bar(1);
    expect(applied[1]?.index).toBe(1);
    expect(applied[1]?.scene.lanes).toEqual({});
    bar(2);
    expect(player.getState()).toMatchObject({ sectionIndex: 1, barInSection: 1 });
    bar(3);
    expect(applied[2]?.index).toBe(7);
    expect(applied[2]?.scene.lanes).toEqual({});
  });

  it("a looped section repeats and re-applies its scene", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 1 },
      { sceneIndex: 1, bars: 1 },
    ];
    const { player, applied, bar } = setup(song, [sceneA, sceneB]);
    await player.playSong();
    player.setLoopSection(0);
    bar(1);
    bar(2);
    expect(applied.map((a) => a.index)).toEqual([0, 0, 0]);
    expect(player.getState().sectionIndex).toBe(0);
    expect(player.getState().playing).toBe(true);
  });

  it("a live override applies now and clears at the next section boundary", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 2 },
      { sceneIndex: 0, bars: 1 },
    ];
    const { player, applied, bar } = setup(song, [sceneA, sceneB]);
    await player.playSong();
    player.overrideScene(1);
    expect(applied[1]).toMatchObject({ index: 1 });
    expect(applied[1]?.scene).toBe(sceneB);
    expect(player.getState().override).toBe(1);
    bar(1);
    expect(player.getState().override).toBe(1);
    bar(2);
    expect(player.getState().override).toBeNull();
    expect(applied[2]).toMatchObject({ index: 0, atTime: 2 });
    expect(applied[2]?.scene).toBe(sceneA);
  });

  it("overrideScene does nothing when the song is not playing", () => {
    const { player, applied } = setup([{ sceneIndex: 0, bars: 1 }], [sceneA]);
    player.overrideScene(0);
    expect(applied).toHaveLength(0);
  });

  it("the end of the song stops, seeks to 0 and resets to section 0", async () => {
    const song: Song = [
      { sceneIndex: 0, bars: 1 },
      { sceneIndex: 1, bars: 1 },
    ];
    const { player, calls, callbacks, bar } = setup(song, [sceneA, sceneB]);
    await player.playSong();
    bar(1);
    calls.length = 0;
    bar(2);
    expect(calls).toEqual(["stop", "seek:0"]);
    expect(player.getState()).toEqual(IDLE_SONG_STATE);
    expect(callbacks).toHaveLength(0);
  });

  it("stopSong stops the table and goes idle", async () => {
    const { player, calls, callbacks } = setup([{ sceneIndex: 0, bars: 2 }], [sceneA]);
    await player.playSong();
    calls.length = 0;
    player.stopSong();
    expect(calls).toEqual(["stop"]);
    expect(player.getState().playing).toBe(false);
    expect(callbacks).toHaveLength(0);
  });

  it("an empty song announces The Dance Card is empty and plays nothing", async () => {
    const { player, calls, announced } = setup([], [sceneA]);
    await player.playSong();
    expect(announced).toEqual(["The Dance Card is empty"]);
    expect(calls).toEqual([]);
    expect(player.getState().playing).toBe(false);
  });
});
