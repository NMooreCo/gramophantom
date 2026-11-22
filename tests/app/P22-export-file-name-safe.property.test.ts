// Feature: record-shop, Property 5: P22 - Export file names are safe on Windows, macOS and Linux
// Validates: Requirement 7.4 (R5.1)
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { exportFileName, type FileNameParts } from "../../src/app/lib/fileName";
import { extension, nameParts } from "./generators";

const DEVICE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/;
const utf8 = (s: string) => new TextEncoder().encode(s).length;

describe("Feature: record-shop, Property 5: P22 - export file names are safe", () => {
  it("holds every clause for arbitrary name parts and either extension", () => {
    fc.assert(
      fc.property(nameParts, extension, (raw, ext) => {
        const parts = raw as unknown as FileNameParts;
        const ext2 = ext as ".wav" | ".txt";
        const name = exportFileName(parts, ext2);

        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(120);
        expect(utf8(name)).toBeLessThanOrEqual(240);
        expect(name).not.toMatch(/[<>:"/\\|?*]/);
        expect(name).not.toMatch(/[\u0000-\u001F\u007F-\u009F]/);
        expect(name).not.toMatch(/(^[. ])|([. ]$)/);
        expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
        const first = (name.split(".")[0] ?? "").replace(/ +$/, "").toUpperCase();
        expect(first).not.toMatch(DEVICE);
        expect(name.endsWith(ext2)).toBe(true);
        expect(exportFileName(parts, ext2)).toBe(name);
      }),
      { numRuns: 200 },
    );
  });
});
