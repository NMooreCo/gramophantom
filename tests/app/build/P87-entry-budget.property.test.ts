// Feature: first-load, Property P87: the entry budget fails exactly when the entry chunk is over it.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { budgetFailures, entryGzip, formatSizes } from "../../../scripts/check-bundle";
import type { ChunkSize } from "../../../scripts/check-bundle";

const chunk: fc.Arbitrary<ChunkSize> = fc.record({
  file: fc.stringMatching(/^assets\/[a-z]{1,10}-[A-Za-z0-9]{8}\.js$/),
  raw: fc.nat({ max: 2_000_000 }),
  gzip: fc.nat({ max: 600_000 }),
  entry: fc.boolean(),
});
const chunks = fc.uniqueArray(chunk, { selector: (c) => c.file, maxLength: 12 });

describe("P87 entry budget", () => {
  it("fails once when the entry's gzip bytes are over the budget, and never otherwise", () => {
    fc.assert(
      fc.property(chunks, fc.nat({ max: 1_000_000 }), (sizes, budget) => {
        const total = sizes.filter((s) => s.entry).reduce((n, s) => n + s.gzip, 0);
        expect(entryGzip(sizes)).toBe(total);
        const failures = budgetFailures(sizes, budget);
        expect(failures.length).toBe(total > budget ? 1 : 0);
        if (failures.length === 1) {
          expect(failures[0]).toContain(String(total));
          expect(failures[0]).toContain(String(budget));
        }
      }),
    );
  });

  it("prints one line per chunk with its file, raw and gzip size", () => {
    fc.assert(
      fc.property(chunks, (sizes) => {
        const lines = formatSizes(sizes);
        expect(lines.length).toBe(sizes.length);
        sizes.forEach((s, i) => {
          const line = lines[i] as string;
          expect(line).toContain(s.file);
          expect(line).toContain(`${s.raw} B raw`);
          expect(line).toContain(`${s.gzip} B gzip`);
          expect(line.endsWith("entry")).toBe(s.entry);
        });
      }),
    );
  });
});
