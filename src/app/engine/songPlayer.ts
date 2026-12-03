// Plays a Song: applies each Section's Scene at the Bar boundary where the Section starts.
// Within a Section the stems loop the Scene's phrase by the table's existing loop rule; the
// tempo is the table's tempo. The bookkeeping lives in the pure `advance` so it can be tested
// without a table.

import { emptyPattern } from "../audio/grid.js";
import { emptyScene } from "../audio/sceneModel.js";
import type { Scene, SceneSlot } from "../audio/sceneModel.js";
import { sectionBarPlan } from "../audio/songTimeline.js";
import { NO_SECTION_MUTES, sectionMutesOf } from "../audio/trackPlan.js";
import type { SectionMutes } from "../audio/trackPlan.js";
import { isDropBar, scheduleTransitions } from "../audio/transitions.js";
import type { BandOption } from "../audio/transitions.js";
import { STEPS, stepSeconds } from "../audio/grid.js";
import type { Song } from "../audio/songTimeline.js";
import type { TableEngine } from "./tableCore.js";

export interface SongPlayerState {
  readonly playing: boolean;
  readonly sectionIndex: number;
  /** Bars of the current Section already played. */
  readonly barInSection: number;
  /** Section repeated instead of moving on, or null. */
  readonly loopSection: number | null;
  /** Scene index applied live for the rest of the current Section, or null. */
  readonly override: number | null;
}

export const IDLE_SONG_STATE: SongPlayerState = {
  playing: false,
  sectionIndex: 0,
  barInSection: 0,
  loopSection: null,
  override: null,
};

export type SongAction =
  | { readonly type: "none" }
  /** Apply the Song's own Scene for this Section, now. */
  | { readonly type: "apply"; readonly sectionIndex: number }
  /** The Song ended with no loop: stop the table and rewind. */
  | { readonly type: "end" };

/** One Bar has finished. Returns the next state and what the engine must do. */
export function advance(
  state: SongPlayerState,
  song: Song,
): { readonly state: SongPlayerState; readonly action: SongAction } {
  if (!state.playing) return { state, action: { type: "none" } };
  const section = song[state.sectionIndex];
  if (section === undefined) {
    return { state: { ...IDLE_SONG_STATE, loopSection: state.loopSection }, action: { type: "end" } };
  }
  const bar = state.barInSection + 1;
  if (bar < section.bars) {
    return { state: { ...state, barInSection: bar }, action: { type: "none" } };
  }
  // The Section is done. An override ends here.
  if (state.loopSection === state.sectionIndex) {
    return {
      state: { ...state, barInSection: 0, override: null },
      action: { type: "apply", sectionIndex: state.sectionIndex },
    };
  }
  const next = state.sectionIndex + 1;
  if (next >= song.length) {
    return { state: { ...IDLE_SONG_STATE, loopSection: state.loopSection }, action: { type: "end" } };
  }
  return {
    state: { ...state, sectionIndex: next, barInSection: 0, override: null },
    action: { type: "apply", sectionIndex: next },
  };
}

export type SongTable = Pick<
  TableEngine,
  "play" | "stop" | "seek" | "getState" | "onNextBoundary" | "setLoop"
> &
  Partial<
    Pick<
      TableEngine,
      "setDrumsOverride" | "setPartMutes" | "setSectionMutes" | "setChords" | "playTransition" | "startedAt" | "setBarLocked" | "stopAt"
    >
  >;

const NO_MUTES: ReadonlySet<number> = new Set();

export interface SongPlayerOptions {
  table: SongTable;
  /** Applies a Scene immediately (used inside the boundary callback so it lands on that Bar). */
  applyNow(scene: Scene, sceneIndex: number, atTime?: number): void;
  getSong(): Song;
  getScenes(): readonly SceneSlot[];
  /** the-program R19.4: the live voice Lane a Drop keeps, or null (no Drop). */
  voiceLane?: () => string | null;
  /** song-form-polish R4: the band Lane a riser is made from, with each Section's phrase window, or null (noise). */
  band?: () => BandOption | null;
  /** the-program R20.2: what a Drop bar silences: every Lane but the voice, and every bank. */
  dropMutes?: () => SectionMutes;
  announce(message: string): void;
}

