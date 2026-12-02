/**
 * better-songs R2: choose each Role's Passage by what is in it.
 * Pure: no AudioContext, no DOM, no I/O, no clock. The rng only breaks ties among equally good
 * candidates (R2.11).
 */
import { isVoicedBar, loudnessProfile, percentile90, VOICE_PRESENT_FRACTION } from "./loudness";
import type { BeatEnergies } from "./loudness";
import type { Passage } from "./passages";
import type { Role } from "./starterForm";

export type { Role } from "./starterForm";

export interface RoleCandidate {
  passage: Passage;
  /** Mean Bar loudness of the voice Lane across the Passage's Bars (0 when there is no voice Lane). */
  voiceMean: number;
  /** Mean Bar loudness of the band Lane across the Passage's Bars (0 when there is no band Lane). */
  bandMean: number;
  /** Summed mean Bar loudness of the instrument Lanes across the Passage's Bars. */
  instrumentMean: number;
  /** True when no Bar of the voice Lane in the Passage is a Voiced_Bar (always true with no voice Lane). */
  everyVoiceBarQuiet: boolean;
  /** True when an instrument Lane has sound in the Passage. */
  hasInstrumentSound: boolean;
  /** Beat index of the first Voiced_Bar that lies wholly inside the Passage, or null when none. */
  firstVoicedBeat: number | null;
  /** True when the Passage's tempo was not folded and its ratio to the already-chosen Session_Tempo is 0.99..1.01 (R3.4). Absent means not yet judged, treated as within. */
  withinTempo?: boolean;
}

const BEATS_PER_BAR = 4;

const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];

function keyOf(p: Passage): string {
  return `${p.startBeat}:${p.endBeat}`;
}

/** Picks the candidate with the lowest score; the rng is drawn only when several share it. */
function pickLowest(
  list: readonly RoleCandidate[],
  score: (c: RoleCandidate) => number,
  rng: () => number,
): RoleCandidate | null {
  let best = Infinity;
  let tied: RoleCandidate[] = [];
  for (const c of list) {
    const s = score(c);
    if (s < best) {
      best = s;
      tied = [c];
    } else if (s === best) {
      tied.push(c);
    }
  }
  if (tied.length === 0) return null;
  if (tied.length === 1) return tied[0] as RoleCandidate;
  const i = Math.min(tied.length - 1, Math.max(0, Math.floor(rng() * tied.length)));
  return tied[i] as RoleCandidate;
}

/** Takes above 1: how many of the best-scoring candidates the rng may choose among. */
export const TAKE_SPREAD = 4;

export interface AssignOptions {
  /** Take 1's choice per Role: a later Take drops it from a Role's pool when another candidate remains. */
  avoid?: Readonly<Partial<Record<Role, Passage>>>;
  /** Choose by rng among this many best candidates (1 or absent: the best, ties by rng). */
  spread?: number;
}

/** The `spread` lowest-scoring candidates (stable order); the rng picks one. Draws the rng once. */
function pickAmongBest(
  list: readonly RoleCandidate[],
  score: (c: RoleCandidate) => number,
  rng: () => number,
  spread: number,
  tie: (c: RoleCandidate) => number = () => 0,
): RoleCandidate | null {
  if (list.length === 0) return null;
  const ranked = list
    .map((c, i) => ({ c, i, s: score(c), t: tie(c) }))
    .sort((a, b) => a.s - b.s || a.t - b.t || a.i - b.i)
    .slice(0, Math.max(1, spread));
  const k = Math.min(ranked.length - 1, Math.max(0, Math.floor(rng() * ranked.length)));
  return (ranked[k] as { c: RoleCandidate }).c;
}

/** Two Passages overlap when they share more than an instant: touching ends do not overlap (R2.10). */
export function overlaps(a: Pick<Passage, "startBeat" | "endBeat">, b: Pick<Passage, "startBeat" | "endBeat">): boolean {
  return a.startBeat < b.endBeat && b.startBeat < a.endBeat;
}

/** Beats two Passages share (0 when they do not overlap). */
function overlapBeats(a: Pick<Passage, "startBeat" | "endBeat">, b: Pick<Passage, "startBeat" | "endBeat">): number {
  return Math.max(0, Math.min(a.endBeat, b.endBeat) - Math.max(a.startBeat, b.startBeat));
}

