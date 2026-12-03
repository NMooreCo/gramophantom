// Applies a Scene to the table. Stopped: at once. Playing: at the next Bar boundary, through
// the table's own onNextBoundary hook, so a scene switch rides the same scheduler as everything else.
// Only lanes the record has are touched; withheld (greyed) lanes stay as they are.

import { validatePhrase } from "../audio/chop.js";
import type { Patch } from "../audio/patchSchema.js";
import type { SynthPart } from "../audio/rollNotes.js";
import type { Scene } from "../audio/sceneModel.js";
import { INITIAL_MIX } from "../lib/seance.js";
import type { Mix } from "../lib/seance.js";
import type { TableEngine } from "./tableCore.js";

/** The reference lane: the muted original. */
const REFERENCE_KIND = "original";
/** A stored phrase may overshoot its buffer by this much (seconds) from rounding. */
const DURATION_TOLERANCE = 1e-6;

export const PHRASE_OUT_OF_RANGE = "Scene's phrase was out of range";

/** The slice of TableEngine the applier uses. setSynthParts is declared here (task 7.2 adds it). */
export type SceneTable = Pick<
  TableEngine,
  | "getState"
  | "onNextBoundary"
  | "setMix"
  | "lockTrack"
  | "unlockTrack"
  | "setPhrase"
  | "setPattern"
  | "setPadSteps"
  | "resetSynthSequence"
> & {
  setSynthParts(
    parts: readonly SynthPart[],
    resolvePatch: (patchId: string) => Patch | null,
    at?: number,
  ): void;
};

export interface SceneApplierOptions {
  table: SceneTable;
  /** Kinds of the record's lanes, withheld ones included. */
  laneKinds: readonly string[];
  /** Kinds that did not come through; they stay greyed and are never touched. */
  withheldKinds: readonly string[];
  resolvePatch: (patchId: string) => Patch | null;
  /** Buffer duration in seconds of a lane, or null when unknown. */
  getDuration: (kind: string) => number | null;
  announce: (message: string) => void;
}

export interface SceneApplier {
  /** Applies now when stopped, else at the next boundary. A newer request replaces a pending one. */
  apply(scene: Scene, sceneIndex: number): void;
  /** Applies a Scene at once (or on audio time `at`), dropping any pending request. The song player uses this. */
  applyNow(scene: Scene, at?: number): void;
  /** Index of the scene waiting for a boundary, or null. */
  pending(): number | null;
  /** Calls `listener` whenever pending() changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Drops a pending request without applying it. */
  cancel(): void;
  dispose(): void;
}

export function createSceneApplier(options: SceneApplierOptions): SceneApplier {
  const { table, resolvePatch, getDuration, announce } = options;
  const withheld = new Set(options.withheldKinds);
  const kinds = options.laneKinds.filter((k) => !withheld.has(k));

  let pendingIndex: number | null = null;
  let unsubscribeBoundary: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let disposed = false;

  const notify = (): void => {
    for (const l of [...listeners]) l();
  };

  const clearPending = (): void => {
    const had = pendingIndex !== null;
    unsubscribeBoundary?.();
    unsubscribeBoundary = null;
    pendingIndex = null;
    if (had) notify();
  };

  function buildMix(scene: Scene): Mix {
    const solo: string[] = [];
    const mute: string[] = [];
    for (const kind of kinds) {
      const stored = Object.hasOwn(scene.lanes, kind) ? scene.lanes[kind] : undefined;
      if (stored === undefined) {
        if (INITIAL_MIX.mute.includes(kind) || kind === REFERENCE_KIND) mute.push(kind);
        continue;
      }
      if (stored.solo) solo.push(kind);
      if (stored.mute) mute.push(kind);
    }
    return { solo, mute };
  }

  /** `at` is the audio-clock time of the Bar boundary the content must change on; absent: at once. */
  async function applyNow(scene: Scene, at?: number): Promise<void> {
    table.setMix(buildMix(scene), at);

    const tracks = table.getState().tracks;
    for (const kind of kinds) {
      const stored = Object.hasOwn(scene.lanes, kind) ? scene.lanes[kind] : undefined;
      if (stored === undefined) continue;
      const current = tracks.find((t) => t.kind === kind);
      if (current === undefined || current.locked === stored.locked) continue;
      try {
        await (stored.locked ? table.lockTrack(kind) : table.unlockTrack(kind));
      } catch {
        // A lock that cannot change leaves the lane as it was.
      }
    }

    const phrase = scene.phrase;
    if (phrase === null) {
      await (at === undefined ? table.setPhrase(null) : table.setPhrase(null, at));
    } else {
      const duration = kinds.includes(phrase.kind) ? getDuration(phrase.kind) : null;
      const ok =
        duration !== null &&
        Number.isFinite(duration) &&
        phrase.end <= duration + DURATION_TOLERANCE &&
        validatePhrase({ start: phrase.start, end: phrase.end }).ok;
      if (ok) {
        const next = { kind: phrase.kind, start: phrase.start, end: phrase.end };
        await (at === undefined ? table.setPhrase(next) : table.setPhrase(next, at));
      }
      else announce(PHRASE_OUT_OF_RANGE);
    }

    table.setPattern(scene.pattern, at);
    table.setPadSteps(scene.padSteps, at);
    table.setSynthParts(scene.parts, resolvePatch, at);
    table.resetSynthSequence(at);
  }

  const run = (scene: Scene, at?: number): void => {
    if (disposed) return;
    void applyNow(scene, at);
  };

  return {
    apply(scene, sceneIndex) {
      if (disposed) return;
      clearPending();
      if (!table.getState().playing) {
        run(scene);
        return;
      }
      pendingIndex = sceneIndex;
      unsubscribeBoundary = table.onNextBoundary((atTime) => {
        clearPending();
        run(scene, atTime);
      });
      notify();
    },
    applyNow(scene, at) {
      if (disposed) return;
      clearPending();
      run(scene, at);
    },
    pending: () => pendingIndex,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel: clearPending,
    dispose() {
      clearPending();
      disposed = true;
      listeners.clear();
    },
  };
}
