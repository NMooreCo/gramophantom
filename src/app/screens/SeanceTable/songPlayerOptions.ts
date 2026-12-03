// The options the Séance table hands to createSongPlayer, lifted out of Table so the Song page can build the same ones.
// Every call reads the live value through `live.current`, so the player is made once. No Intro or Ending is passed:
// they are not sounded today.
import type { SceneSlot } from "../../audio/sceneModel.js";
import type { Song } from "../../audio/songTimeline.js";
import type { SongPlayerOptions } from "../../engine/songPlayer.js";
import type { useTable } from "./useTable.js";

export interface SongPlayerLive {
  readonly song: Song;
  readonly scenes: readonly SceneSlot[];
  readonly applyNow: SongPlayerOptions["applyNow"];
  readonly table: ReturnType<typeof useTable>;
  readonly voiceLane: string | null;
  readonly bandLane: string | null;
  readonly laneKinds: readonly string[];
  readonly bankIds: readonly string[];
}

export function songPlayerOptionsOf(
  live: { readonly current: SongPlayerLive },
  announce: (message: string) => void,
): SongPlayerOptions {
  return {
    table: {
      play: () => live.current.table.play(),
      stop: () => live.current.table.stop(),
      seek: (seconds) => live.current.table.seek(seconds),
      setLoop: (on) => live.current.table.setLoop(on),
      setDrumsOverride: (p, at) => live.current.table.setDrumsOverride(p, at),
      setPartMutes: (m, at) => live.current.table.setPartMutes(m, at),
      setSectionMutes: (m, at) => live.current.table.setSectionMutes(m, at),
      setChords: (c, at) => live.current.table.setChords(c, at),
      playTransition: (e, origin) => live.current.table.playTransition(e, origin),
      startedAt: () => live.current.table.startedAt(),
      // Optional calls: a table without them (an older stand-in) keeps the stop-then-rewind end.
      setBarLocked: (on) => live.current.table.setBarLocked?.(on),
      stopAt: (at) => {
        const t = live.current.table;
        if (t.stopAt !== undefined) return t.stopAt(at);
        t.stop();
        t.seek(0);
      },
      getState: () => live.current.table.sceneTable.getState(),
      onNextBoundary: (cb) => live.current.table.sceneTable.onNextBoundary(cb),
    },
    applyNow: (scene, index, atTime) => live.current.applyNow(scene, index, atTime),
    getSong: () => live.current.song,
    getScenes: () => live.current.scenes,
    voiceLane: () => live.current.voiceLane,
    band: () => {
      const l = live.current;
      if (l.bandLane === null) return null;
      return { lane: l.bandLane, phrase: (i: number) => l.scenes[l.song[i]?.sceneIndex ?? -1]?.phrase ?? null };
    },
    dropMutes: () => ({
      lanes: new Set(live.current.laneKinds.filter((k) => k !== live.current.voiceLane)),
      banks: new Set(live.current.bankIds),
    }),
    announce,
  };
}
