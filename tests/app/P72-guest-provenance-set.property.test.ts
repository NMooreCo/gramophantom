import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { scheduleSong } from "../../src/app/audio/bounceSchedule.js";
import { audibleGuests, CLOSING_SENTENCE, combineProvenance } from "../../src/app/audio/guestProvenance.js";
import type { GuestSection } from "../../src/app/audio/guestProvenance.js";
import { GUEST_POOL, guestProject } from "./generators.js";

const RUNS = { numRuns: 100 };
const section = (id: string, closing = true): string =>
  `Title: ${id}\nArtist: someone\n\nPublic domain in the United States as of January 1, 2026 under the rules above. Other countries may still protect the song. ${closing ? CLOSING_SENTENCE : ""}\n`;

// Feature: guest-spirits, Property P72: the provenance names exactly the records whose audio is audible.
describe("P72: the combined Provenance_File lists the host first and each audible guest once", () => {
  it("lists exactly the guests with an audible Pad hit, in the Project's order, with one closing sentence", () => {
    // **Validates: Requirements 12.1, 12.3, 12.4, 12.6, 12.7, 16.3**
    fc.assert(
      fc.property(guestProject(), fc.subarray<string>([...GUEST_POOL]), (p, down) => {
        const unavailable = new Set(down);
        const schedule = scheduleSong(p.song, p.scenes, p.tempo, { banks: p.banks });

        // Independent reading of "audible": a scheduled hit of a Pad that borrows from an available record.
        const heard = new Set<string>();
        for (const e of schedule.events) {
          if (e.kind !== "pad") continue;
          const rec = p.banks.find((b) => b.id === e.bankId)?.pads[e.padIndex]?.slice.record;
          if (rec !== undefined && !unavailable.has(rec)) heard.add(rec);
        }

        const audible = audibleGuests(schedule.events, p.banks, p.guests, unavailable);
        expect(new Set(audible.map((g) => g.id))).toEqual(heard);
        expect(audible.map((g) => g.id)).toEqual(p.guests.filter((g) => heard.has(g.id)).map((g) => g.id));

        const host = section("HOST-RECORD");
        const sections: GuestSection[] = audible.map((entry) => ({ entry, kinds: entry.stems, text: section(entry.id) }));
        const text = combineProvenance(host, sections);

        if (sections.length === 0) {
          expect(text).toBe(host); // byte for byte
          return;
        }
        // Every record named exactly once; the host before every guest; guests in order.
        const at = (id: string): number => text.indexOf(`Title: ${id}`);
        expect(at("HOST-RECORD")).toBeGreaterThanOrEqual(0);
        let last = at("HOST-RECORD");
        for (const s of sections) {
          expect(text.split(`Title: ${s.entry.id}`).length - 1).toBe(1);
          expect(at(s.entry.id)).toBeGreaterThan(last);
          last = at(s.entry.id);
        }
        // A guest that is not audible is not named.
        for (const g of p.guests) if (!heard.has(g.id)) expect(text).not.toContain(`Title: ${g.id}`);
        // One closing sentence, after the last section.
        expect(text.split(CLOSING_SENTENCE).length - 1).toBe(1);
        expect(text.trimEnd().endsWith(CLOSING_SENTENCE)).toBe(true);
      }),
      RUNS,
    );
  }, 120_000);
});
