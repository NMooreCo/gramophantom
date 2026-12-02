import { describe, expect, it } from "vitest";
import type { BeatLane, Passage } from "../../../src/app/audio/passages";
import { chooseSessionTempo, isWithinTempo, planTempo } from "../../../src/app/audio/starterTempo";
import type { Role } from "../../../src/app/audio/starterForm";

/** One 16-beat segment per tempo; segment k is the Passage with startBeat 16k. */
function build(tempos: readonly number[]): { lane: BeatLane; seg: Passage[] } {
  const beats: number[] = [0];
  const seg: Passage[] = [];
  for (const bpm of tempos) {
    const startBeat = beats.length - 1;
    for (let i = 0; i < 16; i++) beats.push((beats[beats.length - 1] as number) + 60 / bpm);
    const endBeat = startBeat + 16;
    seg.push({
      startBeat,
      endBeat,
      start: beats[startBeat] as number,
      end: beats[endBeat] as number,
      lengthBars: 4,
    });
  }
  return { lane: { kind: "band", beats, durationSeconds: (beats[beats.length - 1] as number) + 1 }, seg };
}

function roles(p: readonly Passage[]): Record<Role, Passage> {
  return { intro: p[0] as Passage, verse: p[1] as Passage, chorus: p[2] as Passage, break: p[3] as Passage };
}

const NO_ALTS: Record<Role, readonly Passage[]> = { intro: [], verse: [], chorus: [], break: [] };

function qualifying(r: Partial<Record<Role, readonly Passage[]>>): Record<Role, readonly Passage[]> {
  return { ...NO_ALTS, ...r };
}

describe("chooseSessionTempo", () => {
  it("is the rounded median of the distinct qualifying Passages' span tempos", () => {
    const { lane, seg } = build([90, 100, 110, 120]);
    expect(chooseSessionTempo(lane, qualifying({ intro: [seg[0]!], verse: [seg[1]!], chorus: [seg[2]!], break: [seg[3]!] }))).toBe(105);
  });

  it("counts a Passage listed under two Roles once", () => {
    const { lane, seg } = build([90, 100, 130]);
    const dup = qualifying({ intro: [seg[0]!], verse: [seg[0]!], chorus: [seg[1]!, seg[2]!] });
    expect(chooseSessionTempo(lane, dup)).toBe(100);
  });
});

describe("planTempo", () => {
  it("chooses the Session_Tempo first, from the qualifying Passages, not from the final picks", () => {
    const { lane, seg } = build([100, 100, 100, 130, 100]);
    const alts = qualifying({ intro: [seg[0]!], verse: [seg[1]!], chorus: [seg[2]!], break: [seg[3]!, seg[4]!] });
    const plan = planTempo(lane, roles(seg), alts);
    expect(plan.sessionTempo).toBe(chooseSessionTempo(lane, alts));
    expect(plan.sessionTempo).toBe(100);
  });

  it("uses a given Session_Tempo as it is", () => {
    const { lane, seg } = build([100, 100, 100, 100]);
    expect(planTempo(lane, roles(seg), NO_ALTS, 100).sessionTempo).toBe(100);
    expect(planTempo(lane, roles(seg), NO_ALTS, 120).sessionTempo).toBe(120);
  });

  it("keeps a within-tempo pick and marks nothing", () => {
    const { lane, seg } = build([100, 100, 100, 100]);
    const plan = planTempo(lane, roles(seg), NO_ALTS, 100);
    expect(plan.passages).toEqual(roles(seg));
    expect(Object.values(plan.mustStretch)).toEqual([false, false, false, false]);
  });

  it("replaces an out-of-window pick with the within-tempo alternative", () => {
    const { lane, seg } = build([100, 100, 100, 130, 100]);
    const plan = planTempo(lane, roles(seg), qualifying({ break: [seg[4] as Passage] }), 100);
    expect(plan.passages.break).toEqual(seg[4]);
    expect(plan.passages.intro).toEqual(seg[0]);
    expect(isWithinTempo(lane, plan.passages.break, plan.sessionTempo)).toBe(true);
    expect(plan.mustStretch.break).toBe(false);
  });

  it("takes the earliest within-tempo alternative", () => {
    const { lane, seg } = build([100, 100, 100, 130, 100, 100]);
    const plan = planTempo(lane, roles(seg), qualifying({ break: [seg[5]!, seg[4]!] }), 100);
    expect(plan.passages.break).toEqual(seg[4]);
  });

  it("rejects a Passage whose tempo was folded, even when the folded value matches", () => {
    const { lane, seg } = build([100, 100, 100, 50]);
    expect(isWithinTempo(lane, seg[3]!, 100)).toBe(false);
    const plan = planTempo(lane, roles(seg), NO_ALTS, 100);
    expect(plan.mustStretch.break).toBe(true);
  });

  it("marks only the Role with no Passage within 1% as mustStretch", () => {
    const { lane, seg } = build([100, 100, 100, 130, 140]);
    const plan = planTempo(lane, roles(seg), qualifying({ break: [seg[4] as Passage] }), 100);
    expect(plan.passages.break).toEqual(seg[3]);
    expect(plan.mustStretch).toEqual({ intro: false, verse: false, chorus: false, break: true });
  });

  it("marks every Role when none is within 1% of the Session_Tempo", () => {
    const { lane, seg } = build([90, 100, 110, 120]);
    const plan = planTempo(lane, roles(seg), qualifying({ intro: [seg[0]!], verse: [seg[1]!], chorus: [seg[2]!], break: [seg[3]!] }));
    expect(plan.sessionTempo).toBe(105);
    expect(Object.values(plan.mustStretch)).toEqual([true, true, true, true]);
  });
});