/** Largest set of pairwise non-overlapping Passages in a list already sorted by endBeat (earliest end first). */
function maxDisjoint(sortedByEnd: readonly Passage[], cap: number): number {
  let count = 0;
  let lastEnd = -Infinity;
  for (const p of sortedByEnd) {
    if (p.startBeat >= lastEnd && p.endBeat > p.startBeat) {
      count++;
      lastEnd = p.endBeat;
      if (count >= cap) return count;
    }
  }
  return count;
}

function byEnd(list: readonly Passage[]): Passage[] {
  return [...list].sort((a, b) => a.endBeat - b.endBeat || a.startBeat - b.startBeat);
}

/** Room (R2.10): among the withinTempo candidates, four pairwise non-overlapping Passages exist. */
export function hasRoom(candidates: readonly RoleCandidate[]): boolean {
  const within = candidates.filter((c) => c.withinTempo !== false).map((c) => c.passage);
  return maxDisjoint(byEnd(within), ROLES.length) >= ROLES.length;
}

/** What a Role prefers, given the Passages already chosen. */
interface RoleSpec {
  qualifying: readonly RoleCandidate[];
  score: (c: RoleCandidate) => number;
  ref: number;
}

/**
 * Assigns one Passage per Role. `candidates` must not be empty.
 * Roles are filled so that no two share a Passage whenever enough distinct candidates exist, and (R2.10)
 * so that no two overlap in time whenever the record has Room for four.
 */
export function assignRoles(
  candidates: readonly RoleCandidate[],
  hasVoiceLane: boolean,
  rng: () => number,
  options: AssignOptions = {},
): Readonly<Record<Role, Passage>> {
  const spread = options.spread ?? 1;
  if (candidates.length === 0) throw new RangeError("assignRoles needs at least one candidate");

  // The order Roles are filled in, and each Role's preference given what is already chosen.
  let order: readonly Role[];
  let specOf: (role: Role, chosen: Partial<Record<Role, Passage>>) => RoleSpec;
  if (hasVoiceLane) {
    // Global first Voiced_Bar.
    let firstVoiced: number | null = null;
    for (const c of candidates) {
      if (c.firstVoicedBeat !== null && (firstVoiced === null || c.firstVoicedBeat < firstVoiced)) {
        firstVoiced = c.firstVoicedBeat;
      }
    }
    const fv = firstVoiced;
    const verseRef = fv ?? 0;
    const containing =
      fv === null ? [] : candidates.filter((c) => c.passage.startBeat <= fv && fv + BEATS_PER_BAR <= c.passage.endBeat);
    const quiet = candidates.filter((c) => c.everyVoiceBarQuiet && c.bandMean > 0);
    const instrumental = candidates.filter((c) => c.everyVoiceBarQuiet);
    const withInstrument = instrumental.filter((c) => c.hasInstrumentSound);
    const bandOnly = instrumental.filter((c) => c.bandMean > 0);
    order = ["verse", "intro", "chorus", "break"];
    specOf = (role, chosen) => {
      const verseEnd = (chosen.verse as Passage | undefined)?.endBeat ?? 0;
      const chorusEnd = (chosen.chorus as Passage | undefined)?.endBeat ?? 0;
      switch (role) {
        case "verse":
          // Prefer the Passage whose first Bar holds the Voiced_Bar (smallest offset into the Passage).
          return { qualifying: containing, score: (c) => verseRef - c.passage.startBeat, ref: verseRef };
        case "intro":
          // A Passage with every voice Bar quiet while the band has sound; prefer the earliest.
          return { qualifying: quiet, score: (c) => c.passage.startBeat, ref: 0 };
        case "chorus": {
          // Loudest voiced Passage starting after the Verse ends, else the next Passage after it.
          const after = candidates.filter((c) => c.passage.startBeat >= verseEnd);
          const voicedAfter = after.filter((c) => !c.everyVoiceBarQuiet);
          return voicedAfter.length > 0
            ? { qualifying: voicedAfter, score: (c) => -(c.voiceMean + c.bandMean) / 2, ref: verseEnd }
            : { qualifying: after, score: (c) => c.passage.startBeat, ref: verseEnd };
        }
        default:
          // An Instrument_Passage holding instrument sound, else band-only; closest after the Chorus.
          return withInstrument.length > 0
            ? { qualifying: withInstrument, score: (c) => -c.instrumentMean, ref: chorusEnd }
            : { qualifying: bandOnly, score: (c) => Math.abs(c.passage.startBeat - chorusEnd), ref: chorusEnd };
      }
    };
  } else {
    // No voice Lane: everything comes from band + instrument loudness.
    const loud = (c: RoleCandidate): number => c.bandMean + c.instrumentMean;
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of candidates) {
      lo = Math.min(lo, loud(c));
      hi = Math.max(hi, loud(c));
    }
    const mid = (lo + hi) / 2;
    order = ["chorus", "intro", "break", "verse"];
    specOf = (role) => {
      if (role === "chorus") return { qualifying: candidates, score: (c) => -loud(c), ref: 0 };
      if (role === "verse") return { qualifying: candidates, score: (c) => Math.abs(loud(c) - mid), ref: 0 };
      return { qualifying: candidates, score: loud, ref: 0 };
    };
  }

  const greedy = greedyAssign(candidates, order, specOf, rng, options, spread);
  const picked = ROLES.map((r) => greedy[r] as Passage);
  let clash = false;
  for (let i = 0; i < picked.length && !clash; i++) {
    for (let j = i + 1; j < picked.length; j++) {
      if (overlaps(picked[i] as Passage, picked[j] as Passage)) {
        clash = true;
        break;
      }
    }
  }
  if (!clash || !hasRoom(candidates)) return greedy;
  return roomAssign(candidates, order, specOf, rng, options, spread) ?? greedy;
}

