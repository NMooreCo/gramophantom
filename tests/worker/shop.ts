// A small shop for the route tests: records in every state the routes must tell apart.
// Ids name the state: cl = cleared, ar = arriving, hd = hidden, lk = locked with no date.

import type { Bio } from "../../src/catalog/bios.js";
import { makeDisc, makeFile, makeSide } from "../catalog/builders.js";
import { db, seedCatalog } from "./harness.js";

const high = <T>(value: T) => ({ value, confidence: "high" as const });

export const MILD_NOTE = "A period phrase about a character is sung at 0:46.";
export const ISSUE_NOTE = "Listed in the January 1925 supplement.";
export const SONG_NOTE = "Composer credit taken from the label.";

export const SHOP = makeFile([
  // Cleared, rating none, with an approved bio and evidence notes.
  makeDisc(
    "cl-a",
    [
      makeSide("cl-a-1", {
        title: "Alpha Blues",
        performers: "Alpha Band",
        personnel: ["Ann Player", "Ben Reed"],
        crate: "blues",
        songNotes: SONG_NOTE,
        songEvidence: [{ url: "https://example.org/song", quote: "Words and music by A. Composer", kind: "label" }],
      }),
    ],
    {
      issueNotes: ISSUE_NOTE,
      issueEvidence: [{ url: "https://example.org/issue", quote: "Jan 1925 supplement", kind: "supplement" }],
    },
  ),
  // Cleared, rated mild, with a content note and no bio.
  makeDisc("cl-b", [
    makeSide("cl-b-1", {
      title: "Beta Stomp",
      performers: "Beta Orchestra",
      personnel: ["Cy Horn"],
      crate: "hot-jazz",
      content: { rating: "mild", note: MILD_NOTE },
    }),
  ]),
  // Cleared, other crates.
  makeDisc("cl-d", [makeSide("cl-d-1", { title: "Delta Parlor Song", performers: "Delta Singers", crate: "stage-and-parlor" })]),
  // Arriving on 2027-01-01 and on 2028-01-01.
  makeDisc("ar-c", [makeSide("ar-c-1", { title: "Gamma Dance", performers: "Gamma Orchestra", crate: "dance-band" })], {
    issueYear: high(1926),
  }),
  makeDisc("ar-e", [makeSide("ar-e-1", { title: "Epsilon Reel", performers: "Epsilon Fiddlers", crate: "old-time" })], {
    issueYear: high(1927),
  }),
  // Hidden in three ways. Same crates as visible records so a leak would change a count.
  makeDisc("hd-p", [
    makeSide("hd-p-1", { title: "Hidden Pending Waltz", performers: "Pending Players", crate: "blues", content: { rating: "pending", note: null } }),
  ]),
  makeDisc("hd-s", [
    makeSide("hd-s-1", { title: "Hidden Serious Rag", performers: "Serious Players", crate: "blues", content: { rating: "serious", note: null } }),
  ]),
  makeDisc("hd-w", [makeSide("hd-w-1", { title: "Withdrawn Rag", performers: "Withdrawn Players", crate: "blues" })]),
  // Locked with no known free-on date.
  makeDisc("lk-n", [makeSide("lk-n-1", { title: "Unknown Year Blues", performers: "Mystery Band", crate: "blues" })], { issueYear: null }),
  makeDisc("lk-f", [makeSide("lk-f-1", { title: "Foreign Fox Trot", performers: "Foreign Band", crate: "hot-jazz" })], {
    isUSIssue: high(false),
  }),
]);

export const BIOS = new Map<string, Bio>([
  ["cl-a-1", { text: "Alpha Band recorded for a small label in 1925.", sources: ["https://example.org/bio"] }],
]);

export const CLEARED = ["cl-a-1", "cl-b-1", "cl-d-1"] as const;
export const HIDDEN = ["hd-p-1", "hd-s-1", "hd-w-1", "lk-n-1", "lk-f-1"] as const;

/** Imports the shop and withdraws `hd-w-1`. Call after `resetStorage`. */
export async function seedShop(): Promise<void> {
  await seedCatalog(SHOP, BIOS);
  await db.run("UPDATE sides SET withdrawn = 1 WHERE id = 'hd-w-1'");
}
