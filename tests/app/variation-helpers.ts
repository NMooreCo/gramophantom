// Small helpers shared by the scene-variations property tests (P112 to P118).
import type { Scene } from "../../src/app/audio/sceneModel.js";
import type { SynthPart } from "../../src/app/audio/rollNotes.js";
import { BASS_RANGE, MELODY_RANGE } from "../../src/app/audio/starter.js";
import { writeVariation } from "../../src/app/audio/variation.js";
import type { VariationInput, VariationOutcome } from "../../src/app/audio/variation.js";

export const RUNS = 100;

function medianPitch(part: SynthPart): number | null {
  if (part.notes.length === 0) return null;
  const sorted = part.notes.map((n) => n.pitch).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

/** The Melody_Part index (first part with a median pitch in the melody range), or -1. */
export function melodyIndexOf(parts: readonly SynthPart[]): number {
  return parts.findIndex((p) => {
    const m = medianPitch(p);
    return m !== null && m >= MELODY_RANGE.min;
  });
}

/** The Bass_Part index (first other part with a median pitch in the bass range), or -1. */
export function bassIndexOf(parts: readonly SynthPart[], melodyIndex: number): number {
  return parts.findIndex((p, i) => {
    if (i === melodyIndex) return false;
    const m = medianPitch(p);
    return m !== null && m <= BASS_RANGE.max;
  });
}

/** Writes a Variation; undefined when the module refuses. */
export function written(source: Scene, input: VariationInput): Extract<VariationOutcome, { ok: true }> | undefined {
  const out = writeVariation(source, input);
  return out.ok ? out : undefined;
}

export function outcomeText(o: VariationOutcome): string {
  if (!o.ok) return JSON.stringify(o);
  return JSON.stringify({
    ok: true,
    scene: o.scene,
    changed: [...o.changed].sort(),
    usedPatches: [...o.usedPatches].sort(),
  });
}
