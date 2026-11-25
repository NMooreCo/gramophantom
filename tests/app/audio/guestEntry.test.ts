import { describe, expect, it } from "vitest";
import { guestPadLabel, emptyPadCount, fillEmptyFrom } from "../../../src/app/audio/guestFill.js";
import { guestShortTitle, pruneUnusedGuests, upsertGuestEntry, validateGuestEntry, validateGuests } from "../../../src/app/audio/guestEntry.js";
import { defaultPadSettings, emptyBank, setPadSlice, validatePadBank } from "../../../src/app/audio/padBank.js";
import { padName } from "../../../src/app/screens/SeanceTable/PadBankPanel.js";

const G = { id: "okeh-8268-your-jelly-roll-is-good", title: "Your Jelly Roll Is Good", artist: "Some Band" };

describe("Guest_Entry rules", () => {
  it("accepts a plain entry and refuses bad ids, kinds, duplicates and the host", () => {
    expect(validateGuestEntry({ ...G, stems: ["band"] }, "host")).not.toBeNull();
    expect(validateGuestEntry({ ...G, stems: ["band"] }, G.id)).toBeNull();
    expect(validateGuestEntry({ ...G, id: "Bad Id", stems: ["band"] })).toBeNull();
    expect(validateGuestEntry({ ...G, stems: ["original"] })).toBeNull();
    expect(validateGuestEntry({ ...G, stems: [] })).toBeNull();
    expect(validateGuestEntry({ ...G, stems: ["band", "band"] })).toBeNull();
    expect(validateGuestEntry({ ...G, title: "" , stems: ["band"] })).toBeNull();
    expect(validateGuests(Array.from({ length: 9 }, (_, i) => ({ ...G, id: `r${i}`, stems: ["band"] })))).toBeNull();
  });

  it("upserts in first-use order and prunes entries no Pad uses", () => {
    const one = upsertGuestEntry([], G, "band");
    const two = upsertGuestEntry(one, G, "voice");
    expect(two[0]?.stems).toEqual(["band", "voice"]);
    expect(pruneUnusedGuests(two, [emptyBank("b1", "A")])).toEqual([]);
  });

  it("keeps a short title to 24 characters with no ellipsis", () => {
    expect(guestShortTitle("Down Home Blues")).toBe("Down Home Blues");
    const t = guestShortTitle("The Extraordinarily Long Name Of A Record (Take 2)");
    expect(t.length).toBeLessThanOrEqual(24);
    expect(t).not.toContain("\u2026");
    expect(guestShortTitle("")).not.toBe("");
  });
});

describe("filling pads from a guest", () => {
  it("writes empty pads only, leaves filled ones, counts what did not fit, and labels without a performer name", () => {
    let bank = emptyBank("b1", "Bank A");
    bank = setPadSlice(bank, 1, { lane: "voice", start: 0, end: 1 });
    const slices = Array.from({ length: 4 }, (_, i) => ({ start: i, end: i + 0.5 }));
    const r = fillEmptyFrom(bank, 0, slices, { record: G.id, kind: "band", spiritName: "band" });
    expect(r.written).toBe(4);
    expect(r.bank.pads[1]?.slice.lane).toBe("voice"); // untouched
    expect(r.bank.pads[0]?.slice.record).toBe(G.id);
    expect(r.bank.pads[2]?.label).toBe("band 2");
    expect(emptyPadCount(r.bank)).toBe(11);
    const crowded = fillEmptyFrom(r.bank, 12, Array.from({ length: 6 }, (_, i) => ({ start: i, end: i + 0.5 })), { record: G.id, kind: "band", spiritName: "band" });
    expect(crowded.written).toBe(4);
    expect(crowded.leftOut).toBe(2);
    expect(guestPadLabel("instrument piano that is long", 12).length).toBeLessThanOrEqual(24);
  });

  it("a guest Pad survives bank validation, and a host slice written over it clears the Guest_Ref", () => {
    let bank = emptyBank("b1", "Bank A");
    bank = setPadSlice(bank, 0, { lane: "band", start: 0, end: 1, record: G.id });
    expect(validatePadBank(JSON.parse(JSON.stringify(bank)))).toEqual(bank);
    const over = setPadSlice(bank, 0, { lane: "voice", start: 0, end: 1 });
    expect(over.pads[0]?.slice.record).toBeUndefined();
    expect(over.pads[0]?.settings).toEqual(bank.pads[0]?.settings ?? defaultPadSettings());
  });
});

describe("a Pad's accessible name", () => {
  const bank = setPadSlice(emptyBank("b1", "Bank A"), 0, { lane: "band", start: 0, end: 1, record: G.id });
  const entry = { ...G, stems: ["band"] };
  it("names the spirit, the record, the artist and the pad mode", () => {
    const n = padName(bank, 0, (k) => k, (id) => (id === G.id ? entry : undefined), () => "ok");
    expect(n).toContain("band of Your Jelly Roll Is Good by Some Band");
    expect(n).toContain("one-shot");
  });
  it("says an unavailable guest's pad is silent, and a loading one is loading", () => {
    expect(padName(bank, 0, (k) => k, () => entry, () => "unavailable")).toContain("unavailable, silent");
    expect(padName(bank, 0, (k) => k, () => entry, () => "loading")).toContain("loading");
  });
  it("is unchanged for a host pad", () => {
    const host = setPadSlice(emptyBank("b1", "Bank A"), 0, { lane: "voice", start: 0, end: 1 });
    expect(padName(host, 0, (k) => k)).toBe("Pad 1 (1): voice 0.00 s, voice, one-shot");
  });
});
