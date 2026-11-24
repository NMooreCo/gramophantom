// Look v2 pure helpers: the featured pick, the unlock countdown, the "Why it's free" card, label text.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { arrivalTargetMs, countdown, nextUnlockMs, unlockMs } from "../../../src/app/lib/countdown.js";
import { FEATURED_SIDE_IDS, pickFeatured } from "../../../src/app/lib/featured.js";
import { catalogNumberOnly, playerCredit } from "../../../src/app/lib/text.js";
import { RULE_TEXT, sideDates, whyFree } from "../../../src/app/lib/whyFree.js";

const cleared = (id: string) => ({ id, status: "cleared" as const });

describe("pickFeatured", () => {
  it("starts with Down Home Blues", () => {
    expect(FEATURED_SIDE_IDS[0]).toBe("columbia-14093-d-down-home-blues");
  });
  it("takes the first curated id that is on the floor and cleared", () => {
    const r = pickFeatured(["b", "a"], [cleared("a"), cleared("b")], () => undefined);
    expect(r).toEqual({ kind: "chosen", id: "b", source: "curated" });
  });
  it("ignores a curated id that is only arriving", () => {
    const r = pickFeatured(["s"], [{ id: "s", status: "arriving" }, cleared("x")], (id) => (id === "x" ? ["voice"] : undefined));
    expect(r).toEqual({ kind: "chosen", id: "x", source: "voice-fallback" });
  });
  it("falls back to the first cleared record with a voice stem, skipping known no-voice records", () => {
    const kinds: Record<string, string[]> = { a: ["band"], b: ["voice", "band"] };
    expect(pickFeatured([], [cleared("a"), cleared("b")], (id) => kinds[id])).toEqual({ kind: "chosen", id: "b", source: "voice-fallback" });
  });
  it("asks for the first record whose stems are unknown, and reports none when nothing has a voice", () => {
    expect(pickFeatured([], [cleared("a"), cleared("b")], () => undefined)).toEqual({ kind: "checking", ids: ["a"] });
    expect(pickFeatured([], [cleared("a")], () => ["band"])).toEqual({ kind: "none" });
  });
});

describe("the unlock countdown target", () => {
  it("is the free-on date at 12:00 UTC, the time that date has begun in every US time zone", () => {
    expect(unlockMs("2027-01-01")).toBe(Date.UTC(2027, 0, 1, 12));
    expect(unlockMs("nope")).toBeNull();
  });
  it("takes the earliest arriving date, else January 1 of the fallback year", () => {
    expect(nextUnlockMs(["2027-01-01", "2027-06-01"], 2030)).toBe(Date.UTC(2027, 0, 1, 12));
    expect(nextUnlockMs([], 2027)).toBe(arrivalTargetMs(2027));
    expect(nextUnlockMs(["x"], 2027)).toBe(arrivalTargetMs(2027));
  });
  it("counts down and stops at the target", () => {
    const t = unlockMs("2027-01-01") as number;
    expect(countdown(t - 90_061_000, t)).toMatchObject({ days: 1, hours: 1, minutes: 1, seconds: 1, arrived: false });
    expect(countdown(t, t).arrived).toBe(true);
  });
});

