// Property 35: Record key round-trip (song-builder, Requirements 1.8, 1.9, 1.10).
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatRecordKey, parseRecordKey } from "../../src/app/audio/recordKey";
import { recordKey } from "./generators";

describe("P35 Record key round-trip", () => {
  it("P35: parseRecordKey(formatRecordKey(k)) equals k for every valid RecordKey", () => {
    // **Validates: Requirements 1.8, 1.9, 1.10**
    fc.assert(
      fc.property(recordKey(), (k) => {
        expect(parseRecordKey(formatRecordKey(k))).toEqual(k);
      }),
      { numRuns: 100 },
    );
  });
});
