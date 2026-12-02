import { describe, expect, it } from "vitest";
import {
  allPassages,
  chooseBeatLane,
  isUsableBeatLane,
  passageTempo,
  passagesOfLength,
  tempoFold,
  type BeatLane,
} from "../../../src/app/audio/passages";

function lane(kind: string, count: number, interval = 0.5): BeatLane {
  const beats = Array.from({ length: count }, (_, i) => i * interval);
  return { kind, beats, durationSeconds: count * interval + 1 };
}

describe("isUsableBeatLane", () => {
  it("rejects a 32-beat lane", () => {
    expect(isUsableBeatLane(lane("band", 32))).toBe(false);
  });
  it("accepts a 33-beat lane", () => {
    expect(isUsableBeatLane(lane("band", 33))).toBe(true);
  });
});

describe("chooseBeatLane", () => {
  it("chooses band over voice when both are usable", () => {
    const voice = lane("voice", 64);
    const band = lane("band", 40);
    expect(chooseBeatLane([voice, band])).toBe(band);
  });
  it("falls back to voice when band is unusable", () => {
    const voice = lane("voice", 64);
    expect(chooseBeatLane([lane("band", 32), voice])).toBe(voice);
  });
});

describe("allPassages", () => {
  it("gives a blues lane with no 12-Bar Passage only 16 and 32 beat passages", () => {
    const l = lane("band", 40); // 39 intervals: 48 does not fit
    expect(passagesOfLength(l, 48)).toHaveLength(0);
    const lengths = new Set(allPassages(l, true).map((p) => p.endBeat - p.startBeat));
    expect(lengths).toEqual(new Set([16, 32]));
  });
  it("adds 48-beat passages for blues when one fits", () => {
    const lengths = new Set(allPassages(lane("band", 60), true).map((p) => p.endBeat - p.startBeat));
    expect(lengths).toEqual(new Set([16, 32, 48]));
  });
});

describe("passageTempo", () => {
  it("is 60 x beats / (end - start) for a tempo already in 60..180", () => {
    const l = lane("band", 40, 0.5);
    const p = passagesOfLength(l, 32)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo(120, 6);
    expect(tempoFold(l, p)).toBe(0);
  });
  it("uses the whole span, not the median interval", () => {
    // 15 intervals of 0.5 s and one of 1.7 s: span 9.2 s for 16 beats, 104.35 BPM; the median interval would say 120
    const beats = Array.from({ length: 40 }, (_, i) => i * 0.5 + (i >= 16 ? 1.2 : 0));
    const l: BeatLane = { kind: "band", beats, durationSeconds: 100 };
    const p = passagesOfLength(l, 16)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo((60 * 16) / (beats[16]! - beats[0]!), 9);
  });
  it("folds 240 BPM to 120 and counts one fold", () => {
    const l = lane("band", 40, 0.25);
    const p = passagesOfLength(l, 16)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo(120, 6);
    expect(tempoFold(l, p)).toBe(1);
  });
  it("folds 50 BPM to 100 and counts one fold", () => {
    const l = lane("band", 40, 1.2);
    const p = passagesOfLength(l, 16)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo(100, 6);
    expect(tempoFold(l, p)).toBe(1);
  });
});
