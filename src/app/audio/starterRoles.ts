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
): RoleCandidate | null {
  if (list.length === 0) return null;
  const ranked = list
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, Math.max(1, spread));
  const k = Math.min(ranked.length - 1, Math.max(0, Math.floor(rng() * ranked.length)));
  return (ranked[k] as { c: RoleCandidate }).c;
}

/**
 * Assigns one Passage per Role. `candidates` must not be empty.
 * Roles are filled so that no two share a Passage whenever enough distinct candidates exist.
 */
export function assignRoles(
  candidates: readonly RoleCandidate[],
  hasVoiceLane: boolean,
  rng: () => number,
  options: AssignOptions = {},
): Readonly<Record<Role, Passage>> {
  const spread = options.spread ?? 1;
  if (candidates.length === 0) throw new RangeError("assignRoles needs at least one candidate");
  const used = new Set<string>();
  const chosen: Partial<Record<Role, Passage>> = {};

  const unusedOf = (list: readonly RoleCandidate[]): RoleCandidate[] => list.filter((c) => !used.has(keyOf(c.passage)));

  /** Pick among `qualifying` (unused first); else the nearest unused by `ref`; else the nearest overall. */
  const fill = (
    role: Role,
    qualifying: readonly RoleCandidate[],
    score: (c: RoleCandidate) => number,
    ref: number,
  ): Passage => {
    const near = (c: RoleCandidate): number => Math.abs(c.passage.startBeat - ref);
    const avoided = options.avoid?.[role];
    const notAvoided = (list: readonly RoleCandidate[]): RoleCandidate[] => {
      if (avoided === undefined) return [...list];
      const kept = list.filter((c) => keyOf(c.passage) !== keyOf(avoided));
      return kept.length > 0 ? kept : [...list];
    };
    const choose = (list: readonly RoleCandidate[], s: (c: RoleCandidate) => number): RoleCandidate | null =>
      spread > 1 ? pickAmongBest(notAvoided(list), s, rng, spread) : pickLowest(list, s, rng);
    let pick = choose(unusedOf(qualifying), score);
    if (pick === null) pick = choose(unusedOf(candidates), near);
    if (pick === null) pick = choose(qualifying.length > 0 ? qualifying : candidates, near);
    const passage = (pick as RoleCandidate).passage;
    used.add(keyOf(passage));
    chosen[role] = passage;
    return passage;
  };

  if (hasVoiceLane) {
    // Global first Voiced_Bar.
    let firstVoiced: number | null = null;
    for (const c of candidates) {
      if (c.firstVoicedBeat !== null && (firstVoiced === null || c.firstVoicedBeat < firstVoiced)) {
        firstVoiced = c.firstVoicedBeat;
      }
    }

    // Verse first (it is the anchor); Intro must not take its Passage, so Verse is placed before the
    // others and Intro still reads its own condition.
    const containing =
      firstVoiced === null
        ? []
        : candidates.filter(
            (c) => c.passage.startBeat <= firstVoiced! && firstVoiced! + BEATS_PER_BAR <= c.passage.endBeat,
          );
    // Prefer the Passage whose first Bar holds the Voiced_Bar (smallest offset into the Passage).
    const verseRef = firstVoiced ?? 0;
    const verse = fill("verse", containing, (c) => verseRef - c.passage.startBeat, verseRef);

    // Intro: a Passage with every voice Bar quiet while the band has sound; prefer the earliest.
    const quiet = candidates.filter((c) => c.everyVoiceBarQuiet && c.bandMean > 0);
    fill("intro", quiet, (c) => c.passage.startBeat, 0);

    // Chorus: loudest voiced Passage starting after the Verse ends, else the next Passage after it.
    const after = candidates.filter((c) => c.passage.startBeat >= verse.endBeat);
    const voicedAfter = after.filter((c) => !c.everyVoiceBarQuiet);
    let chorus: Passage;
    if (voicedAfter.length > 0) {
      chorus = fill("chorus", voicedAfter, (c) => -(c.voiceMean + c.bandMean) / 2, verse.endBeat);
    } else {
      chorus = fill("chorus", after, (c) => c.passage.startBeat, verse.endBeat);
    }

    // Break: an Instrument_Passage holding instrument sound, else band-only.
    const instrumental = candidates.filter((c) => c.everyVoiceBarQuiet);
    const withInstrument = instrumental.filter((c) => c.hasInstrumentSound);
    const bandOnly = instrumental.filter((c) => c.bandMean > 0);
    const breakPool = withInstrument.length > 0 ? withInstrument : bandOnly;
    // Prefer the pool member with the most instrument sound, else the closest after the Chorus.
    if (withInstrument.length > 0) {
      fill("break", breakPool, (c) => -c.instrumentMean, chorus.endBeat);
    } else {
      fill("break", breakPool, (c) => Math.abs(c.passage.startBeat - chorus.endBeat), chorus.endBeat);
    }
  } else {
    // No voice Lane: everything comes from band + instrument loudness.
    const loud = (c: RoleCandidate): number => c.bandMean + c.instrumentMean;
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of candidates) {
      lo = Math.min(lo, loud(c));
      hi = Math.max(hi, loud(c));
    }
    fill("chorus", candidates, (c) => -loud(c), 0);
    fill("intro", candidates, (c) => loud(c), 0);
    fill("break", candidates, (c) => loud(c), 0);
    const mid = (lo + hi) / 2;
    fill("verse", candidates, (c) => Math.abs(loud(c) - mid), 0);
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
    });
  }
  return out;
}
