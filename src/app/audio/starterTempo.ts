/**
 * better-songs R3: the Session_Tempo and a Passage set whose Stretch_Ratios are in range.
 * Pure: no DOM, no clock, no random value.
 */

import { MAX_PASSAGE_BPM, MIN_PASSAGE_BPM, passageTempo, stretchRatio } from "./passages";
import type { BeatLane, Passage } from "./passages";
import type { Role } from "./starterForm";

export const MIN_STRETCH_RATIO = 0.97;
export const MAX_STRETCH_RATIO = 1.03;

/** Safety cap on replacement rounds; the cycle check normally stops the loop first. */
const MAX_ROUNDS = 16;

const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];

export interface TempoPlan {
  sessionTempo: number; // 60..180 integer
  passages: Readonly<Record<Role, Passage>>; // same or replaced per Role
  /** True for a Role whose best available Stretch_Ratio still falls outside 0.97..1.03 (R3.6). */
  mustStretch: Readonly<Record<Role, boolean>>;
}

function inRange(ratio: number): boolean {
  return ratio >= MIN_STRETCH_RATIO && ratio <= MAX_STRETCH_RATIO;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function sessionTempoOf(lane: BeatLane, passages: Readonly<Record<Role, Passage>>): number {
  const own = ROLES.map((r) => passageTempo(lane, passages[r]));
  const rounded = Math.round(median(own));
  return Math.min(MAX_PASSAGE_BPM, Math.max(MIN_PASSAGE_BPM, rounded));
}

function stateKey(passages: Readonly<Record<Role, Passage>>): string {
  return ROLES.map((r) => `${passages[r].startBeat}-${passages[r].endBeat}`).join("|");
}

/** Orders by distance of the ratio from 1, then earlier start, then shorter, so the pick is deterministic. */
function better(lane: BeatLane, tempo: number, a: Passage, b: Passage): boolean {
  const da = Math.abs(stretchRatio(passageTempo(lane, a), tempo) - 1);
  const db = Math.abs(stretchRatio(passageTempo(lane, b), tempo) - 1);
  if (da !== db) return da < db;
  if (a.startBeat !== b.startBeat) return a.startBeat < b.startBeat;
  return a.endBeat < b.endBeat;
}

/**
 * Fixpoint rule (deterministic):
 *  1. tempo = rounded median of the current four own tempos, clamped to 60..180.
 *  2. Each Role whose ratio is outside 0.97..1.03 is replaced by the alternative for that Role
 *     nearest to ratio 1 among those inside the range (ties: earlier start, then earlier end).
 *     Roles already in range keep their Passage. A Role with no in-range alternative keeps its
 *     Passage, or takes the strictly closer alternative when one exists.
 *  3. If any Passage changed, the median changed, so repeat from step 1. Stop when nothing changes,
 *     when a state repeats (a cycle), or after MAX_ROUNDS.
 * After the loop the Session_Tempo is recomputed from the final Passages, and every ratio and
 * `mustStretch` flag is judged against that final tempo, so the result is always self-consistent.
 */
export function planTempo(
  lane: BeatLane,
  byRole: Readonly<Record<Role, Passage>>,
  alternativesByRole: Readonly<Record<Role, readonly Passage[]>>,
): TempoPlan {
  let current: Record<Role, Passage> = { ...byRole };
  const seen = new Set<string>([stateKey(current)]);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const tempo = sessionTempoOf(lane, current);
    const next: Record<Role, Passage> = { ...current };
    let changed = false;

    for (const role of ROLES) {
      const own = current[role];
      if (inRange(stretchRatio(passageTempo(lane, own), tempo))) continue;
      // The Role's first pick stays a candidate: a later tempo can bring it back into range (R3.5).
      const alts = [byRole[role], ...(alternativesByRole[role] ?? [])];
      let bestIn: Passage | null = null;
      let bestAny: Passage = own;
      for (const alt of alts) {
        if (inRange(stretchRatio(passageTempo(lane, alt), tempo)) && (bestIn === null || better(lane, tempo, alt, bestIn))) {
          bestIn = alt;
        }
        if (better(lane, tempo, alt, bestAny)) bestAny = alt;
      }
      const pick = bestIn ?? bestAny;
      if (pick !== own && (pick.startBeat !== own.startBeat || pick.endBeat !== own.endBeat)) {
        next[role] = pick;
        changed = true;
      }
    }

    if (!changed) break;
    const key = stateKey(next);
    current = next;
    if (seen.has(key)) break;
    seen.add(key);
  }

  const sessionTempo = sessionTempoOf(lane, current);
  const mustStretch = {} as Record<Role, boolean>;
  for (const role of ROLES) {
    mustStretch[role] = !inRange(stretchRatio(passageTempo(lane, current[role]), sessionTempo));
  }
  return { sessionTempo, passages: current, mustStretch };
}
