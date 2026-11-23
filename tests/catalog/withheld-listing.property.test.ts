import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { withheldListing } from "../../src/catalog/listing.js";
import type { StemRow } from "../../src/catalog/types.js";

// Model-based check of withheldListing against a brute-force oracle.
// **Validates: Requirements 9.1, 9.2, 9.3, 9.5**

const kindArb = fc.constantFrom(
  "voice",
  "band",
  "original",
  "clean",
  "dust",
  "instrument-banjo",
  "instrument-clarinet",
  "instrument-trombone",
  "instrument-",
  "instrument-Bad",
  "instrument-a--b",
  "instrument-" + "x".repeat(41),
  "drums",
  "",
);

const rowArb = fc.record({
  kind: kindArb,
  format: fc.constantFrom("wav", "mp3", "flac", "ogg"),
  status: fc.constantFrom("published", "withheld", "pending", "archived", ""),
  bytes: fc.nat(),
  r2Key: fc.string(),
});

function toRow(r: { kind: string; format: string; status: string; bytes: number; r2Key: string }): StemRow {
  return {
    sideId: "side-1",
    kind: r.kind,
    format: r.format,
    r2Key: r.r2Key,
    bytes: r.bytes,
    sha256: "0".repeat(64),
    durationSec: null,
    kbps: null,
    sourceUrl: "https://example.test",
    model: null,
    modelVersion: null,
    settings: null,
    quality: null,
    status: r.status,
  } as unknown as StemRow;
}

function validSeparable(kind: string): boolean {
  if (kind === "voice" || kind === "band") return true;
  const m = /^instrument-(.+)$/.exec(kind);
  return m !== null && m[1]!.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(m[1]!);
}

function oracle(rows: readonly StemRow[]): { kind: string }[] {
  const kinds: string[] = [];
  rows.forEach((row) => {
    if (row.status !== "withheld") return;
    if (!validSeparable(row.kind)) return;
    if (rows.some((o) => o.status === "published" && o.kind === row.kind)) return;
    if (!kinds.includes(row.kind)) kinds.push(row.kind);
  });
  const rank = (k: string) => (k === "voice" ? 0 : k === "band" ? 1 : 2);
  return kinds
    .map((kind, i) => ({ kind, i }))
    .sort((a, b) => rank(a.kind) - rank(b.kind) || a.i - b.i)
    .map((x) => ({ kind: x.kind }));
}

describe("withheldListing (model-based)", () => {
  it("matches the brute-force oracle on any rows", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 25 }), (raw) => {
        const rows = raw.map(toRow);
        expect(withheldListing(rows)).toEqual(oracle(rows));
      }),
      { numRuns: 300 },
    );
  });

  it("returns only objects whose single own key is kind, and does not mutate input", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 25 }), (raw) => {
        const rows = raw.map(toRow);
        const before = JSON.stringify(rows);
        const out = withheldListing(rows);
        for (const item of out) expect(Object.keys(item)).toEqual(["kind"]);
        expect(new Set(out.map((o) => o.kind)).size).toBe(out.length);
        expect(JSON.stringify(rows)).toBe(before);
      }),
      { numRuns: 100 },
    );
  });
});
