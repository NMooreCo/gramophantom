import { describe, expect, it } from "vitest";
import {
  BAD,
  calendarToText,
  decodeBool,
  decodeDisc,
  decodeFact,
  decodeStem,
  decodeVersionRegistration,
  encodeBool,
  encodeFact,
  encodeVersionRegistration,
  parseNonNullBool,
  parseYear,
  rowToResult,
  textToCalendar,
} from "../../src/catalog/d1-mapping.js";

type Row = Record<string, unknown>;

function discRow(over: Row = {}): Row {
  return {
    id: "d1",
    label: "Columbia",
    catalog_number: "14079-D",
    issue_year: 1925,
    issue_year_conf: "high",
    is_us_issue: 1,
    is_us_issue_conf: "high",
    issue_evidence_json: "[]",
    issue_notes: null,
    us_issue_notes: null,
    ...over,
  };
}

function sideRow(over: Row = {}): Row {
  return {
    id: "d1-0",
    disc_id: "d1",
    position: 0,
    title: "A title",
    performers: "A player",
    personnel_json: '["A player"]',
    matrix: null,
    recorded: null,
    crate: "blues",
    vocal: 1,
    source_url: "https://example.org/x",
    source_url_conf: "high",
    composers_json: '["A. Composer"]',
    rights_year: 1925,
    rights_year_conf: "high",
    is_traditional: 0,
    is_traditional_conf: "high",
    vr_state: "none",
    vr_year: null,
    vr_conf: "high",
    song_evidence_json: "[]",
    song_notes: null,
    rating: "none",
    content_note: null,
    credit: "Credit.",
    bio_text: null,
    bio_sources_json: null,
    withdrawn: 0,
    ...over,
  };
}

describe("booleans", () => {
  it("encodes true as 1, false as 0 and null as NULL", () => {
    expect(encodeBool(true)).toBe(1);
    expect(encodeBool(false)).toBe(0);
    expect(encodeBool(null)).toBeNull();
  });

  it("refuses to encode anything else", () => {
    expect(() => encodeBool(1 as unknown as boolean)).toThrow();
    expect(() => encodeBool(undefined as unknown as boolean)).toThrow();
  });

  it("decodes 1, 0 and NULL, and nothing else", () => {
    expect(decodeBool(1)).toBe(true);
    expect(decodeBool(0)).toBe(false);
    expect(decodeBool(null)).toBeNull();
    for (const bad of [2, -1, "1", "true", true, undefined, 0.5]) {
      expect(decodeBool(bad)).toBe(BAD);
    }
  });

  it("round-trips false without turning it into null", () => {
    expect(decodeBool(encodeBool(false))).toBe(false);
  });
});

describe("facts", () => {
  it("round-trips a fact, including false and 0 values", () => {
    const f = encodeFact({ value: false, confidence: "low" });
    expect(f).toEqual({ value: false, conf: "low" });
    expect(decodeFact(encodeBool(false), f.conf, parseNonNullBool)).toEqual({ value: false, confidence: "low" });
    expect(decodeFact(0, "high", (x) => x as number)).toEqual({ value: 0, confidence: "high" });
  });

  it("maps a missing fact to NULL and back", () => {
    expect(encodeFact(null)).toEqual({ value: null, conf: null });
    expect(decodeFact(null, null, parseYear)).toBeNull();
  });

  it("fails a half-set fact", () => {
    expect(decodeFact(1925, null, parseYear)).toBe(BAD);
    expect(decodeFact(null, "high", parseYear)).toBe(BAD);
  });

  it("fails a confidence outside the three values, with exact case", () => {
    for (const conf of ["HIGH", "High", "certain", "", 1]) {
      expect(decodeFact(1925, conf, parseYear)).toBe(BAD);
    }
  });

  it("fails a year that is not a whole number from 1800 to 2100", () => {
    for (const year of [1799, 2101, 1925.5, "1925", Number.NaN]) {
      expect(decodeFact(year, "high", parseYear)).toBe(BAD);
    }
  });
});

describe("version registration", () => {
  it("maps the three forms in both directions", () => {
    expect(encodeVersionRegistration(null)).toEqual({ state: "unchecked", year: null, conf: null });
    expect(encodeVersionRegistration({ value: null, confidence: "high" })).toEqual({
      state: "none",
      year: null,
      conf: "high",
    });
    expect(encodeVersionRegistration({ value: { year: 1926 }, confidence: "medium" })).toEqual({
      state: "registered",
      year: 1926,
      conf: "medium",
    });

    expect(decodeVersionRegistration("unchecked", null, null)).toBeNull();
    expect(decodeVersionRegistration("none", null, "high")).toEqual({ value: null, confidence: "high" });
    expect(decodeVersionRegistration("registered", 1926, "medium")).toEqual({
      value: { year: 1926 },
      confidence: "medium",
    });
  });

  it("fails inconsistent or out-of-set forms", () => {
    expect(decodeVersionRegistration("unchecked", 1926, null)).toBe(BAD);
    expect(decodeVersionRegistration("unchecked", null, "high")).toBe(BAD);
    expect(decodeVersionRegistration("none", 1926, "high")).toBe(BAD);
    expect(decodeVersionRegistration("none", null, null)).toBe(BAD);
    expect(decodeVersionRegistration("registered", null, "high")).toBe(BAD);
    expect(decodeVersionRegistration("registered", 1799, "high")).toBe(BAD);
    expect(decodeVersionRegistration("maybe", null, "high")).toBe(BAD);
  });
});

