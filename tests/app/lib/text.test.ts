import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { longDate, nextArrivalYear, webUrl, wrapLines } from "../../../src/app/lib/text.js";

describe("longDate", () => {
  it("spells out a date", () => {
    expect(longDate("2027-01-01")).toBe("January 1, 2027");
    expect(longDate("1926-12-09")).toBe("December 9, 1926");
  });
  it("returns anything else unchanged", () => {
    expect(longDate("soon")).toBe("soon");
    expect(longDate("2027-13-01")).toBe("2027-13-01");
  });
});

describe("nextArrivalYear", () => {
  it("is the year after the UTC year", () => {
    expect(nextArrivalYear(new Date("2026-11-21T10:00:00Z"))).toBe(2027);
    expect(nextArrivalYear(new Date("2026-12-31T23:59:59Z"))).toBe(2027);
    expect(nextArrivalYear(new Date("2027-01-01T00:00:00Z"))).toBe(2028);
  });
});

describe("wrapLines", () => {
  it("keeps a short title on one line", () => {
    expect(wrapLines("St. Louis Blues", 19, 3)).toEqual(["St. Louis Blues"]);
  });
  it("wraps on word boundaries", () => {
    expect(wrapLines("Heebie Jeebies Stomp Down", 14, 3)).toEqual(["Heebie Jeebies", "Stomp Down"]);
  });
  it("breaks a word longer than a line", () => {
    expect(wrapLines("Supercalifragilistic", 10, 3)).toEqual(["Supercalif", "ragilistic"]);
  });
  it("ends in an ellipsis when the text does not fit", () => {
    const lines = wrapLines("one two three four five six seven eight", 8, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.endsWith("…")).toBe(true);
  });
  it("returns nothing for empty text", () => {
    expect(wrapLines("   ", 10, 2)).toEqual([]);
  });
  it("never exceeds the width or the line count, and keeps text that fits", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.integer({ min: 2, max: 30 }), fc.integer({ min: 1, max: 4 }), (text, width, max) => {
        const lines = wrapLines(text, width, max);
        expect(lines.length).toBeLessThanOrEqual(max);
        for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(width);
        const words = text.split(/\s+/).filter((w) => w !== "");
        if (words.join(" ").length <= width) expect(lines.join(" ")).toBe(words.join(" "));
      }),
    );
  });
});

describe("webUrl", () => {
  it("accepts only http and https links", () => {
    expect(webUrl("https://adp.library.ucsb.edu/x")).toBe("https://adp.library.ucsb.edu/x");
    expect(webUrl("http://example.org/")).toBe("http://example.org/");
    expect(webUrl("javascript:alert(1)")).toBeNull();
    expect(webUrl("data:text/html,x")).toBeNull();
    expect(webUrl("not a url")).toBeNull();
    expect(webUrl(null)).toBeNull();
    expect(webUrl(undefined)).toBeNull();
  });
});
