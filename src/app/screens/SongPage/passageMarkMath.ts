// Pure maths for the Song_Page's Passage marks (better-songs 16.1). No DOM, no I/O.
import type { SceneSlot } from "../../audio/sceneModel.js";

export interface PassageSpan {
  /** Fraction of the waveform's width where the mark starts, 0..1. */
  left: number;
  /** Fraction of the waveform's width the mark covers, 0..1 and left + width <= 1. */
  width: number;
}

/**
 * A phrase's place on a waveform of `duration` seconds, clamped to 0..1. Null when the phrase
 * lies wholly outside the lane, is empty, or the duration or times are not finite.
 */
export function passageSpan(start: number, end: number, duration: number): PassageSpan | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(duration) || duration <= 0) return null;
  if (end <= start) return null;
  const left = Math.min(1, Math.max(0, start / duration));
  const right = Math.min(1, Math.max(0, end / duration));
  const width = right - left;
  if (width <= 0) return null;
  return { left, width };
}

export interface PassageMark extends PassageSpan {
  /** Index of the Scene slot. */
  scene: number;
  name: string;
}

/** One mark per Scene that has a `phrase` reaching into a waveform of `duration` seconds. */
export function passageMarks(scenes: readonly SceneSlot[], duration: number): PassageMark[] {
  const out: PassageMark[] = [];
  scenes.forEach((s, scene) => {
    if (s === null || s.phrase === null) return;
    const span = passageSpan(s.phrase.start, s.phrase.end, duration);
    if (span !== null) out.push({ scene, name: s.name, ...span });
  });
  return out;
}