function greedyAssign(
  candidates: readonly RoleCandidate[],
  order: readonly Role[],
  specOf: (role: Role, chosen: Partial<Record<Role, Passage>>) => RoleSpec,
  rng: () => number,
  options: AssignOptions,
  spread: number,
): Readonly<Record<Role, Passage>> {
  const used = new Set<string>();
  const chosen: Partial<Record<Role, Passage>> = {};
  const unusedOf = (list: readonly RoleCandidate[]): RoleCandidate[] => list.filter((c) => !used.has(keyOf(c.passage)));
  const overlapWithChosen = (c: RoleCandidate): number => {
    let sum = 0;
    for (const r of ROLES) {
      const p = chosen[r];
      if (p !== undefined) sum += overlapBeats(c.passage, p);
    }
    return sum;
  };

  for (const role of order) {
    const { qualifying, score, ref } = specOf(role, chosen);
    const near = (c: RoleCandidate): number => Math.abs(c.passage.startBeat - ref);
    const avoided = options.avoid?.[role];
    const notAvoided = (list: readonly RoleCandidate[]): RoleCandidate[] => {
      if (avoided === undefined) return [...list];
      const kept = list.filter((c) => keyOf(c.passage) !== keyOf(avoided));
      return kept.length > 0 ? kept : [...list];
    };
    /** Among the best-scoring candidates, keep those with the least overlap onto the chosen Passages. */
    const bestThenLeastOverlap = (list: readonly RoleCandidate[], s: (c: RoleCandidate) => number): RoleCandidate[] => {
      let best = Infinity;
      for (const c of list) best = Math.min(best, s(c));
      const top = list.filter((c) => s(c) === best);
      let min = Infinity;
      for (const c of top) min = Math.min(min, overlapWithChosen(c));
      return top.filter((c) => overlapWithChosen(c) === min);
    };
    // Without Room the Role's preference wins and overlap only breaks ties (R2.10); with Room a clash
    // is resolved afterwards by roomAssign.
    const choose = (list: readonly RoleCandidate[], s: (c: RoleCandidate) => number): RoleCandidate | null =>
      spread > 1
        ? pickAmongBest(notAvoided(list), s, rng, spread, overlapWithChosen)
        : pickLowest(bestThenLeastOverlap(list, s), s, rng);
    const within = (c: RoleCandidate): boolean => c.withinTempo !== false;
    // Part A2: a withinTempo Passage is preferred; a Role takes a stretched one only when none is left (R3.4, R3.6).
    let pick = choose(unusedOf(qualifying).filter(within), score);
    if (pick === null) pick = choose(unusedOf(candidates).filter(within), near);
    if (pick === null) pick = choose(unusedOf(qualifying), score);
    if (pick === null) pick = choose(unusedOf(candidates), near);
    if (pick === null) pick = choose(qualifying.length > 0 ? qualifying : candidates, near);
    const passage = (pick as RoleCandidate).passage;
    used.add(keyOf(passage));
    chosen[role] = passage;
  }

  const out = {} as Record<Role, Passage>;
  for (const r of ROLES) out[r] = chosen[r] as Passage;
  return out;
}

