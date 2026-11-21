import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseBio } from "../../src/catalog/bios.js";

const good = (approved: string, sources: string[], text = "Played cornet in New Orleans.") =>
  ["---", `approved: ${approved}`, "sources:", ...sources.map((s) => `  - ${s}`), "---", text, ""].join("\n");

describe("parseBio", () => {
  it("returns the bio when approved is true and a source exists", () => {
    expect(parseBio(good("true", ["https://example.org/a", "https://example.org/b"]))).toEqual({
      text: "Played cornet in New Orleans.",
      sources: ["https://example.org/a", "https://example.org/b"],
    });
  });

  it("reads CRLF files", () => {
    expect(parseBio(good("true", ["https://example.org/a"]).replace(/\n/g, "\r\n"))?.sources).toEqual([
      "https://example.org/a",
    ]);
  });

  it("gives no bio without front matter", () => {
    expect(parseBio("Just some text.")).toBeNull();
    expect(parseBio("")).toBeNull();
  });

  it("gives no bio when the front matter never closes", () => {
    expect(parseBio("---\napproved: true\nsources:\n  - https://example.org/a\nText")).toBeNull();
  });

  it("gives no bio for any approved value other than exactly true", () => {
    for (const value of ["false", "True", "TRUE", "yes", "1", "", "true # ok", '"true"']) {
      expect(parseBio(good(value, ["https://example.org/a"]))).toBeNull();
    }
  });

  it("gives no bio when approved is missing", () => {
    expect(parseBio("---\nsources:\n  - https://example.org/a\n---\nText")).toBeNull();
  });

  it("gives no bio with no sources, or a source that is not a URL", () => {
    expect(parseBio(good("true", []))).toBeNull();
    expect(parseBio("---\napproved: true\n---\nText")).toBeNull();
    expect(parseBio(good("true", ["not-a-url"]))).toBeNull();
    expect(parseBio(good("true", ["javascript:alert(1)"]))).toBeNull();
  });

  it("gives no bio with no text", () => {
    expect(parseBio(good("true", ["https://example.org/a"], "   "))).toBeNull();
  });

  it("gives no bio on a line it cannot parse", () => {
    expect(parseBio("---\napproved: true\n??? nonsense\nsources:\n  - https://example.org/a\n---\nText")).toBeNull();
  });

  it("gives no bio for a repeated approved line", () => {
    expect(
      parseBio("---\napproved: true\napproved: true\nsources:\n  - https://example.org/a\n---\nText"),
    ).toBeNull();
  });

  it("never throws on garbage", () => {
    fc.assert(
      fc.property(fc.anything(), (x) => {
        expect(() => parseBio(x as string)).not.toThrow();
      }),
      { numRuns: 100 },
    );
  });

  it("returns a bio only when approved is exactly true and a source URL exists", () => {
    const arbApproved = fc.constantFrom("true", "false", "True", "yes", "", "1");
    const arbSources = fc.array(fc.constantFrom("https://example.org/a", "http://example.org/b", "nope"), {
      maxLength: 3,
    });
    fc.assert(
      fc.property(arbApproved, arbSources, (approved, sources) => {
        const bio = parseBio(good(approved, sources));
        const expected = approved === "true" && sources.length > 0 && sources.every((s) => s !== "nope");
        expect(bio !== null).toBe(expected);
        if (bio !== null) expect(bio.sources.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
  });
});
