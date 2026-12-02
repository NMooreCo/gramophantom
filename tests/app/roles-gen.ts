// better-songs (task 4.2): a record with a voice Lane, a band Lane and Passages, measured through buildCandidates.
import fc from "fast-check";
import { allPassages } from "../../src/app/audio/passages.js";
import type { Passage } from "../../src/app/audio/passages.js";
import { buildCandidates } from "../../src/app/audio/starterRoles.js";
import type { RoleCandidate } from "../../src/app/audio/starterRoles.js";

export interface RolesCase {
  passages: readonly Passage[];
  candidates: RoleCandidate[];
  seed: number;
}

const LEVELS = [0, 0, 0.01, 0.05, 0.3, 1] as const;

/** Beat energies of `n` intervals built from runs of `run` beats, each at one of a few levels. */
const energies = (n: number, run: number): fc.Arbitrary<number[]> =>
  fc.array(fc.constantFrom(...LEVELS), { minLength: Math.ceil(n / run), maxLength: Math.ceil(n / run) }).map((levels) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(levels[Math.floor(i / run)] as number);
    return out;
  });

/** Beats at a fixed 0.5 s, 33 to 97 of them, a voice and a band Lane, and all 4 and 8 Bar Passages. */
export const rolesCase: fc.Arbitrary<RolesCase> = fc
  .record({ count: fc.integer({ min: 33, max: 97 }), run: fc.constantFrom(4, 8), seed: fc.integer({ min: 0, max: 0xffffff }) })
  .chain(({ count, run, seed }) =>
    fc.tuple(energies(count - 1, run), energies(count - 1, run)).map(([voice, band]) => {
      const beats = Array.from({ length: count }, (_, i) => i * 0.5);
      const passages = allPassages({ kind: "band", beats, durationSeconds: 1000 }, false);
      return { passages, candidates: buildCandidates(passages, { voice, band }), seed };
    }),
  );

/** A deterministic rng from an integer seed. */
export function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- better-songs Part A2 (R2.10): reference for "a non-overlapping completion exists" ----
type Span = { startBeat: number; endBeat: number };

/** Passages that touch end to start do not overlap. */
export const spansOverlap = (a: Span, b: Span): boolean => a.startBeat < b.endBeat && b.startBeat < a.endBeat;

/** True when the four Passages pairwise do not overlap. */
export const pairwiseDisjoint = (list: readonly Span[]): boolean =>
  list.every((a, i) => list.every((b, j) => j <= i || !spansOverlap(a, b)));

/**
 * True when, besides the `fixed` Passages, `need` more candidate Passages exist that overlap neither the
 * fixed ones nor each other (earliest-end interval scheduling, which is exact for the largest disjoint set).
 */
export function hasCompletion(candidates: readonly RoleCandidate[], fixed: readonly Span[], need: number): boolean {
  if (need <= 0) return true;
  const free = candidates
    .map((c) => c.passage)
    .filter((p) => fixed.every((f) => !spansOverlap(p, f)))
    .sort((a, b) => a.endBeat - b.endBeat || a.startBeat - b.startBeat);
  let count = 0;
  let lastEnd = -Infinity;
  for (const p of free) {
    if (p.startBeat >= lastEnd) {
      count++;
      lastEnd = p.endBeat;
      if (count >= need) return true;
    }
  }
  return false;
}
