import { describe, expect, it } from "vitest";
import { passageTempo, stretchRatio } from "../../../src/app/audio/passages";
import type { BeatLane, Passage } from "../../../src/app/audio/passages";
import { planTempo } from "../../../src/app/audio/starterTempo";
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

describe("planTempo", () => {
  it("gives the rounded median for four known tempos", () => {
    const { lane, seg } = build([90, 100, 110, 120]);
    const plan = planTempo(lane, roles(seg), NO_ALTS);
    expect(plan.sessionTempo).toBe(105);
  });

  it("gives the middle value when two tempos tie at the median", () => {
    const { lane, seg } = build([100, 100, 100, 100]);
    const plan = planTempo(lane, roles(seg), NO_ALTS);
    expect(plan.sessionTempo).toBe(100);
    expect(Object.values(plan.mustStretch)).toEqual([false, false, false, false]);
  });

  it("replaces an out-of-range Passage with an in-range alternative", () => {
    const { lane, seg } = build([100, 100, 100, 130, 100]);
    const plan = planTempo(lane, roles(seg), { ...NO_ALTS, break: [seg[4] as Passage] });
    expect(plan.passages.break).toEqual(seg[4]);
    expect(plan.passages.intro).toEqual(seg[0]);
    expect(plan.sessionTempo).toBe(100);
    const ratio = stretchRatio(passageTempo(lane, plan.passages.break), plan.sessionTempo);
    expect(ratio).toBeGreaterThanOrEqual(0.97);
    expect(ratio).toBeLessThanOrEqual(1.03);
    expect(plan.mustStretch.break).toBe(false);
  });

  it("marks only the Role with no in-range alternative as mustStretch", () => {
    const { lane, seg } = build([100, 100, 100, 130, 140]);
    const plan = planTempo(lane, roles(seg), { ...NO_ALTS, break: [seg[4] as Passage] });
    expect(plan.sessionTempo).toBe(100);
    expect(plan.mustStretch).toEqual({ intro: false, verse: false, chorus: false, break: true });
  });

  it("marks mustStretch when a Role has no alternatives at all", () => {
    const { lane, seg } = build([100, 100, 100, 130]);
    const plan = planTempo(lane, roles(seg), NO_ALTS);
    expect(plan.mustStretch).toEqual({ intro: false, verse: false, chorus: false, break: true });
  });
});
