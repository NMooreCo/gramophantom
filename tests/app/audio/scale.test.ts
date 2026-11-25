import { describe, expect, it } from "vitest";
import type { RecordKey } from "../../../src/app/audio/recordKey";
import { scaleRows, snapToScale } from "../../../src/app/audio/scale";

const cMajor: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const aMinor: RecordKey = { tonic: 9, mode: "minor", cents: 0 };
const gMajor: RecordKey = { tonic: 7, mode: "major", cents: 0 };

describe("scaleRows", () => {
  it("lists C major notes from the bottom of MIDI", () => {
    expect(scaleRows(cMajor).slice(0, 8)).toEqual([0, 2, 4, 5, 7, 9, 11, 12]);
  });

  it("A minor holds the same notes as C major", () => {
    expect(scaleRows(aMinor)).toEqual(scaleRows(cMajor));
  });

  it("starts a major scale from the tonic's pitch class", () => {
    const rows = scaleRows(gMajor);
    expect(rows).toContain(66); // F#4
    expect(rows).not.toContain(65); // F4
    expect(rows.every((n) => n >= 0 && n <= 127)).toBe(true);
  });
});

describe("snapToScale", () => {
  it("leaves an on-scale note unchanged", () => {
    expect(snapToScale(60, cMajor)).toBe(60);
  });

  it("moves an off-scale note to the nearest scale note", () => {
    expect(snapToScale(68, cMajor)).toBe(67); // G# is 1 from G, 1 from A: tie, down
    expect(snapToScale(70, aMinor)).toBe(69); // A# is 1 from A, 1 from B: tie, down
    expect(snapToScale(66, gMajor)).toBe(66); // F# is on G major
  });

  it("sends a tie down", () => {
    expect(snapToScale(61, cMajor)).toBe(60);
    expect(snapToScale(63, cMajor)).toBe(62);
  });

  it("clamps to 0..127", () => {
    expect(snapToScale(-20, cMajor)).toBe(0);
    expect(snapToScale(500, cMajor)).toBeLessThanOrEqual(127);
    expect(snapToScale(500, cMajor)).toBeGreaterThanOrEqual(0);
  });
});
