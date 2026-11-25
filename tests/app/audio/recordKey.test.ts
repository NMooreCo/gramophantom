import { describe, it, expect } from "vitest";
import { formatRecordKey, parseRecordKey } from "../../../src/app/audio/recordKey";

describe("recordKey", () => {
  it("parses example strings", () => {
    expect(parseRecordKey("C minor -18c")).toEqual({ tonic: 0, mode: "minor", cents: -18 });
    expect(parseRecordKey("G major +5c")).toEqual({ tonic: 7, mode: "major", cents: 5 });
    expect(parseRecordKey("A# major +0c")).toEqual({ tonic: 10, mode: "major", cents: 0 });
  });

  it("formats example keys", () => {
    expect(formatRecordKey({ tonic: 0, mode: "minor", cents: -18 })).toBe("C minor -18c");
    expect(formatRecordKey({ tonic: 7, mode: "major", cents: 5 })).toBe("G major +5c");
  });

  it("accepts the cents limits and refuses beyond them", () => {
    expect(parseRecordKey("B minor +50c")?.cents).toBe(50);
    expect(parseRecordKey("B minor -50c")?.cents).toBe(-50);
    expect(parseRecordKey("B minor +51c")).toBeNull();
    expect(parseRecordKey("B minor -99c")).toBeNull();
  });

  it("refuses flats, wrong modes, a missing sign and stray text", () => {
    for (const bad of ["Bb major +0c", "C dorian +0c", "C major 5c", "C major +5", " C major +5c", "c major +5c"]) {
      expect(parseRecordKey(bad)).toBeNull();
    }
  });

  it("returns no key (null) for empty text, the 'no key' fallback", () => {
    expect(parseRecordKey("")).toBeNull();
  });
});
