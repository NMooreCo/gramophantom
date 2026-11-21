import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildQueue, renderQueue } from "../../src/catalog/queue.js";
import type { CalendarDate } from "../../src/rights/index.js";
import type { StemRow, StoredDisc, StoredSide } from "../../src/catalog/types.js";
import { storeState, usWideDate } from "./generators.js";

const stem = (sideId: string, kind: StemRow["kind"], format: StemRow["format"], status: StemRow["status"] = "published"): StemRow => ({
  sideId,
  kind,
  format,
  r2Key: `${sideId}/${kind}.${format}`,
  bytes: 10,
  sha256: "0".repeat(64),
  durationSec: null,
  kbps: null,
  sourceUrl: "https://adp.library.ucsb.edu/index.php/matrix/detail/1",
  model: "m",
  modelVersion: "1",
  settings: {},
  quality: null,
  status,
});

/** The rules from the rights-rules steering file, written out for the generated facts. Independent of the Policy. */
function clearedOracle(disc: StoredDisc, side: StoredSide, date: CalendarDate): boolean {
  const year = disc.issueYear;
  if (year === null || year.confidence !== "high") return false;
  if (disc.isUSIssue === null || disc.isUSIssue.confidence !== "high" || disc.isUSIssue.value !== true) return false;
  if (disc.catalogNumber === null) return false;
  if (side.sourceUrl === null || side.sourceUrl.confidence !== "high") return false;
  const y = year.value;
  // Before 1923: free since January 1, 2022. 1923 to 1946: free on January 1 of the year + 101.
  const recordingFree = y < 1923 ? date.year >= 2022 : y <= 1946 ? date.year >= y + 101 : false;
  const rights = side.song.rightsYear;
  if (rights === null || rights.confidence !== "high") return false;
  const trad = side.song.isTraditional;
  if (trad === null || trad.confidence !== "high" || trad.value !== false) return false;
  const songFree = date.year >= rights.value + 96;
  return recordingFree && songFree;
}

const decoded = (state: { discs: StoredDisc[] }) => state.discs.map((value) => ({ ok: true as const, value }));

describe("buildQueue", () => {
  it("matches an oracle from the Store state generator", () => {
    fc.assert(
      fc.property(storeState, usWideDate, fc.nat(1000), (state, date, seed) => {
        // Give some sides a voice, band or original stem row, deterministically from the seed.
        const stems = new Map<string, StemRow[]>();
        let n = seed;
        for (const disc of state.discs) {
          for (const side of disc.sides) {
            n = (n * 31 + 7) % 1009;
            if (n % 3 === 0) stems.set(side.id, [stem(side.id, n % 2 === 0 ? "voice" : "band", "wav", n % 4 === 0 ? "withheld" : "published")]);
            else if (n % 3 === 1) stems.set(side.id, [stem(side.id, "original", "mp3")]);
          }
        }
        const queue = buildQueue(decoded(state), stems, date);

        const expectedSeparate: string[] = [];
        const expectedTranscripts: string[] = [];
        for (const disc of state.discs) {
          for (const side of disc.sides) {
            const label = state.labels[side.id]!;
            const separated = (stems.get(side.id) ?? []).some((s) => s.kind === "voice" || s.kind === "band");
            if (label.visible && clearedOracle(disc, side, date) && !separated) expectedSeparate.push(side.id);
            if (!side.withdrawn && side.vocal && side.rating === "pending") expectedTranscripts.push(side.id);
          }
        }
        expect(queue.separate.map((e) => e.side)).toEqual(expectedSeparate.sort());
        expect(queue.transcripts.map((e) => e.side)).toEqual(expectedTranscripts.sort());
        // The two lists never overlap.
        const overlap = queue.separate.filter((e) => queue.transcripts.some((t) => t.side === e.side));
        expect(overlap).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it("lists pending vocal sides for transcripts even when they are still locked, and never lists withdrawn, serious or locked sides for separation", () => {
    fc.assert(
      fc.property(storeState, usWideDate, (state, date) => {
        const queue = buildQueue(decoded(state), new Map(), date);
        for (const disc of state.discs) {
          for (const side of disc.sides) {
            const inSeparate = queue.separate.some((e) => e.side === side.id);
            const inTranscripts = queue.transcripts.some((e) => e.side === side.id);
            if (side.withdrawn) expect(inSeparate || inTranscripts).toBe(false);
            if (side.rating === "serious" || side.rating === "invalid") expect(inSeparate || inTranscripts).toBe(false);
            if (!clearedOracle(disc, side, date)) expect(inSeparate).toBe(false);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it("gives identical bytes on two runs over unchanged data", () => {
    fc.assert(
      fc.property(storeState, usWideDate, (state, date) => {
        const a = renderQueue(buildQueue(decoded(state), new Map(), date));
        const b = renderQueue(buildQueue([...decoded(state)].reverse(), new Map(), date));
        expect(b).toBe(a);
        expect(a.includes("\r")).toBe(false);
        expect(a.endsWith("}\n")).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("renders a fixed key order, two-space indent, and prefers a WAV original", () => {
    const side: StoredSide = {
      id: "z-side",
      discId: "z",
      position: 0,
      title: "T",
      performers: "P",
      personnel: [],
      matrix: null,
      recorded: null,
      crate: "blues",
      vocal: false,
      sourceUrl: { value: "https://example.org/s", confidence: "high" },
      song: {
        composers: [],
        rightsYear: { value: 1900, confidence: "high" },
        isTraditional: { value: false, confidence: "high" },
        versionRegistration: { value: null, confidence: "high" },
      },
      songEvidence: [],
      songNotes: null,
      rating: "none",
      contentNote: null,
      credit: "Credit",
      bio: null,
      withdrawn: false,
    };
    const disc: StoredDisc = {
      id: "z",
      label: null,
      catalogNumber: "C1",
      issueYear: { value: 1925, confidence: "high" },
      isUSIssue: { value: true, confidence: "high" },
      issueEvidence: [],
      issueNotes: null,
      usIssueNotes: null,
      sides: [side],
    };
    const date = { year: 2026, month: 11, day: 20 };
    const stems = new Map([["z-side", [stem("z-side", "original", "mp3"), stem("z-side", "original", "wav")]]]);
    expect(renderQueue(buildQueue([{ ok: true, value: disc }], stems, date))).toBe(
      [
        "{",
        '  "format": "gramophantom-queue/1",',
        '  "separate": [',
        "    {",
        '      "side": "z-side",',
        '      "credit": "Credit",',
        '      "sourceUrl": "https://example.org/s",',
        '      "originalKey": "z-side/original.wav"',
        "    }",
        "  ],",
        '  "transcripts": []',
        "}",
        "",
      ].join("\n"),
    );
    // With no published original, the key is null.
    const none = buildQueue([{ ok: true, value: disc }], new Map(), date);
    expect(none.separate[0]!.originalKey).toBeNull();
  });

  it("sorts both lists by side id in code-point order", () => {
    fc.assert(
      fc.property(storeState, (state) => {
        const queue = buildQueue(decoded(state), new Map(), { year: 2040, month: 1, day: 1 });
        for (const list of [queue.separate, queue.transcripts]) {
          const ids = list.map((e) => e.side);
          expect(ids).toEqual([...ids].sort());
        }
      }),
      { numRuns: 100 },
    );
  });
});
