/**
 * better-songs task 4.4: unit tests for Role assignment (Requirement 2.3, 2.4, 2.5, 2.8, 2.9).
 */
import { describe, expect, it } from "vitest";
import type { Passage } from "../../../src/app/audio/passages";
import { assignRoles, buildCandidates, hasRoom, overlaps } from "../../../src/app/audio/starterRoles";
import type { RoleCandidate } from "../../../src/app/audio/starterRoles";

function passage(startBeat: number): Passage {
  return { startBeat, endBeat: startBeat + 16, start: startBeat * 0.5, end: (startBeat + 16) * 0.5, lengthBars: 4 };
}

/** 64 beat intervals: `fill` maps a per-passage list of four values onto them. */
function energies(perPassage: readonly [number, number, number, number]): number[] {
  return perPassage.flatMap((v) => new Array<number>(16).fill(v));
}

const P0 = passage(0);
const P1 = passage(16);
const P2 = passage(32);
const P3 = passage(48);
const PASSAGES = [P0, P1, P2, P3];
const rng = (): number => 0;

describe("assignRoles on a hand-built loudness profile", () => {
  // P0: band only (quiet voice). P1: voice enters on beat 16. P2: loudest. P3: band and an instrument, no voice.
  const lanes = {
    voice: energies([0, 1, 4, 0]),
    band: energies([0.5, 1, 2, 0.0625]),
    instruments: [energies([0, 0, 0, 0.25])],
  };

  it("builds candidates that match the profile", () => {
    const c = buildCandidates(PASSAGES, lanes);
    expect(c.map((x) => x.firstVoicedBeat)).toEqual([null, 16, 32, null]);
    expect(c.map((x) => x.everyVoiceBarQuiet)).toEqual([true, false, false, true]);
    expect(c.map((x) => x.hasInstrumentSound)).toEqual([false, false, false, true]);
  });

  it("gives Intro the quiet-voice Passage, Verse the first voiced Passage, Chorus the loudest voiced Passage after it, Break the instrument Passage", () => {
    const roles = assignRoles(buildCandidates(PASSAGES, lanes), true, rng);
    expect(roles.intro).toEqual(P0);
    expect(roles.verse).toEqual(P1);
    expect(roles.chorus).toEqual(P2);
    expect(roles.break).toEqual(P3);
  });
});

describe("assignRoles for a record with no voice Lane", () => {
  const lanes = { band: energies([0.5, 1, 2, 0.0625]), instruments: [energies([0, 0, 0, 0.0625])] };

  it("takes Chorus from the loudest and Intro and Break from the quietest Passages", () => {
    const roles = assignRoles(buildCandidates(PASSAGES, lanes), false, rng);
    expect(roles.chorus).toEqual(P2);
    expect(roles.intro).toEqual(P3);
    expect(roles.break).toEqual(P0);
    expect(roles.verse).toEqual(P1);
  });
});

describe("assignRoles with exactly one Passage", () => {
  const only = buildCandidates([P0], { voice: energies([1, 1, 1, 1]).slice(0, 16), band: energies([1, 1, 1, 1]).slice(0, 16) });

  it("gives all four Roles that Passage without throwing, with a voice Lane", () => {
    const roles = assignRoles(only, true, rng);
    expect([roles.intro, roles.verse, roles.chorus, roles.break]).toEqual([P0, P0, P0, P0]);
  });

  it("gives all four Roles that Passage without throwing, with no voice Lane", () => {
    const roles = assignRoles(only, false, rng);
    expect([roles.intro, roles.verse, roles.chorus, roles.break]).toEqual([P0, P0, P0, P0]);
  });

  it("does so for a Passage with no sound at all", () => {
    const silent: RoleCandidate = {
      passage: P0,
      voiceMean: 0,
      bandMean: 0,
      instrumentMean: 0,
      everyVoiceBarQuiet: true,
      hasInstrumentSound: false,
      firstVoicedBeat: null,
    };
    expect(() => assignRoles([silent], true, rng)).not.toThrow();
    expect(Object.values(assignRoles([silent], true, rng))).toEqual([P0, P0, P0, P0]);
  });
});

