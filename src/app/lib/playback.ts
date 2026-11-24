// Playback state for the turntable, with no DOM and no audio in it. The component turns these
// states into wavesurfer calls; this module only decides what the state is.
//
// The needle is down while the record is loading or playing. Lifting it mid-record leaves the
// phase "paused"; dropping it again carries on from the same place.

import type { StemInfo } from "../api/index.js";

export type Version = "original" | "clean" | "dust";
export type Phase = "idle" | "loading" | "playing" | "paused" | "ended" | "error";

export interface PlaybackState {
  /** False for a sealed (arriving) record: nothing can be dropped and no audio is requested. */
  playable: boolean;
  phase: Phase;
  /** 0 to 1. */
  progress: number;
  /** Seconds. 0 until the audio has loaded. */
  duration: number;
  version: Version;
  /** The versions the API offers, in the order the switch shows them. */
  versions: readonly Version[];
}

export type PlaybackAction =
  /** `canPlay` is true when the media element already has enough data to start at once. */
  | { type: "drop"; canPlay?: boolean }
  | { type: "lift" }
  | { type: "loaded"; duration: number }
  /** The element can start. Records the length if known; the needle stays as it was. */
  | { type: "canplay"; duration?: number }
  /** The element is producing sound. */
  | { type: "playing" }
  /** The element ran out of data and is waiting for more. */
  | { type: "waiting" }
  | { type: "time"; seconds: number }
  | { type: "finished" }
  | { type: "failed" }
  | { type: "version"; version: Version };

/**
 * Which versions the record offers. The original is always the one the needle plays, unless the
 * API lists both a clean and a dust stem, in which case the switch chooses between those two.
 */
export function versionsOf(stems: readonly StemInfo[] | undefined): readonly Version[] {
  if (stems === undefined) return ["original"];
  const hasClean = stems.some((s) => s.kind === "clean");
  const hasDust = stems.some((s) => s.kind === "dust");
  return hasClean && hasDust ? ["clean", "dust"] : ["original"];
}

/** The path to play. The original is always /audio/:id/original. */
export function audioPath(id: string, version: Version, stems: readonly StemInfo[] | undefined): string | null {
  if (version === "original") return `/audio/${encodeURIComponent(id)}/original`;
  const matches = (stems ?? []).filter((s) => s.kind === version);
  const pick = matches.find((s) => s.format === "mp3") ?? matches[0];
  return pick === undefined ? null : pick.url;
}

export function initialPlayback(playable: boolean, versions: readonly Version[]): PlaybackState {
  return { playable, phase: "idle", progress: 0, duration: 0, version: versions[0] ?? "original", versions };
}

export function needleIsDown(state: PlaybackState): boolean {
  return state.phase === "loading" || state.phase === "playing";
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case "drop": {
      if (!state.playable) return state;
      switch (state.phase) {
        case "idle":
        case "error":
          return action.canPlay === true
            ? { ...state, phase: "playing", progress: 0 }
            : { ...state, phase: "loading", progress: 0, duration: 0 };
        case "paused":
          return { ...state, phase: state.duration > 0 || action.canPlay === true ? "playing" : "loading" };
        case "ended":
          return { ...state, phase: "playing", progress: 0 };
        default:
          return state;
      }
    }
    case "lift":
      return needleIsDown(state) ? { ...state, phase: "paused" } : state;
    case "loaded": {
      const duration = Number.isFinite(action.duration) && action.duration > 0 ? action.duration : 0;
      if (duration === 0) return { ...state, phase: "error", progress: 0, duration: 0 };
      return { ...state, duration, phase: state.phase === "loading" ? "playing" : state.phase };
    }
    case "canplay": {
      const d = action.duration;
      if (d === undefined || !Number.isFinite(d) || d <= 0) return state;
      return { ...state, duration: d };
    }
    case "playing":
      return state.phase === "loading" ? { ...state, phase: "playing" } : state;
    case "waiting":
      return state.phase === "playing" ? { ...state, phase: "loading" } : state;
    case "time": {
      if (state.duration <= 0 || (state.phase !== "playing" && state.phase !== "paused")) return state;
      return { ...state, progress: clamp01(action.seconds / state.duration) };
    }
    case "finished":
      return state.phase === "idle" ? state : { ...state, phase: "ended", progress: 1 };
    case "failed":
      return { ...state, phase: "error", progress: 0, duration: 0 };
    case "version": {
      if (!state.versions.includes(action.version) || action.version === state.version) return state;
      // A different take is a different file: start it from the top, needle staying where it was.
      return { ...state, version: action.version, progress: 0, duration: 0, phase: needleIsDown(state) ? "loading" : "idle" };
    }
  }
}

/** What a screen reader hears when the state changes. */
export function announcement(state: PlaybackState): string {
  if (!state.playable) return "This record is still sealed. The needle cannot be dropped.";
  switch (state.phase) {
    case "idle":
      return "Needle up.";
    case "loading":
      return "Needle down. Loading the record.";
    case "playing":
      return "Needle down. Playing.";
    case "paused":
      return "Needle up. Stopped.";
    case "ended":
      return "The record has finished. Needle up.";
    case "error":
      return "The record could not be played. Needle up.";
  }
}

/** 83.4 becomes "1:23". */
export function clock(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function versionLabel(version: Version): string {
  return version === "dust" ? "With the crackle" : version === "clean" ? "Cleaned" : "Original transfer";
}
