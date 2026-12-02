/**
 * better-songs task 4.4: unit tests for Role assignment (Requirement 2.3, 2.4, 2.5, 2.8, 2.9).
 */
import { describe, expect, it } from "vitest";
import type { Passage } from "../../../src/app/audio/passages";
import { assignRoles, buildCandidates } from "../../../src/app/audio/starterRoles";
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