// ---- better-songs Part A2 (R2.10): Room and non-overlap ----

/** A band-only candidate (no voice Lane) of `len` beats starting at `startBeat`, with band loudness `band`. */
function bandCandidate(startBeat: number, len: 16 | 32, band: number): RoleCandidate {
  return {
    passage: { startBeat, endBeat: startBeat + len, start: startBeat * 0.5, end: (startBeat + len) * 0.5, lengthBars: (len / 4) as 4 | 8 },
    voiceMean: 0,
    bandMean: band,
    instrumentMean: 0,
    everyVoiceBarQuiet: true,
    hasInstrumentSound: false,
    firstVoicedBeat: null,
  };
}

const ROLE_NAMES = ["intro", "verse", "chorus", "break"] as const;

describe("assignRoles with Room (R2.10)", () => {
  // Four disjoint 16-beat Passages plus two quiet 32-beat Passages that overlap each other and the four.
  // Without the rule the Intro would take A (0 to 32) and the Break the next quietest, B (16 to 48).
  const cands = [
    bandCandidate(0, 32, 0),
    bandCandidate(16, 32, 1),
    bandCandidate(0, 16, 3),
    bandCandidate(16, 16, 4),
    bandCandidate(32, 16, 5),
    bandCandidate(48, 16, 6),
  ];

  it("has Room, and Break and Intro come from different stretches", () => {
    expect(hasRoom(cands)).toBe(true);
    const roles = assignRoles(cands, false, rng);
    expect(overlaps(roles.break, roles.intro)).toBe(false);
  });

  it("gives four pairwise non-overlapping Passages for any rng", () => {
    for (const r of [0, 0.3, 0.7, 0.999999]) {
      const roles = assignRoles(cands, false, () => r);
      const four = ROLE_NAMES.map((n) => roles[n]);
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(overlaps(four[i]!, four[j]!)).toBe(false);
    }
  });

  it("treats a Passage that ends where the next begins as not overlapping", () => {
    expect(overlaps({ startBeat: 0, endBeat: 16 }, { startBeat: 16, endBeat: 32 })).toBe(false);
    expect(overlaps({ startBeat: 0, endBeat: 17 }, { startBeat: 16, endBeat: 32 })).toBe(true);
  });

  it("does not count a Passage outside the Session_Tempo window towards Room", () => {
    const four = [bandCandidate(0, 16, 1), bandCandidate(16, 16, 2), bandCandidate(32, 16, 3), bandCandidate(48, 16, 4)];
    expect(hasRoom(four)).toBe(true);
    expect(hasRoom([...four.slice(0, 3), { ...(four[3] as RoleCandidate), withinTempo: false }])).toBe(false);
  });
});

describe("assignRoles with no Room (R2.10)", () => {
  it("a map just long enough for two 32-beat Passages has no Room, and every Role still gets a Passage", () => {
    const two = [bandCandidate(0, 32, 1), bandCandidate(32, 32, 2)];
    expect(hasRoom(two)).toBe(false);
    const roles = assignRoles(two, false, rng);
    const keys = new Set(ROLE_NAMES.map((n) => `${roles[n].startBeat}:${roles[n].endBeat}`));
    expect(keys.size).toBe(2);
  });

  it("four overlapping 32-beat Passages have no Room, and the four Roles get four distinct Passages", () => {
    const four = [0, 8, 16, 24].map((s, i) => bandCandidate(s, 32, i));
    expect(hasRoom(four)).toBe(false);
    const roles = assignRoles(four, false, rng);
    expect(new Set(ROLE_NAMES.map((n) => roles[n].startBeat)).size).toBe(4);
  });
});
