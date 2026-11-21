import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseRange } from "../../src/worker/range.js";

const FULL = { kind: "full" };
const UNSAT = { kind: "unsatisfiable" };
const range = (start: number, end: number) => ({ kind: "range", start, end });

describe("parseRange", () => {
  it("handles a-b", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual(range(0, 99));
    expect(parseRange("bytes=10-10", 1000)).toEqual(range(10, 10));
  });

  it("clamps the end to the last byte", () => {
    expect(parseRange("bytes=900-5000", 1000)).toEqual(range(900, 999));
  });

  it("handles a-", () => {
    expect(parseRange("bytes=500-", 1000)).toEqual(range(500, 999));
  });

  it("handles -n, clamping to the whole file", () => {
    expect(parseRange("bytes=-100", 1000)).toEqual(range(900, 999));
    expect(parseRange("bytes=-5000", 1000)).toEqual(range(0, 999));
  });

  it("is unsatisfiable when the start is at or past the end", () => {
    expect(parseRange("bytes=1000-", 1000)).toEqual(UNSAT);
    expect(parseRange("bytes=1000-2000", 1000)).toEqual(UNSAT);
    expect(parseRange("bytes=99999999999999999999999-", 1000)).toEqual(UNSAT);
  });

  it("is unsatisfiable for bytes=-0 and for any range on an empty file", () => {
    expect(parseRange("bytes=-0", 1000)).toEqual(UNSAT);
    expect(parseRange("bytes=0-", 0)).toEqual(UNSAT);
    expect(parseRange("bytes=-5", 0)).toEqual(UNSAT);
  });

  it("ignores a malformed header and sends the full body", () => {
    for (const header of ["", "bytes", "bytes=", "bytes=-", "bytes=abc", "bytes=1-2-3", "bytes=a-b", "items=0-5", "0-5", "bytes=5-2", "bytes= 1 - 2", "bytes=+1-2", "bytes=1.5-2"]) {
      expect(parseRange(header, 1000), header).toEqual(FULL);
    }
  });

  it("ignores a header with several ranges", () => {
    expect(parseRange("bytes=0-1,5-6", 1000)).toEqual(FULL);
    expect(parseRange("bytes=0-1, 5-6", 1000)).toEqual(FULL);
  });

  it("sends the full body when there is no header", () => {
    expect(parseRange(null, 1000)).toEqual(FULL);
    expect(parseRange(undefined, 1000)).toEqual(FULL);
  });

  it("never returns a range outside the file", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 0, max: 5000 }), (header, size) => {
        const r = parseRange(header, size);
        if (r.kind === "range") {
          expect(r.start).toBeGreaterThanOrEqual(0);
          expect(r.start).toBeLessThanOrEqual(r.end);
          expect(r.end).toBeLessThan(size);
        }
      }),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.nat(6000), fc.nat(6000), fc.integer({ min: 0, max: 5000 }), (a, b, size) => {
        const r = parseRange(`bytes=${a}-${b}`, size);
        if (r.kind === "range") {
          expect(r.start).toBe(a);
          expect(r.end).toBe(Math.min(b, size - 1));
        } else if (r.kind === "unsatisfiable") {
          expect(a).toBeGreaterThanOrEqual(size);
        }
      }),
      { numRuns: 300 },
    );
  });
});