export interface SongPlayer {
  playSong(fromSection?: number): Promise<void>;
  stopSong(): void;
  /** Repeats a Section, or null to go on. */
  setLoopSection(index: number | null): void;
  /** Applies a Scene now, for the rest of the current Section only. */
  overrideScene(sceneIndex: number): void;
  getState(): SongPlayerState;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export function createSongPlayer(options: SongPlayerOptions): SongPlayer {
  const { table, applyNow, getSong, getScenes, announce } = options;
  const voice = (): string | null => options.voiceLane?.() ?? null;
  let state: SongPlayerState = IDLE_SONG_STATE;
  let unsubscribeBoundary: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let disposed = false;

  const set = (next: SongPlayerState): void => {
    state = next;
    for (const l of [...listeners]) l();
  };

  const sceneAt = (sceneIndex: number): Scene => getScenes()[sceneIndex] ?? emptyScene("");

  const applySection = (sectionIndex: number, atTime?: number): void => {
    const section = getSong()[sectionIndex];
    if (section === undefined) return;
    if (atTime === undefined) applyNow(sceneAt(section.sceneIndex), section.sceneIndex);
    else applyNow(sceneAt(section.sceneIndex), section.sceneIndex, atTime);
  };

  // True while the table holds a Section's drum or mute override that has not been cleared.
  let overridesActive = false;

  const clearOverrides = (atTime?: number): void => {
    if (!overridesActive) return;
    overridesActive = false;
    table.setDrumsOverride?.(null, atTime);
    table.setPartMutes?.(NO_MUTES, atTime);
    table.setSectionMutes?.(NO_SECTION_MUTES, atTime);
  };

  /** The Section's Chords go to the synth Sequence with the same boundary time as its Scene (R14.9, R17). */
  let chordsActive = false;
  const applyChords = (sectionIndex: number | null, atTime?: number): void => {
    const chords = sectionIndex === null ? undefined : getSong()[sectionIndex]?.chords;
    if (chords === undefined && !chordsActive) return;
    chordsActive = chords !== undefined;
    table.setChords?.(chords ?? null, atTime);
  };

  /**
   * Sends the plan for one Bar of a Section to the table. A Section without overrides clears whatever
   * the previous Section left. Drums off goes out as an empty Pattern; a plan equal to the Scene's own
   * pattern goes out as null. Skipped while a live Scene override owns the Section.
   */
  const applyPlan = (sectionIndex: number, bar: number, atTime?: number): void => {
    if (state.override !== null) return;
    const section = getSong()[sectionIndex];
    if (section === undefined) return;
    if (bar === 0) applyChords(sectionIndex, atTime);
    // R20.2: a Drop bar plays only the voice Lane: no drums, no parts, no pads, no other Lane.
    if (isDropBar(getSong(), sectionIndex, bar, voice())) {
      overridesActive = true;
      table.setDrumsOverride?.(emptyPattern(), atTime);
      table.setPartMutes?.(new Set([0, 1, 2, 3]), atTime);
      table.setSectionMutes?.(options.dropMutes?.() ?? NO_SECTION_MUTES, atTime);
      return;
    }
    if (section.overrides === undefined) {
      clearOverrides(atTime);
      return;
    }
    const scene = sceneAt(section.sceneIndex);
    const plan = sectionBarPlan(section, scene, bar);
    const drums = plan.drums === null ? emptyPattern() : plan.drums === scene.pattern ? null : plan.drums;
    overridesActive = true;
    table.setDrumsOverride?.(drums, atTime);
    table.setPartMutes?.(plan.mutedParts, atTime);
    table.setSectionMutes?.(sectionMutesOf(section), atTime);
  };

  const unhook = (): void => {
    unsubscribeBoundary?.();
    unsubscribeBoundary = null;
  };

  /** Risers and tape stops that start in this Bar, scheduled at the Bar's audio time (no extra timer). */
  const playEffects = (sectionIndex: number, bar: number, atTime: number): void => {
    if (table.playTransition === undefined || state.override !== null) return;
    const song = getSong();
    const tempo = table.getState().tempo;
    const barS = STEPS * stepSeconds(tempo);
    const barStart = (song.slice(0, sectionIndex).reduce((n, s) => n + s.bars, 0) + bar) * barS;
    const origin = atTime - barStart;
    for (const e of scheduleTransitions(song, tempo, { voiceLane: voice(), band: options.band?.() ?? null })) {
      if (e.kind === "drop" || e.sectionIndex !== sectionIndex) continue;
      if (e.startSeconds >= barStart - 1e-6 && e.startSeconds < barStart + barS - 1e-6) table.playTransition(e, origin);
    }
  };

  const onBar = (atTime: number): void => {
    if (disposed || !state.playing) return;
    const result = advance(state, getSong());
    set(result.state);
    playEffects(result.state.sectionIndex, result.state.barInSection, atTime);
    if (result.action.type === "apply") {
      applySection(result.action.sectionIndex, atTime);
      applyPlan(result.action.sectionIndex, 0, atTime);
    } else if (result.action.type === "none") {
      // The fill starts at the first Step of the Section's last Bar.
      const s = result.state;
      const section = getSong()[s.sectionIndex];
      if (section?.overrides?.fill !== undefined && s.barInSection === section.bars - 1) {
        applyPlan(s.sectionIndex, s.barInSection, atTime);
      }
      // The Bar after a Drop bar brings every Track back.
      if (s.barInSection === 1 && isDropBar(getSong(), s.sectionIndex, 0, voice())) applyPlan(s.sectionIndex, 1, atTime);
    } else if (result.action.type === "end") {
      unhook();
      clearOverrides();
      applyChords(null);
      // song-timing R2.6: the callback runs up to the look-ahead before the Bar line, so the stop is timed to it.
      if (table.stopAt !== undefined) {
        table.stopAt(atTime);
      } else {
        table.stop();
        table.seek(0);
      }
    }
  };

  return {
    async playSong(fromSection = 0) {
      if (disposed) return;
      const song = getSong();
      const section = song[fromSection];
      if (section === undefined) {
        announce("The Dance Card is empty");
        return;
      }
      unhook();
      if (table.getState().playing) table.stop();
      table.seek(0);
      // song-timing R2: loops restart only on Bar lines while the song plays. Any stop turns this off again.
      table.setBarLocked?.(true);
      applySection(fromSection);
      table.setLoop(true);
      set({
        playing: true,
        sectionIndex: fromSection,
        barInSection: 0,
        loopSection: state.loopSection,
        override: null,
      });
      applyPlan(fromSection, 0);
      unsubscribeBoundary = table.onNextBoundary(onBar);
      await table.play();
      // The Bar boundary callback never fires for the transport's own start, so the first Bar's risers
      // and tape stops are scheduled here, at the audio time the transport started (song-form-polish R2).
      const startedAt = table.startedAt?.() ?? null;
      if (startedAt !== null && !disposed && state.playing) playEffects(fromSection, 0, startedAt);
    },

    stopSong() {
      if (disposed) return;
      const wasPlaying = state.playing;
      unhook();
      clearOverrides();
      applyChords(null);
      set({ ...IDLE_SONG_STATE, loopSection: state.loopSection });
      table.setBarLocked?.(false);
      if (wasPlaying) table.stop();
    },

    setLoopSection(index) {
      if (disposed) return;
      set({ ...state, loopSection: index });
    },

    overrideScene(sceneIndex) {
      if (disposed || !state.playing) return;
      const slot = getScenes()[sceneIndex];
      applyNow(slot ?? emptyScene(""), sceneIndex);
      clearOverrides();
      applyChords(null);
      set({ ...state, override: sceneIndex });
    },

    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      unhook();
      clearOverrides();
      if (state.playing) table.setBarLocked?.(false);
      disposed = true;
      listeners.clear();
    },
  };
}
