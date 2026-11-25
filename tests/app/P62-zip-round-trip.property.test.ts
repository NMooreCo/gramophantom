// P62: The zip round-trip (the-program R22).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { crc32, writeZip } from "../../src/app/audio/zip.js";
import { readZip } from "./audio/zipReader.js";

const name = fc.string({ minLength: 1, maxLength: 40, unit: "grapheme" }).filter((s) => !/[\\/]/.test(s) && s !== "." && s !== "..");

describe("P62 zip", () => {
  it("P62: the directory's count and sizes are the real ones, each CRC matches, and reading returns every name and its bytes", () => {
    // **Validates: Requirements 22.1, 22.3, 22.6**
    fc.assert(
      fc.property(fc.uniqueArray(fc.record({ name, bytes: fc.uint8Array({ maxLength: 2000 }) }), { selector: (e) => e.name, maxLength: 12 }), (entries) => {
        const r = writeZip(entries);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const back = readZip(r.bytes);
        expect(back.count).toBe(entries.length);
        back.entries.forEach((e, i) => {
          const want = entries[i]!;
          expect(e.name).toBe(want.name);
          expect([...e.bytes]).toEqual([...want.bytes]);
          expect(e.size).toBe(want.bytes.length);
          expect(e.compressed).toBe(want.bytes.length);
          expect(e.crc).toBe(crc32(want.bytes));
        });
        expect(writeZip(entries)).toEqual(r);
      }),
      { numRuns: 100 },
    );
  });
  it("P62: refuses an empty, path-bearing, too long or repeated name", () => {
    // **Validates: Requirements 22.4, 22.5**
    const b = new Uint8Array(1);
    expect(writeZip([{ name: "", bytes: b }])).toMatchObject({ ok: false, reason: "empty-name" });
    expect(writeZip([{ name: "a/b.wav", bytes: b }])).toMatchObject({ ok: false, reason: "bad-name" });
    expect(writeZip([{ name: "..", bytes: b }])).toMatchObject({ ok: false, reason: "bad-name" });
    expect(writeZip([{ name: "x".repeat(256), bytes: b }])).toMatchObject({ ok: false, reason: "name-too-long" });
    expect(writeZip([{ name: "a", bytes: b }, { name: "a", bytes: b }])).toMatchObject({ ok: false, reason: "duplicate-name" });
    expect(crc32(new Uint8Array([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39]))).toBe(0xcbf43926);
  });
});
