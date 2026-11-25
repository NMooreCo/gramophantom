// Feature: song-shelf, Property 94: Shelf_Index round-trip and a validator that never throws
// **Validates: Requirements 4.2, 4.13**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseShelfText, serializeShelf } from "../../src/app/audio/shelf";
import { shelfIndex } from "./generators";

const RUNS = { numRuns: 200 };
const REC = "rec-1";

describe("P94 Shelf_Index round-trip", () => {
  it("parse(serialize(s)) equals s, and serializing again gives the same text", () => {
    fc.assert(
      fc.property(shelfIndex(REC), (s) => {
        const text = serializeShelf(s);
        const parsed = parseShelfText(text, REC);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.shelf).toEqual(s);
        expect(serializeShelf(parsed.shelf)).toBe(text);
      }),
      RUNS,
    );
  });

  it("refuses a Shelf_Index written for another record", () => {
    fc.assert(
      fc.property(shelfIndex("rec-other"), (s) => {
        expect(parseShelfText(serializeShelf(s), REC).ok).toBe(false);
      }),
      RUNS,
    );
  });

  it("never throws on arbitrary strings, and anything it accepts round-trips", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: "binary", maxLength: 300 }), fc.string({ maxLength: 300 })), (text) => {
        const r = parseShelfText(text, REC);
        if (r.ok) expect(parseShelfText(serializeShelf(r.shelf), REC)).toEqual(r);
        else expect(typeof r.reason).toBe("string");
      }),
      RUNS,
    );
  });

  it("never throws on arbitrary JSON values, and anything it accepts round-trips", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const text = JSON.stringify(value) ?? "undefined";
        const r = parseShelfText(text, REC);
        if (r.ok) expect(parseShelfText(serializeShelf(r.shelf), REC)).toEqual(r);
        else expect(typeof r.reason).toBe("string");
      }),
      RUNS,
    );
  });

  it("never throws on a valid index with one field damaged", () => {
    fc.assert(
      fc.property(
        shelfIndex(REC),
        fc.constantFrom("format", "schemaVersion", "recordId", "active", "nextTake", "nextSeq", "songs"),
        fc.anything(),
        (s, key, damage) => {
          const obj = { ...JSON.parse(serializeShelf(s)), [key]: damage };
          const r = parseShelfText(JSON.stringify(obj) ?? "", REC);
          if (r.ok) expect(parseShelfText(serializeShelf(r.shelf), REC)).toEqual(r);
        },
      ),
      RUNS,
    );
  });
});
