import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { filterListings } from "../../src/app/screens/SeanceTable/guestPicker/guestFilter.js";
import { crateListings } from "./generators.js";

const RUNS = { numRuns: 200 };

// Feature: guest-spirits, Property P71: the picker offers exactly the cleared listing, never a sealed record.
describe("P71: the Guest_Picker never offers a non-cleared record", () => {
  it("offers the cleared listing, minus the host, narrowed by the search text, grouped in listing order", () => {
    // **Validates: Requirements 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 16.1**
    fc.assert(
      fc.property(crateListings(), fc.stringMatching(/^[a-z0-9 ]{0,5}$/), fc.boolean(), (crates, search, withHost) => {
        const all = crates.flatMap((c) => c.records);
        const host = withHost ? (all[0]?.id ?? "no-host") : "no-host";
        const offered = filterListings(crates, host, search);
        const ids = offered.flatMap((g) => g.records.map((r) => r.id));

        // Never a sealed (arriving) record, never the host, never twice.
        for (const g of offered) for (const r of g.records) expect(r.status).toBe("cleared");
        expect(ids).not.toContain(host);
        expect(new Set(ids).size).toBe(ids.length);

        // Exactly the cleared records that match the search.
        const q = search.trim().toLowerCase();
        const expected = new Set(
          all
            .filter((r) => r.status === "cleared" && r.id !== host)
            .filter((r) => q === "" || `${r.title}\n${r.artist}\n${r.style}`.toLowerCase().includes(q))
            .map((r) => r.id),
        );
        expect(new Set(ids)).toEqual(expected);

        // Every offered record sits under a crate that lists it, in the listing's crate order.
        let at = -1;
        for (const g of offered) {
          const i = crates.findIndex((c, k) => k > at && c.crate === g.crate && g.records.every((r) => c.records.some((x) => x.id === r.id)));
          expect(i).toBeGreaterThan(at);
          at = i;
        }

        // Same answer on a second call.
        expect(filterListings(crates, host, search)).toEqual(offered);
      }),
      RUNS,
    );
  }, 60_000);

  it("with 8 guests, offers only the records already borrowed", () => {
    fc.assert(
      fc.property(crateListings(), (crates) => {
        const cleared = crates.flatMap((c) => c.records).filter((r) => r.status === "cleared");
        const only = new Set(cleared.slice(0, 2).map((r) => r.id));
        const offered = filterListings(crates, "no-host", "", only).flatMap((g) => g.records.map((r) => r.id));
        for (const id of offered) expect(only.has(id)).toBe(true);
      }),
      RUNS,
    );
  }, 60_000);

  it("shows a sealed 1926 record nowhere, even when it matches the search", () => {
    const crates = [
      {
        crate: "blues",
        name: "Blues",
        records: [
          { id: "sealed-1926", artist: "Some Band", title: "Paddlin", year: 1926, style: "blues", status: "arriving" as const, freeOn: "2027-01-01" },
          { id: "free-1925", artist: "Some Band", title: "Paddlin Too", year: 1925, style: "blues", status: "cleared" as const },
        ],
      },
    ];
    const ids = filterListings(crates, "host", "paddlin").flatMap((g) => g.records.map((r) => r.id));
    expect(ids).toEqual(["free-1925"]);
  });
});