/**
 * With Room: the non-overlapping assignment that is best by each Role's preference rank (qualifying and
 * withinTempo first, then withinTempo), Roles in fill order. After each choice the rest must still have Room,
 * checked exactly, so the search never dead-ends. The rng breaks ties at the front (or spreads, on a later Take).
 */
function roomAssign(
  candidates: readonly RoleCandidate[],
  order: readonly Role[],
  specOf: (role: Role, chosen: Partial<Record<Role, Passage>>) => RoleSpec,
  rng: () => number,
  options: AssignOptions,
  spread: number,
): Readonly<Record<Role, Passage>> | null {
  const pool = candidates.filter((c) => c.withinTempo !== false);
  const chosen: Partial<Record<Role, Passage>> = {};
  const picked: Passage[] = [];

  const stillRoom = (extra: Passage, remaining: number): boolean => {
    if (remaining === 0) return true;
    const rest = byEnd(
      pool.map((c) => c.passage).filter((p) => !overlaps(p, extra) && picked.every((q) => !overlaps(p, q))),
    );
    return maxDisjoint(rest, remaining) >= remaining;
  };

  for (let step = 0; step < order.length; step++) {
    const role = order[step] as Role;
    const { qualifying, score, ref } = specOf(role, chosen);
    const near = (c: RoleCandidate): number => Math.abs(c.passage.startBeat - ref);
    const avoided = options.avoid?.[role];
    const qualKeys = new Set(qualifying.map((c) => keyOf(c.passage)));
    const free = pool.filter((c) => picked.every((q) => !overlaps(c.passage, q)));
    const rankOf = (c: RoleCandidate): [number, number] => {
      const q = qualKeys.has(keyOf(c.passage));
      const avoid = avoided !== undefined && keyOf(c.passage) === keyOf(avoided) ? 1 : 0;
      return [(q ? 0 : 2) + avoid, q ? score(c) : near(c)];
    };
    const ranked = free
      .map((c, i) => ({ c, i, r: rankOf(c) }))
      .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i);
    // The candidates the rng may choose among: `spread` best, or those tied with the best.
    let front = 1;
    if (ranked.length > 1) {
      if (spread > 1) front = Math.min(spread, ranked.length);
      else {
        const first = (ranked[0] as { r: [number, number] }).r;
        while (front < ranked.length && (ranked[front] as { r: [number, number] }).r[0] === first[0] && (ranked[front] as { r: [number, number] }).r[1] === first[1]) front++;
      }
    }
    const list = ranked.map((x) => x.c);
    if (front > 1) {
      const k = Math.min(front - 1, Math.max(0, Math.floor(rng() * front)));
      const [hit] = list.splice(k, 1);
      list.unshift(hit as RoleCandidate);
    }
    const pick = list.find((c) => stillRoom(c.passage, order.length - step - 1));
    if (pick === undefined) return null;
    picked.push(pick.passage);
    chosen[role] = pick.passage;
  }
  const out = {} as Record<Role, Passage>;
  for (const r of ROLES) out[r] = chosen[r] as Passage;
  return out;
}
/** The per-Lane energies a caller has measured, all against the Beat_Lane's Beat_Map. */
export interface CandidateLanes {
  voice?: BeatEnergies | undefined;
  band?: BeatEnergies | undefined;
  instruments?: readonly BeatEnergies[] | undefined;
}

function prefixSums(profile: readonly number[]): number[] {
  const out = [0];
  for (const v of profile) out.push((out[out.length - 1] as number) + v);
  return out;
}

/** Mean of profile[from .. to] inclusive, using prefix sums; 0 for an empty range. */
function meanRange(prefix: readonly number[], from: number, to: number): number {
  if (to < from) return 0;
  return ((prefix[to + 1] as number) - (prefix[from] as number)) / (to - from + 1);
}