describe("dates", () => {
  it("writes and reads YYYY-MM-DD", () => {
    expect(calendarToText({ year: 2027, month: 1, day: 1 })).toBe("2027-01-01");
    expect(textToCalendar("2027-01-01")).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it("fails anything else", () => {
    for (const bad of ["2027-1-1", "2027-13-01", "2027-00-10", "2027-01-32", "27-01-01", "", null, 20270101]) {
      expect(textToCalendar(bad)).toBe(BAD);
    }
  });
});

describe("decodeDisc", () => {
  it("decodes a good disc with all facts intact", () => {
    const decoded = decodeDisc(discRow(), [sideRow()]);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const [side] = decoded.value.sides;
    expect(decoded.value.issueYear).toEqual({ value: 1925, confidence: "high" });
    expect(decoded.value.isUSIssue).toEqual({ value: true, confidence: "high" });
    expect(side.song.isTraditional).toEqual({ value: false, confidence: "high" });
    expect(side.song.versionRegistration).toEqual({ value: null, confidence: "high" });
    expect(side.withdrawn).toBe(false);
    expect(side.vocal).toBe(true);
  });

  it("keeps null facts as null", () => {
    const decoded = decodeDisc(discRow({ issue_year: null, issue_year_conf: null }), [
      sideRow({ source_url: null, source_url_conf: null, vr_state: "unchecked", vr_conf: null }),
    ]);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.issueYear).toBeNull();
    expect(decoded.value.sides[0].sourceUrl).toBeNull();
    expect(decoded.value.sides[0].song.versionRegistration).toBeNull();
  });

  const badCases: Array<[string, Row, Row]> = [
    ["confidence HIGH", discRow({ issue_year_conf: "HIGH" }), sideRow()],
    ["side confidence outside the set", discRow(), sideRow({ rights_year_conf: "certain" })],
    ["boolean 2", discRow({ is_us_issue: 2 }), sideRow()],
    ["side boolean 2", discRow(), sideRow({ vocal: 2 })],
    ["year 1799", discRow({ issue_year: 1799 }), sideRow()],
    ["fractional year", discRow({ issue_year: 1925.5 }), sideRow()],
    ["broken evidence JSON", discRow({ issue_evidence_json: "[" }), sideRow()],
    ["broken personnel JSON", discRow(), sideRow({ personnel_json: "{" })],
    ["evidence item of the wrong shape", discRow({ issue_evidence_json: '[{"url":1}]' }), sideRow()],
    ["half-set fact", discRow({ issue_year_conf: null }), sideRow()],
    ["crate outside the five", discRow(), sideRow({ crate: "jazz" })],
    ["withdrawn 2", discRow(), sideRow({ withdrawn: 2 })],
  ];

  it.each(badCases)("fails the whole disc for %s", (_name, disc, side) => {
    const decoded = decodeDisc(disc, [side]);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) {
      expect(decoded.id).toBe("d1");
      expect(decoded.sideIds).toEqual(["d1-0"]);
    }
  });

  it('decodes the rating "Pending" as invalid, so the Policy can refuse it', () => {
    const decoded = decodeDisc(discRow(), [sideRow({ rating: "Pending" })]);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.value.sides[0].rating).toBe("invalid");
  });

  it("decodes each of the four ratings as itself", () => {
    for (const rating of ["none", "mild", "serious", "pending"]) {
      const decoded = decodeDisc(discRow(), [sideRow({ rating })]);
      expect(decoded.ok && decoded.value.sides[0].rating).toBe(rating);
    }
  });

  it("fails a disc with no sides or a side that belongs to another disc", () => {
    expect(decodeDisc(discRow(), []).ok).toBe(false);
    expect(decodeDisc(discRow(), [sideRow({ disc_id: "other" })]).ok).toBe(false);
  });
});

describe("decodeStem and rowToResult", () => {
  const stem = (over: Row = {}): Row => ({
    side_id: "d1-0",
    kind: "voice",
    format: "wav",
    r2_key: "d1-0/voice.wav",
    bytes: 10,
    sha256: "a".repeat(64),
    duration_sec: null,
    kbps: null,
    source_url: "https://example.org/x",
    model: "m",
    model_version: "1",
    settings_json: "{}",
    quality_json: null,
    status: "published",
    ...over,
  });

  it("decodes a good stem and fails out-of-set values", () => {
    expect(decodeStem(stem()).ok).toBe(true);
    expect(decodeStem(stem({ status: "Published" })).ok).toBe(false);
    expect(decodeStem(stem({ kind: "Voice" })).ok).toBe(false);
    expect(decodeStem(stem({ format: "flac" })).ok).toBe(false);
    expect(decodeStem(stem({ sha256: "A".repeat(64) })).ok).toBe(false);
    expect(decodeStem(stem({ r2_key: "d1-0/band.wav" })).ok).toBe(false);
    expect(decodeStem(stem({ settings_json: "{" })).ok).toBe(false);
  });

  it("leaves lockReason and freeOn out of a result when the columns are NULL", () => {
    const row = {
      side_id: "d1-0",
      status: "cleared",
      recording_rule: "pre-1923",
      recording_free_on: "2022-01-01",
      song_rule: "song-term",
      song_free_on: "2021-01-01",
      lock_reason: null,
      free_on: null,
      reason: "Cleared.",
      evaluated_on: "2026-11-14",
    };
    const decoded = rowToResult(row);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect("lockReason" in decoded.value).toBe(false);
    expect("freeOn" in decoded.value).toBe(false);

    expect(rowToResult({ ...row, lock_reason: "song-term-running", free_on: "2027-01-01" }).ok).toBe(false);
    expect(rowToResult({ ...row, status: "locked", lock_reason: "bogus" }).ok).toBe(false);
  });
});
