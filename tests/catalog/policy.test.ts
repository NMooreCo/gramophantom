import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import policy from "../../src/catalog/policy.js";
import type { CalendarDate } from "../../src/rights/index.js";
import type { PublishInput, SideAssessment, StemRow, StoredDisc, StoredResult, StoredSide } from "../../src/catalog/types.js";
import policySource from "../../src/catalog/policy.ts?raw";

const TODAY: CalendarDate = { year: 2026, month: 11, day: 20 };
const hi = <T>(value: T) => ({ value, confidence: "high" as const });

function side(over: Partial<StoredSide> = {}, id = "d1-0", position: 0 | 1 = 0): StoredSide {
  return {
    id,
    discId: "d1",
    position,
    title: "Title",
    performers: "Performers",
    personnel: ["Player"],
    matrix: null,
    recorded: null,
    crate: "blues",
    vocal: false,
    sourceUrl: hi("https://adp.library.ucsb.edu/index.php/matrix/detail/1"),
    song: { composers: ["C"], rightsYear: hi(1925), isTraditional: hi(false), versionRegistration: hi(null) },
    songEvidence: [],
    songNotes: null,
    rating: "none",
    contentNote: null,
    credit: "Credit.",
    bio: null,
    withdrawn: false,
    ...over,
  };
}

function disc(over: Partial<StoredDisc> = {}, sideOver: Partial<StoredSide> = {}): StoredDisc {
  return {
    id: "d1",
    label: "Label",
    catalogNumber: "Cat 1",
    issueYear: hi(1925),
    isUSIssue: hi(true),
    issueEvidence: [],
    issueNotes: null,
    usIssueNotes: null,
    sides: [side(sideOver)],
    ...over,
  };
}

function assess(d: StoredDisc, date: CalendarDate = TODAY): SideAssessment {
  const a = policy.assessDisc({ ok: true, value: d }, date).sides[0];
  if (a === undefined) throw new Error("no assessment");
  return a;
}

function stem(over: Partial<StemRow> = {}): StemRow {
  return {
    sideId: "d1-0",
    kind: "voice",
    format: "mp3",
    r2Key: "d1-0/voice.mp3",
    bytes: 3,
    sha256: "a".repeat(64),
    durationSec: null,
    kbps: null,
    sourceUrl: "https://example.org/s",
    model: "m",
    modelVersion: "1",
    settings: {},
    quality: { snr: 1 },
    status: "published",
    ...over,
  };
}

const cleared = () => assess(disc());
const arriving = () => assess(disc({ issueYear: hi(1926) }));

/**
 * A hand-built assessment: visible, gate locked with a free-on date, but with a lock reason
 * that does not mean "the full answer is known". Only the Policy's own lockReason check can
 * keep it closed.
 */
function lockedWithStrayFreeOn(lockReason: string): SideAssessment {
  const base = arriving();
  return {
    ...base,
    gate: { ...base.gate!, status: "locked", lockReason, freeOn: { year: 2027, month: 1, day: 1 } } as unknown as SideAssessment["gate"],
  };
}
const STRAY_REASONS = ["missing", "uncertain", "foreign", "out-of-scope"] as const;

