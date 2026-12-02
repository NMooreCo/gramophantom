/**
 * better-songs R3: the Session_Tempo, chosen first from the candidates' Span_Tempos, and the 1% filter.
 * Pure: no DOM, no clock, no random value.
 */

import { MAX_PASSAGE_BPM, MIN_PASSAGE_BPM, passageTempo, stretchRatio, tempoFold } from "./passages";
import type { BeatLane, Passage } from "./passages";
import type { Role } from "./starterForm";

/**
 * A Passage is accepted for a Role only inside this ratio of the Session_Tempo. Both the span tempo and the
 * loop period must be within 1%. The loop period is Session / Span, so a lower bound of 0.99 would allow a
 * period error of 1/0.99 - 1 = 1.0101%. The lower bound is therefore 1 / 1.01 (about 0.990099).
 */
export const MIN_STRETCH_RATIO = 1 / 1.01;
export const MAX_STRETCH_RATIO = 1.01;

const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];

export interface TempoPlan {
  sessionTempo: number; // 60..180 integer
  passages: Readonly<Record<Role, Passage>>; // same or replaced per Role
  /** True for a Role with no Passage within 1% of the Session_Tempo (R3.6): its Lanes are locked and stretched to fit. */
  mustStretch: Readonly<Record<Role, boolean>>;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** True when the Passage's tempo was not folded and its ratio to the Session_Tempo is 1/1.01..1.01 (R3.4). */
export function isWithinTempo(lane: BeatLane, passage: Passage, sessionTempo: number): boolean {
  if (tempoFold(lane, passage) !== 0) return false;
  const ratio = stretchRatio(passageTempo(lane, passage), sessionTempo);
  return ratio >= MIN_STRETCH_RATIO && ratio <= MAX_STRETCH_RATIO;
}

/**
 * R3.2: the Session_Tempo, chosen before any Passage is accepted. It is the median of the (folded)
 * Span_Tempos of the distinct Role-qualifying Passages, rounded to a whole BPM and kept in 60..180.
 */
export function chooseSessionTempo(
  lane: BeatLane,
  qualifyingByRole: Readonly<Record<Role, readonly Passage[]>>,
): number {
  const seen = new Set<string>();
  const tempos: number[] = [];
  for (const role of ROLES) {
    for (const p of qualifyingByRole[role] ?? []) {
      const key = `${p.startBeat}:${p.endBeat}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tempos.push(passageTempo(lane, p));
    }
  }
  if (tempos.length === 0) return MIN_PASSAGE_BPM;
  return Math.min(MAX_PASSAGE_BPM, Math.max(MIN_PASSAGE_BPM, Math.round(median(tempos))));
}

/**
 * Confirms each Role's Passage against the Session_Tempo (`sessionTempo`, or chosen here from
 * `alternativesByRole` when omitted). A Role whose pick is not withinTempo takes the earliest withinTempo
 * alternative (ties: shorter). A Role with none keeps its pick and is marked mustStretch.
 */
export function planTempo(
  lane: BeatLane,
  byRole: Readonly<Record<Role, Passage>>,
  alternativesByRole: Readonly<Record<Role, readonly Passage[]>>,
  sessionTempo?: number,
): TempoPlan {
  const tempo = sessionTempo ?? chooseSessionTempo(lane, alternativesByRole);
  const passages = {} as Record<Role, Passage>;
  const mustStretch = {} as Record<Role, boolean>;
  for (const role of ROLES) {
    const own = byRole[role];
    if (isWithinTempo(lane, own, tempo)) {
      passages[role] = own;
      mustStretch[role] = false;
      continue;
    }
    let best: Passage | null = null;
    for (const alt of alternativesByRole[role] ?? []) {
      if (!isWithinTempo(lane, alt, tempo)) continue;
      if (best === null || alt.startBeat < best.startBeat || (alt.startBeat === best.startBeat && alt.endBeat < best.endBeat)) {
        best = alt;
      }
    }
    passages[role] = best ?? own;
    mustStretch[role] = best === null;
  }
  return { sessionTempo: tempo, passages, mustStretch };
}
