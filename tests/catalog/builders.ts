// Small hand-built catalog values for example tests. Pure, so it loads in both projects.

import type { CalendarDate } from "../../src/rights/index.js";
import type { CatalogDisc, CatalogFile, CatalogSide } from "../../src/catalog/types.js";

export const TODAY: CalendarDate = { year: 2026, month: 11, day: 20 };

const high = <T>(value: T) => ({ value, confidence: "high" as const });

/** A side whose facts clear on 2026-11-20 (1925 recording, 1900 song). */
export function makeSide(id: string, overrides: Partial<CatalogSide> = {}): CatalogSide {
  return {
    id,
    title: `Title of ${id}`,
    performers: "The Example Orchestra",
    personnel: ["A. Player"],
    matrix: null,
    recorded: null,
    crate: "hot-jazz",
    vocal: false,
    sourceUrl: high("https://adp.library.ucsb.edu/index.php/matrix/detail/1"),
    song: {
      composers: ["A. Composer"],
      rightsYear: high(1900),
      isTraditional: high(false),
      versionRegistration: high(null),
    },
    songEvidence: [],
    songNotes: null,
    content: { rating: "none", note: null },
    credit: "Credit line.",
    ...overrides,
  };
}

export function makeDisc(id: string, sides: CatalogSide[], overrides: Partial<CatalogDisc> = {}): CatalogDisc {
  return {
    id,
    label: "Label",
    catalogNumber: "Cat 1",
    issueYear: high(1925),
    isUSIssue: high(true),
    issueEvidence: [],
    issueNotes: null,
    usIssueNotes: null,
    sides: sides as CatalogDisc["sides"],
    ...overrides,
  };
}

export function makeFile(discs: CatalogDisc[]): CatalogFile {
  return { format: "gramophantom-catalog/1", discs };
}