/**
 * Builds RoleCandidates for `passages` from per-Lane beat energies. The Bar at beat i is one entry of
 * a Lane's Loudness_Profile; a Passage covers the Bars starting at startBeat .. endBeat - 4.
 */
export function buildCandidates(passages: readonly Passage[], lanes: CandidateLanes): RoleCandidate[] {
  const voiceProfile = lanes.voice !== undefined ? loudnessProfile(lanes.voice) : null;
  const voiceP90 = voiceProfile !== null ? percentile90(voiceProfile) : 0;
  const voicePrefix = voiceProfile !== null ? prefixSums(voiceProfile) : null;
  const bandProfile = lanes.band !== undefined ? loudnessProfile(lanes.band) : null;
  const bandPrefix = bandProfile !== null ? prefixSums(bandProfile) : null;
  const instruments = (lanes.instruments ?? []).map((e) => {
    const profile = loudnessProfile(e);
    return { profile, prefix: prefixSums(profile), p90: percentile90(profile) };
  });

  const out: RoleCandidate[] = [];
  for (const passage of passages) {
    const first = passage.startBeat;
    const last = passage.endBeat - BEATS_PER_BAR;
    let firstVoicedBeat: number | null = null;
    if (voiceProfile !== null) {
      for (let b = first; b <= last; b++) {
        if (isVoicedBar(voiceProfile[b] ?? 0, voiceP90)) {
          firstVoicedBeat = b;
          break;
        }
      }
    }
    let instrumentMean = 0;
    let hasInstrumentSound = false;
    for (const inst of instruments) {
      const mean = meanRange(inst.prefix, first, Math.min(last, inst.profile.length - 1));
      instrumentMean += mean;
      if (mean > 0 && mean >= VOICE_PRESENT_FRACTION * inst.p90) hasInstrumentSound = true;
    }
    out.push({
      passage,
      voiceMean:
        voicePrefix !== null ? meanRange(voicePrefix, first, Math.min(last, (voiceProfile as number[]).length - 1)) : 0,
      bandMean:
        bandPrefix !== null ? meanRange(bandPrefix, first, Math.min(last, (bandProfile as number[]).length - 1)) : 0,
      instrumentMean,
      everyVoiceBarQuiet: firstVoicedBeat === null,
      hasInstrumentSound,
      firstVoicedBeat,
      withinTempo: true,
    });
  }
  return out;
}

/**
 * The Role-qualifying Passages of each Role (R3.2): the candidates that meet the Role's condition in
 * `assignRoles`, or every candidate when none does. Used to choose the Session_Tempo before any Passage
 * is accepted, so it ignores `withinTempo`.
 */
export function qualifyingByRole(
  candidates: readonly RoleCandidate[],
  hasVoiceLane: boolean,
): Readonly<Record<Role, readonly Passage[]>> {
  const passages = (list: readonly RoleCandidate[]): readonly Passage[] =>
    (list.length > 0 ? list : candidates).map((c) => c.passage);
  if (!hasVoiceLane) {
    const all = passages(candidates);
    return { intro: all, verse: all, chorus: all, break: all };
  }
  let firstVoiced: number | null = null;
  for (const c of candidates) {
    if (c.firstVoicedBeat !== null && (firstVoiced === null || c.firstVoicedBeat < firstVoiced)) firstVoiced = c.firstVoicedBeat;
  }
  const fv = firstVoiced;
  const verse = fv === null ? [] : candidates.filter((c) => c.passage.startBeat <= fv && fv + BEATS_PER_BAR <= c.passage.endBeat);
  const intro = candidates.filter((c) => c.everyVoiceBarQuiet && c.bandMean > 0);
  const chorus = candidates.filter((c) => !c.everyVoiceBarQuiet);
  const instrumental = candidates.filter((c) => c.everyVoiceBarQuiet);
  const withInstrument = instrumental.filter((c) => c.hasInstrumentSound);
  const brk = withInstrument.length > 0 ? withInstrument : instrumental.filter((c) => c.bandMean > 0);
  return { intro: passages(intro), verse: passages(verse), chorus: passages(chorus), break: passages(brk) };
}