describe("garbage input", () => {
  const junk = fc.anything();

  it("never allows and never throws, for every function", () => {
    fc.assert(
      fc.property(junk, junk, junk, (a, b, c) => {
        const ok = (d: { allow: boolean }) => expect(d.allow).toBe(false);
        ok(policy.decideRecordPage(a as never));
        ok(policy.decideAudio(a as never, b as never));
        ok(policy.decideProvenance(a as never));
        ok(policy.decidePublish(a as never));
        ok(policy.decidePublish({ file: a, observed: b, assessment: c } as never));
        expect(policy.decideQueue(a as never, b as never, c as never).action).toBe("skip");
        expect(policy.decideUnlock(a as never, b as never).action).toBe("skip");
        const assessed = policy.assessDisc(a as never, b as never);
        expect(assessed.sides.every((s) => !s.listing.allow && !s.visibility.allow)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("never allows a stem request made of junk", () => {
    fc.assert(
      fc.property(junk, junk, (kind, format) => {
        const d = policy.parseStemRequest(kind, format);
        if (d.allow) {
          expect(["wav", "mp3"]).toContain(d.value.format);
          expect(typeof kind).toBe("string");
        }
      }),
      { numRuns: 200 },
    );
  });

  it("does not trust a hand-made assessment that says allow", () => {
    const forged = {
      sideId: "x",
      discId: "y",
      date: TODAY,
      visibility: { allow: true, value: { rating: "none" } },
      gate: null,
      listing: { allow: true, value: { status: "cleared", freeOn: TODAY } },
    } as unknown as SideAssessment;
    expect(policy.decideRecordPage(forged).allow).toBe(false);
    expect(policy.decideAudio(forged, stem({ sideId: "x", r2Key: "x/voice.mp3" })).allow).toBe(false);
    expect(policy.decideProvenance(forged).allow).toBe(false);
  });

  it("refuses both sides of a disc that did not decode", () => {
    const a = policy.assessDisc({ ok: false, id: "d1", sideIds: ["d1-0", "d1-1"] }, TODAY);
    expect(a.sides.map((s) => s.sideId)).toEqual(["d1-0", "d1-1"]);
    for (const s of a.sides) {
      expect(s.listing.allow).toBe(false);
      expect(policy.decideRecordPage(s).allow).toBe(false);
      expect(policy.decideProvenance(s).allow).toBe(false);
    }
  });
});

describe("visibility", () => {
  it.each([
    ["none", true],
    ["mild", true],
    ["serious", false],
    ["pending", false],
    ["invalid", false],
  ] as const)("rating %s is visible: %s", (rating, visible) => {
    const a = assess(disc({}, { rating }));
    expect(a.visibility.allow).toBe(visible);
    expect(a.listing.allow).toBe(visible);
    expect(policy.decideRecordPage(a).allow).toBe(visible);
    expect(policy.decideProvenance(a).allow).toBe(visible);
  });

  it("gives each hidden rating its own internal reason", () => {
    expect(assess(disc({}, { rating: "serious" })).visibility).toEqual({ allow: false, reason: "rating-serious" });
    expect(assess(disc({}, { rating: "pending" })).visibility).toEqual({ allow: false, reason: "rating-pending" });
    expect(assess(disc({}, { rating: "invalid" })).visibility).toEqual({ allow: false, reason: "rating-invalid" });
  });

  it("refuses a withdrawn side whatever its rating", () => {
    for (const rating of ["none", "mild"] as const) {
      const a = assess(disc({}, { rating, withdrawn: true }));
      expect(a.visibility).toEqual({ allow: false, reason: "withdrawn" });
      expect(a.listing.allow).toBe(false);
      expect(policy.decideAudio(a, stem()).allow).toBe(false);
    }
  });

  it("returns the rating with a visible side", () => {
    expect(assess(disc({}, { rating: "mild" })).visibility).toEqual({ allow: true, value: { rating: "mild" } });
  });
});

describe("Known_Free_On and listing", () => {
  const cases: Array<[string, StoredDisc, string]> = [
    ["foreign", disc({ isUSIssue: hi(false) }), "locked-no-date"],
    ["out-of-scope", disc({ issueYear: hi(1950) }), "locked-no-date"],
    ["missing", disc({ issueYear: null }), "locked-no-date"],
    ["uncertain", disc({ issueYear: { value: 1925, confidence: "medium" } }), "locked-no-date"],
  ];

  it.each(cases)("a %s side is not listed", (_name, d, reason) => {
    const a = assess(d);
    expect(a.listing).toEqual({ allow: false, reason });
    expect(policy.decideRecordPage(a).allow).toBe(false);
  });

  it("lists a cleared side as cleared with its free-on date", () => {
    const a = cleared();
    expect(a.gate?.status).toBe("cleared");
    expect(a.listing).toEqual({ allow: true, value: { status: "cleared", freeOn: { year: 2026, month: 1, day: 1 } } });
  });

  it("lists a recording-term-running side as arriving", () => {
    const a = arriving();
    expect(a.gate?.lockReason).toBe("recording-term-running");
    expect(a.listing).toEqual({ allow: true, value: { status: "arriving", freeOn: { year: 2027, month: 1, day: 1 } } });
  });

  it("lists a song-term-running side as arriving", () => {
    const a = assess(disc({ issueYear: hi(1900) }, { song: { composers: [], rightsYear: hi(1931), isTraditional: hi(false), versionRegistration: hi(null) } }));
    expect(a.gate?.lockReason).toBe("song-term-running");
    expect(a.listing).toEqual({ allow: true, value: { status: "arriving", freeOn: { year: 2027, month: 1, day: 1 } } });
  });

  it.each(STRAY_REASONS)("a locked side with lock reason %s is not Listable even if it carries a freeOn", (reason) => {
    const a = lockedWithStrayFreeOn(reason);
    expect(policy.decideRecordPage(a)).toEqual({ allow: false, reason: "locked-no-date" });
    expect(policy.decideProvenance(a).allow).toBe(false);
    expect(policy.decideAudio(a, stem()).allow).toBe(false);
  });

  it("flips from arriving to cleared when the date reaches January 1", () => {
    const d = disc({ issueYear: hi(1926) });
    expect(assess(d, { year: 2026, month: 12, day: 31 }).listing).toMatchObject({ allow: true, value: { status: "arriving" } });
    expect(assess(d, { year: 2027, month: 1, day: 1 }).listing).toMatchObject({ allow: true, value: { status: "cleared" } });
  });

  it("re-runs the gate and ignores any stored result", () => {
    // A two-sided disc evaluates both sides with the disc's shared facts.
    const two = disc({ issueYear: hi(1926), sides: [side({}, "d1-0", 0), side({}, "d1-1", 1)] });
    const sides = policy.assessDisc({ ok: true, value: two }, TODAY).sides;
    expect(sides).toHaveLength(2);
    expect(sides.map((s) => s.gate?.lockReason)).toEqual(["recording-term-running", "recording-term-running"]);
  });

  it("refuses everything for an invalid date", () => {
    const sides = policy.assessDisc({ ok: true, value: disc() }, { year: 2026, month: 13, day: 1 }).sides;
    expect(sides).toEqual([]);
  });
});

describe("audio and stem requests", () => {
  it("accepts the fixed kinds and instrument kinds", () => {
    for (const kind of ["original", "clean", "dust", "voice", "band", "instrument-banjo", "instrument-steel-guitar"]) {
      expect(policy.parseStemRequest(kind, "wav")).toEqual({ allow: true, value: { kind, format: "wav" } });
    }
  });

  it("refuses other kinds", () => {
    for (const kind of ["", "Voice", "instrument-", "instrument-Banjo", "instrument--x", "instrument-" + "a".repeat(41), "drums", 1, null, undefined]) {
      expect(policy.parseStemRequest(kind, "wav")).toEqual({ allow: false, reason: "bad-kind" });
    }
  });

  it("defaults the format to mp3 when it is absent", () => {
    expect(policy.parseStemRequest("voice", null)).toEqual({ allow: true, value: { kind: "voice", format: "mp3" } });
    expect(policy.parseStemRequest("voice", undefined)).toEqual({ allow: true, value: { kind: "voice", format: "mp3" } });
  });

  it("refuses a format that is present and not wav or mp3", () => {
    for (const format of ["flac", "MP3", "", 1, {}]) {
      expect(policy.parseStemRequest("voice", format)).toEqual({ allow: false, reason: "bad-format" });
    }
  });

  it("allows a published stem of a visible cleared side", () => {
    const s = stem();
    expect(policy.decideAudio(cleared(), s)).toEqual({ allow: true, value: s });
  });

  it("refuses a withheld stem, a missing stem and a mismatched key", () => {
    expect(policy.decideAudio(cleared(), stem({ status: "withheld" }))).toEqual({ allow: false, reason: "stem-withheld" });
    expect(policy.decideAudio(cleared(), null)).toEqual({ allow: false, reason: "stem-missing" });
    expect(policy.decideAudio(cleared(), stem({ r2Key: "other/voice.mp3" })).allow).toBe(false);
    expect(policy.decideAudio(cleared(), stem({ sideId: "other", r2Key: "other/voice.mp3" })).allow).toBe(false);
  });

  it("refuses a stem row of another side even when its key is this side's own key", () => {
    // r2Key equals `${assessment.sideId}/voice.mp3`, so only the sideId comparison can refuse it.
    expect(policy.decideAudio(cleared(), stem({ sideId: "other", r2Key: "d1-0/voice.mp3" }))).toEqual({
      allow: false,
      reason: "malformed",
    });
  });

  it("refuses audio for an arriving side and for every hidden side", () => {
    expect(policy.decideAudio(arriving(), stem())).toEqual({ allow: false, reason: "locked" });
    for (const rating of ["serious", "pending", "invalid"] as const) {
      expect(policy.decideAudio(assess(disc({}, { rating })), stem()).allow).toBe(false);
    }
  });
});

describe("provenance", () => {
  it("is allowed only for a visible, cleared side", () => {
    expect(policy.decideProvenance(cleared()).allow).toBe(true);
    expect(policy.decideProvenance(arriving())).toEqual({ allow: false, reason: "locked" });
    expect(policy.decideProvenance(assess(disc({}, { rating: "pending" }))).allow).toBe(false);
  });
});

describe("publish", () => {
  const sha = "b".repeat(64);
  const file = (over: Record<string, unknown> = {}) => ({
    side: "d1-0",
    kind: "voice",
    format: "wav",
    path: "pipeline/work/d1-0/voice.wav",
    sha256: sha,
    bytes: 5,
    kbps: null,
    sourceUrl: "https://example.org/s",
    model: "model",
    version: "1.0",
    settings: { a: 1 },
    quality: { snr: 3 },
    status: "published",
    ...over,
  });
  const input = (over: Partial<PublishInput> = {}): PublishInput => ({
    file: file(),
    observed: { sha256: sha, bytes: 5 },
    assessment: cleared(),
    ...over,
  });
  const refusedFor = (over: Partial<PublishInput>, reason: string) =>
    expect(policy.decidePublish(input(over))).toEqual({ allow: false, reason });

  it("accepts a good file and builds the stem row", () => {
    const d = policy.decidePublish(input());
    expect(d.allow).toBe(true);
    if (d.allow) {
      expect(d.value).toMatchObject({ r2Key: "d1-0/voice.wav", sha256: sha, bytes: 5, model: "model", modelVersion: "1.0", status: "published" });
    }
  });

  it("accepts an original with settings {} and quality null", () => {
    const f = file({ kind: "original", settings: {}, quality: null, model: "original transfer", version: "UCSB DAHR access copy" });
    expect(policy.decidePublish(input({ file: f })).allow).toBe(true);
  });

  it("refuses null quality for any other kind", () => {
    refusedFor({ file: file({ quality: null }) }, "bad-file-field");
  });

  it("accepts a locked side with a known free-on date", () => {
    expect(policy.decidePublish(input({ assessment: arriving() })).allow).toBe(true);
  });

  it.each(STRAY_REASONS)("refuses a locked side with lock reason %s that carries a freeOn", (reason) => {
    refusedFor({ assessment: lockedWithStrayFreeOn(reason) }, "locked-no-date");
  });

  it("refuses a hash or byte mismatch and an unreadable file", () => {
    refusedFor({ observed: { sha256: "c".repeat(64), bytes: 5 } }, "checksum-mismatch");
    refusedFor({ observed: { sha256: sha, bytes: 6 } }, "checksum-mismatch");
    refusedFor({ observed: null }, "unreadable-file");
  });

  it("refuses hidden, pending, withdrawn, unknown and locked-without-date sides", () => {
    refusedFor({ assessment: assess(disc({}, { rating: "serious" })) }, "rating-serious");
    refusedFor({ assessment: assess(disc({}, { rating: "pending" })) }, "rating-pending");
    refusedFor({ assessment: assess(disc({}, { withdrawn: true })) }, "withdrawn");
    refusedFor({ assessment: null }, "unknown");
    refusedFor({ assessment: assess(disc({ issueYear: null })) }, "locked-no-date");
    refusedFor({ assessment: assess(disc({ isUSIssue: hi(false) })) }, "locked-no-date");
  });

  it("refuses a file for a different side than the assessment", () => {
    refusedFor({ file: file({ side: "other" }) }, "malformed");
  });

  it("refuses a published file with no model or no version", () => {
    for (const model of [null, "", "   "]) refusedFor({ file: file({ model }) }, "missing-model");
    for (const version of [null, "", "   "]) refusedFor({ file: file({ version }) }, "missing-version");
  });

  it("lets a withheld file go without a model", () => {
    expect(policy.decidePublish(input({ file: file({ status: "withheld", model: null, version: null }) })).allow).toBe(true);
  });

  it("refuses out-of-set kind, format and status", () => {
    refusedFor({ file: file({ kind: "Voice" }) }, "bad-kind");
    refusedFor({ file: file({ format: "flac" }) }, "bad-format");
    refusedFor({ file: file({ status: "draft" }) }, "bad-file-field");
  });

  it("refuses a file with a missing or extra field", () => {
    const missing = file() as Record<string, unknown>;
    delete missing.kbps;
    refusedFor({ file: missing }, "bad-file-field");
    refusedFor({ file: file({ extra: 1 }) }, "bad-file-field");
  });

  it("refuses bad kbps, bad bytes, a bad hash form and bad settings", () => {
    for (const kbps of [0, -1, 1.5, "128"]) refusedFor({ file: file({ kbps }) }, "bad-file-field");
    refusedFor({ file: file({ bytes: -1 }) }, "bad-file-field");
    refusedFor({ file: file({ sha256: "B".repeat(64) }) }, "bad-file-field");
    refusedFor({ file: file({ settings: [] }) }, "bad-file-field");
    refusedFor({ file: file({ settings: null }) }, "bad-file-field");
  });
});

describe("queue", () => {
  it("separates a visible cleared side with no voice or band stem", () => {
    const a = cleared();
    expect(policy.decideQueue(a, side(), [])).toEqual({ action: "separate" });
    expect(policy.decideQueue(a, side(), [stem({ kind: "original", r2Key: "d1-0/original.mp3" })])).toEqual({ action: "separate" });
  });

  it("skips a side that already has a voice or band stem in any status", () => {
    for (const kind of ["voice", "band"] as const) {
      for (const status of ["published", "withheld"] as const) {
        const s = stem({ kind, status, r2Key: `d1-0/${kind}.mp3` });
        expect(policy.decideQueue(cleared(), side(), [s])).toEqual({ action: "skip" });
      }
    }
  });

  it("asks for a transcript for a pending vocal side that is not withdrawn", () => {
    const d = disc({ issueYear: hi(1926) }, { rating: "pending", vocal: true });
    const s = d.sides[0];
    expect(policy.decideQueue(assess(d), s, [])).toEqual({ action: "transcript" });
  });

  it("skips withdrawn, serious, locked and non-vocal pending sides", () => {
    const run = (d: StoredDisc) => policy.decideQueue(assess(d), d.sides[0], []);
    expect(run(disc({}, { rating: "pending", vocal: true, withdrawn: true }))).toEqual({ action: "skip" });
    expect(run(disc({}, { rating: "serious", vocal: true }))).toEqual({ action: "skip" });
    expect(run(disc({}, { rating: "pending", vocal: false }))).toEqual({ action: "skip" });
    expect(run(disc({ issueYear: hi(1926) }, { rating: "none" }))).toEqual({ action: "skip" });
    expect(run(disc({ isUSIssue: hi(false) }))).toEqual({ action: "skip" });
  });
});

describe("unlock", () => {
  const storedLocked = (evaluatedOn: CalendarDate): StoredResult => ({
    sideId: "d1-0",
    status: "locked",
    recordingRule: "1923-1946",
    recordingFreeOn: { year: 2027, month: 1, day: 1 },
    songRule: "song-term",
    songFreeOn: { year: 2021, month: 1, day: 1 },
    lockReason: "recording-term-running",
    freeOn: { year: 2027, month: 1, day: 1 },
    reason: "Recording term runs until 2027-01-01.",
    evaluatedOn,
  });

  it("updates a locked side that was last evaluated on an earlier date", () => {
    const a = assess(disc({ issueYear: hi(1926) }), { year: 2027, month: 1, day: 1 });
    const d = policy.decideUnlock(a, storedLocked({ year: 2026, month: 12, day: 31 }));
    expect(d.action).toBe("update");
    if (d.action === "update") {
      expect(d.becameCleared).toBe(true);
      expect(d.result.status).toBe("cleared");
    }
  });

  it("reports a side that stays locked", () => {
    const a = assess(disc({ issueYear: hi(1926) }), TODAY);
    const d = policy.decideUnlock(a, storedLocked({ year: 2026, month: 11, day: 19 }));
    expect(d).toMatchObject({ action: "update", becameCleared: false });
  });

  it("skips a side already evaluated for the same date", () => {
    const a = assess(disc({ issueYear: hi(1926) }), TODAY);
    expect(policy.decideUnlock(a, storedLocked(TODAY))).toEqual({ action: "skip" });
  });

  it("skips a stored cleared side", () => {
    const stored: StoredResult = { ...storedLocked({ year: 2026, month: 1, day: 1 }), status: "cleared" };
    delete stored.lockReason;
    expect(policy.decideUnlock(cleared(), stored)).toEqual({ action: "skip" });
  });

  it("evaluates a side that has no stored result yet", () => {
    expect(policy.decideUnlock(arriving(), null).action).toBe("update");
  });

  it("skips a side whose disc did not decode", () => {
    const a = policy.assessDisc({ ok: false, id: "d1", sideIds: ["d1-0"] }, TODAY).sides[0]!;
    expect(policy.decideUnlock(a, null)).toEqual({ action: "skip", reason: "malformed" });
  });
});

describe("policy.ts source", () => {
  const code = policySource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("imports only the rights module and its own sibling modules", () => {
    const specifiers = [...code.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const spec of specifiers) {
      expect(spec).toMatch(/^(\.\.\/rights\/index\.js|\.\/(gate-input|manifest|types)\.js)$/);
    }
  });

  it("names no clock, network, storage, hash or node module", () => {
    for (const banned of ["node:", "crypto", "Date.now", "new Date", "fetch(", "D1Database", "R2Bucket", "process.", "d1-mapping", "ports"]) {
      expect(code.includes(banned), banned).toBe(false);
    }
  });
});
