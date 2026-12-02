import { describe, expect, it } from "vitest";
import {
  allPassages,
  chooseBeatLane,
  isUsableBeatLane,
  passageTempo,
  passagesOfLength,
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
  it("folds 240 BPM to 120", () => {
    const l = lane("band", 40, 0.25);
    const p = passagesOfLength(l, 16)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo(120, 6);
  });
  it("folds 50 BPM to 100", () => {
    const l = lane("band", 40, 1.2);
    const p = passagesOfLength(l, 16)[0]!;
    expect(passageTempo(l, p)).toBeCloseTo(100, 6);
  });
});