describe("the Why it's free card", () => {
  it("repeats the gate's rule text word for word", () => {
    const source = readFileSync(resolve(__dirname, "../../../src/catalog/provenance.ts"), "utf8").replace(/"\s*\+\s*\n\s*"/g, "");
    for (const text of Object.values(RULE_TEXT)) expect(source, text).toContain(text);
  });
  it("reads the two free-on dates from the gate's reason line", () => {
    expect(sideDates("Cleared: recording free on 2026-01-01, song free on 2017-01-01.")).toEqual({ recording: "2026-01-01", song: "2017-01-01" });
    expect(sideDates("something else")).toEqual({ recording: null, song: null });
  });
  const rights = { rule: { recording: "1923-1946", song: "song-term" }, freeOn: "2026-01-01", reason: "Cleared: recording free on 2026-01-01, song free on 2017-01-01.", evaluatedOn: "2026-11-23" };
  const item = (n: number) => ({ url: `https://example.org/${n}`, quote: `q${n}`, kind: "k" });
  it("is built only from the stored evidence and rule text, and is absent without either", () => {
    expect(whyFree({})).toBeNull();
    expect(whyFree({ rights })).toBeNull();
    const card = whyFree({
      rights,
      evidence: { issue: { items: [item(1), item(2), item(3)], notes: "n1" }, song: { items: [item(4)], notes: null, composers: ["T. Delaney"] } },
    });
    expect(card?.recording.ruleText).toBe(RULE_TEXT["1923-1946"]);
    expect(card?.recording.items.map((i) => i.quote)).toEqual(["q1", "q2"]);
    expect(card?.recording.more).toBe(1);
    expect(card?.recording.freeOn).toBe("2026-01-01");
    expect(card?.song.ruleText).toBe(RULE_TEXT["song-term"]);
    expect(card?.song.composers).toEqual(["T. Delaney"]);
    expect(card?.reason).toBe(rights.reason);
  });
});

describe("label and credit text", () => {
  it("drops the label company from a catalogue number", () => {
    expect(catalogNumberOnly("Columbia 14093-D", "Columbia")).toBe("14093-D");
    expect(catalogNumberOnly("14093-D", "Columbia")).toBe("14093-D");
    expect(catalogNumberOnly("Columbia", "Columbia")).toBeNull();
    expect(catalogNumberOnly(null, "Columbia")).toBeNull();
  });
  it("shortens a personnel entry without changing the name", () => {
    expect(playerCredit("Horace Holmes (instrumentalist : cornet)")).toBe("Horace Holmes, cornet");
    expect(playerCredit("Ethel Waters (vocalist)")).toBe("Ethel Waters, vocals");
    expect(playerCredit("Ebony Four (Musical group)")).toBe("Ebony Four");
    expect(playerCredit("A. Player")).toBe("A. Player");
  });
});

describe("the countdown label names the recording year", () => {
  it("1926 recordings unlock on January 1, 2027: the label says 1926, never 2027", async () => {
    const { classYear, classHeading } = await import("../../../src/app/lib/countdown.js");
    expect(classYear([1926, 1926, 1927], 2027)).toBe(1926);
    expect(classYear([], 2027)).toBe(1926); // unlock year minus 101
    expect(classYear([0, Number.NaN], 2027)).toBe(1926);
    expect(classHeading(classYear([1926], 2027))).toBe("The class of 1926 arrives on New Year\u2019s Day");
    expect(classHeading(classYear([1926], 2027))).not.toContain("2027");
  });
});

describe("the Why it's free summary", () => {
  it("is plain sentences from the record's year, the gate's free-on date and the stored evidence kind", async () => {
    const { whySummary } = await import("../../../src/app/lib/whyFree.js");
    const s = whySummary(
      {
        year: 1925,
        rights: { rule: { recording: "1923-1946", song: "song-term" }, freeOn: "2026-01-01", reason: "r", evaluatedOn: "2026-11-23" },
        evidence: {
          issue: { items: [{ url: "https://example.org/a", quote: "q", kind: "newspaper ads" }], notes: null },
          song: { items: [], notes: null, composers: [] },
        },
      },
      (iso) => `D(${iso})`,
    );
    expect(s.sentences).toEqual(["Published in the US in 1925.", "Public domain in the US since D(2026-01-01)."]);
    expect(s.source).toEqual({ kind: "newspaper ads", url: "https://example.org/a" });
  });
});

describe("the disc line", () => {
  it("says the label and the catalogue number once each", async () => {
    const { discLine } = await import("../../../src/app/lib/text.js");
    expect(discLine("Columbia", "Columbia 14093-D")).toBe("Columbia 14093-D");
    expect(discLine("Columbia", "14093-D")).toBe("Columbia 14093-D");
    expect(discLine(null, "14093-D")).toBe("14093-D");
    expect(discLine("Columbia", null)).toBe("Columbia");
    expect(discLine(null, null)).toBe("");
  });
});
