import { describe, expect, it } from "vitest";
import { auditionPhrase } from "../../../src/app/audio/auditionPhrase.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

describe("auditionPhrase", () => {
  it("is C major from C4 with no key", () => {
    const phrase = auditionPhrase(null);
    expect(phrase.map((n) => n.note)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(phrase.map((n) => n.startStep)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    expect(phrase.every((n) => n.steps === 2 && n.velocity === 96)).toBe(true);
  });

  it("has 8 notes, all on the key's scale, starting on the tonic", () => {
    for (const key of [
      { tonic: 2, mode: "major", cents: 0 },
      { tonic: 9, mode: "minor", cents: -20 },
      { tonic: 11, mode: "minor", cents: 10 },
    ] as RecordKey[]) {
      const phrase = auditionPhrase(key);
      const scale = key.mode === "major" ? MAJOR : MINOR;
      expect(phrase).toHaveLength(8);
      expect(phrase[0]!.note).toBe(60 + key.tonic);
      for (const n of phrase) expect(scale).toContain((((n.note - key.tonic) % 12) + 12) % 12);
    }
  });

  it("is repeatable", () => {
    const key: RecordKey = { tonic: 7, mode: "minor", cents: 0 };
    expect(auditionPhrase(key)).toEqual(auditionPhrase({ ...key }));
    expect(auditionPhrase(null)).toEqual(auditionPhrase(null));
  });
});
