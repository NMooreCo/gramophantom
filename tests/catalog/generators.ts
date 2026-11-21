// Shared fast-check generators for the catalog tests. Every catalog property test imports
// from this file, and these are the only generators. Nothing here touches the network,
// the file system or any binding, so the file loads in both the node and workerd projects.

import * as fc from "fast-check";
import type { CalendarDate, ConfidenceLevel, Confident, SongInput } from "../../src/rights/index.js";
import type { ManifestFile } from "../../src/catalog/manifest.js";
import { CRATES, RATINGS } from "../../src/catalog/types.js";
import type {
  CatalogDisc,
  CatalogFile,
  CatalogSide,
  Crate,
  Evidence,
  Rating,
  StemKind,
  StemRow,
  StoredDisc,
  StoredSide,
} from "../../src/catalog/types.js";

// ─── Small building blocks ───────────────────────────────────────────────────

/** Arbitrary Unicode text, so that "exactly as stored" is tested with real variety. */
const arbText = fc.string({ unit: "grapheme", minLength: 0, maxLength: 24 });
const arbName = fc.string({ unit: "grapheme", minLength: 1, maxLength: 24 });
const arbNullableText = fc.option(arbText, { nil: null });

const arbUrl = fc
  .integer({ min: 1, max: 9_999_999 })
  .map((n) => `https://adp.library.ucsb.edu/index.php/matrix/detail/${n}`);

const arbConfidence: fc.Arbitrary<ConfidenceLevel> = fc.constantFrom("high", "medium", "low");

function fact<T>(value: fc.Arbitrary<T>, nullWeight = 1): fc.Arbitrary<Confident<T> | null> {
  return fc.oneof(
    { weight: nullWeight, arbitrary: fc.constant(null) },
    { weight: 6, arbitrary: fc.record({ value, confidence: arbConfidence }) },
  );
}

function high<T>(value: fc.Arbitrary<T>): fc.Arbitrary<Confident<T>> {
  return fc.record({ value, confidence: fc.constant<ConfidenceLevel>("high") });
}

/** Whole-number years, with the edges of the allowed range now and then. */
const arbYear = fc.oneof(
  { weight: 12, arbitrary: fc.integer({ min: 1895, max: 1950 }) },
  { weight: 1, arbitrary: fc.constantFrom(1800, 2100) },
);

const arbEvidence: fc.Arbitrary<Evidence> = fc.record({ url: arbUrl, quote: arbText, kind: arbName });
const arbEvidenceList = fc.array(arbEvidence, { maxLength: 3 });

// ─── Date generator ──────────────────────────────────────────────────────────

/** US-wide dates, clustered around every December 31 and January 1 from 1990 to 2070, plus uniform dates. */
export const usWideDate: fc.Arbitrary<CalendarDate> = fc.oneof(
  fc.integer({ min: 1990, max: 2070 }).chain((year) => {
    const dates: CalendarDate[] = [];
    for (let offset = -2; offset <= 2; offset++) {
      for (const [month, day] of [
        [0, 1],
        [11, 31],
      ] as const) {
        const d = new Date(Date.UTC(year, month, day + offset));
        dates.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
      }
    }
    return fc.constantFrom(...dates);
  }),
  fc.record({
    year: fc.integer({ min: 1990, max: 2070 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
  }),
);

// ─── Catalog generator ───────────────────────────────────────────────────────

export interface CatalogOptions {
  /** `random`: any mix of null and non-null facts and all confidences. `complete`: every fact present, high confidence, plausible years. */
  facts?: "random" | "complete";
  /** Ratings to draw from. Defaults to all four. */
  ratings?: readonly Rating[];
  /** Number of discs, inclusive. Defaults to 1 to 4. */
  discs?: { min: number; max: number };
}

const arbVersionRegistration = (
  complete: boolean,
): fc.Arbitrary<Confident<{ year: number } | null> | null> => {
  const value = fc.oneof(fc.constant(null), fc.record({ year: arbYear }));
  return complete
    ? fc.record({ value: fc.constant(null), confidence: fc.constant<ConfidenceLevel>("high") })
    : fc.oneof(fc.constant(null), fc.record({ value, confidence: arbConfidence }));
};

function arbCatalogSide(opts: Required<CatalogOptions>): fc.Arbitrary<CatalogSide> {
  const complete = opts.facts === "complete";
  const song: fc.Arbitrary<SongInput & { composers: string[] }> = fc.record({
    composers: fc.array(arbName, { maxLength: 3 }),
    rightsYear: complete ? high(fc.integer({ min: 1850, max: 1950 })) : fact(arbYear),
    isTraditional: complete ? high(fc.constant(false)) : fact(fc.boolean()),
    versionRegistration: arbVersionRegistration(complete),
  });
  return fc.record({
    id: fc.constant("placeholder"),
    title: arbName,
    performers: arbName,
    personnel: fc.array(arbName, { maxLength: 4 }),
    matrix: arbNullableText,
    recorded: arbNullableText,
    crate: fc.constantFrom<Crate>(...CRATES),
    vocal: fc.boolean(),
    sourceUrl: complete ? high(arbUrl) : fact(arbUrl),
    song,
    songEvidence: arbEvidenceList,
    songNotes: arbNullableText,
    content: fc.record({ rating: fc.constantFrom<Rating>(...opts.ratings), note: arbNullableText }),
    credit: arbName,
  });
}

function arbCatalogDisc(opts: Required<CatalogOptions>): fc.Arbitrary<CatalogDisc> {
  const complete = opts.facts === "complete";
  const side = arbCatalogSide(opts);
  return fc.record({
    id: fc.constant("placeholder"),
    label: arbNullableText,
    catalogNumber: complete ? arbName : fc.option(arbName, { nil: null }),
    issueYear: complete ? high(fc.integer({ min: 1890, max: 1945 })) : fact(arbYear),
    isUSIssue: complete ? high(fc.constant(true)) : fact(fc.boolean()),
    issueEvidence: arbEvidenceList,
    issueNotes: arbNullableText,
    usIssueNotes: arbNullableText,
    sides: fc.oneof(
      side.map((s): [CatalogSide] => [s]),
      fc.tuple(side, side),
    ),
  });
}

/** A valid catalog file. Ids are unique across discs and sides. */
export function catalogFile(options: CatalogOptions = {}): fc.Arbitrary<CatalogFile> {
  const opts: Required<CatalogOptions> = {
    facts: options.facts ?? "random",
    ratings: options.ratings ?? RATINGS,
    discs: options.discs ?? { min: 1, max: 4 },
  };
  return fc
    .array(arbCatalogDisc(opts), { minLength: opts.discs.min, maxLength: opts.discs.max })
    .map(
      (discs): CatalogFile => ({
        format: "gramophantom-catalog/1",
        discs: discs.map((disc, i): CatalogDisc => {
          const id = `disc${i}`;
          const sides = disc.sides.map((s, j) => ({ ...s, id: `${id}-${j}` })) as CatalogDisc["sides"];
          return { ...disc, id, sides };
        }),
      }),
    );
}

export interface InvalidCatalog {
  file: unknown;
  /** The JSON path the validator must report. */
  path: string;
  /** The requirement 1 criterion the mutation breaks. */
  criterion: "1.3" | "1.4" | "1.5" | "1.6" | "1.7" | "1.8" | "1.9";
}

/** A valid file with one mutation at a chosen path. Every case breaks exactly one rule. */
export const invalidCatalogFile: fc.Arbitrary<InvalidCatalog> = fc
  .tuple(
    catalogFile({ facts: "complete", discs: { min: 1, max: 3 } }),
    fc.nat({ max: 1000 }),
    fc.nat({ max: 1000 }),
    fc.constantFrom(
      "bad-format",
      "bad-confidence-issue",
      "bad-confidence-song",
      "bad-year-issue",
      "bad-year-song",
      "bad-year-registration",
      "bad-registration-shape",
      "bad-rating",
      "bad-crate",
      "duplicate-id",
      "no-sides",
      "three-sides",
    ),
    fc.constantFrom("High", "HIGH", "certain", "", "hight"),
    fc.constantFrom<unknown>(1799, 2101, 1925.5, "1925", Number.NaN, -1, null),
  )
  .map(([valid, a, b, mutation, badConfidence, badYear]): InvalidCatalog => {
    // Work on a deep copy so the generator's own value is never changed.
    const file = JSON.parse(JSON.stringify(valid)) as {
      format: string;
      discs: Array<{
        id: string;
        issueYear: { value: unknown; confidence: unknown };
        sides: Array<{
          id: string;
          crate: unknown;
          song: {
            rightsYear: { value: unknown; confidence: unknown };
            versionRegistration: { value: unknown; confidence: unknown };
          };
          content: { rating: unknown };
        }>;
      }>;
    };
    const di = a % file.discs.length;
    const disc = file.discs[di]!;
    const si = b % disc.sides.length;
    const side = disc.sides[si]!;
    const sidePath = `$.discs[${di}].sides[${si}]`;
    // JSON turns NaN into null, so set the bad value after the copy.
    switch (mutation) {
      case "bad-format":
        file.format = "gramophantom-catalog/2";
        return { file, path: "$.format", criterion: "1.9" };
      case "bad-confidence-issue":
        disc.issueYear.confidence = badConfidence;
        return { file, path: `$.discs[${di}].issueYear.confidence`, criterion: "1.3" };
      case "bad-confidence-song":
        side.song.rightsYear.confidence = badConfidence;
        return { file, path: `${sidePath}.song.rightsYear.confidence`, criterion: "1.3" };
      case "bad-year-issue":
        disc.issueYear.value = badYear;
        return { file, path: `$.discs[${di}].issueYear.value`, criterion: "1.4" };
      case "bad-year-song":
        side.song.rightsYear.value = badYear;
        return { file, path: `${sidePath}.song.rightsYear.value`, criterion: "1.4" };
      case "bad-year-registration":
        side.song.versionRegistration.value = { year: badYear };
        return { file, path: `${sidePath}.song.versionRegistration.value.year`, criterion: "1.4" };
      case "bad-registration-shape":
        side.song.versionRegistration.value = "none";
        return { file, path: `${sidePath}.song.versionRegistration.value`, criterion: "1.5" };
      case "bad-rating":
        side.content.rating = "Pending";
        return { file, path: `${sidePath}.content.rating`, criterion: "1.6" };
      case "bad-crate":
        side.crate = "jazz";
        return { file, path: `${sidePath}.crate`, criterion: "1.6" };
      case "duplicate-id":
        // The side takes its own disc's id; the validator reports the later occurrence.
        side.id = disc.id;
        return { file, path: `${sidePath}.id`, criterion: "1.7" };
      case "no-sides":
        (disc as { sides: unknown[] }).sides = [];
        return { file, path: `$.discs[${di}].sides`, criterion: "1.8" };
      default: {
        const extra = JSON.parse(JSON.stringify(side)) as (typeof disc.sides)[number];
        const sides = disc.sides as unknown[];
        while (sides.length < 3) {
          sides.push({ ...extra, id: `${disc.id}-extra${sides.length}` });
        }
        return { file, path: `$.discs[${di}].sides`, criterion: "1.8" };
      }
    }
  });

// ─── Stem generator ──────────────────────────────────────────────────────────

const arbKind: fc.Arbitrary<StemKind> = fc.oneof(
  fc.constantFrom<StemKind>("original", "clean", "dust", "voice", "band"),
  fc
    .stringMatching(/^[a-z0-9]{1,8}(-[a-z0-9]{1,8}){0,2}$/)
    .map((name): StemKind => `instrument-${name}`),
);

const arbJsonLeaf = fc.oneof(fc.integer({ min: -1000, max: 1000 }), fc.boolean(), arbName, fc.constant(null));
const arbSettings: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
  fc.constant({}),
  fc.dictionary(fc.stringMatching(/^[a-z][a-z0-9_]{0,8}$/), arbJsonLeaf, { maxKeys: 4 }),
  fc.record({ outer: fc.record({ inner: fc.array(arbJsonLeaf, { maxLength: 3 }) }) }),
);

export type FieldState = "ok" | "null" | "empty" | "blank";

export interface StemCase {
  /** A manifest file for a placeholder side; `materializeManifestFile` fills in side, hash and byte count. */
  file: Omit<ManifestFile, "side" | "sha256" | "bytes" | "model" | "version" | "path">;
  bytes: Uint8Array;
  model: string;
  version: string;
  modelState: FieldState;
  versionState: FieldState;
  /** `hash` flips one digit of the claimed hash. `count` adds one to the claimed byte count. */
  corrupt: "none" | "hash" | "count";
}

export const manifestFile: fc.Arbitrary<StemCase> = fc
  .record({
    kind: arbKind,
    format: fc.constantFrom<"wav" | "mp3">("wav", "mp3"),
    status: fc.constantFrom<"published" | "withheld">("published", "published", "withheld"),
    kbps: fc.option(fc.integer({ min: 32, max: 320 }), { nil: null }),
    sourceUrl: arbUrl,
    settings: arbSettings,
    quality: fc.option(fc.record({ snr: fc.integer({ min: 0, max: 60 }) }), { nil: null }),
    bytes: fc.uint8Array({ minLength: 0, maxLength: 256 }),
    model: arbName,
    version: arbName,
    modelState: fc.constantFrom<FieldState>("ok", "ok", "ok", "null", "empty", "blank"),
    versionState: fc.constantFrom<FieldState>("ok", "ok", "ok", "null", "empty", "blank"),
    corrupt: fc.constantFrom<"none" | "hash" | "count">("none", "none", "none", "hash", "count"),
  })
  .map((r): StemCase => {
    const original = r.kind === "original";
    return {
      file: {
        kind: r.kind,
        format: r.format,
        status: r.status,
        kbps: r.kbps,
        sourceUrl: r.sourceUrl,
        // An original may have no quality scores and settings of {}. Other kinds always have an object.
        settings: original ? {} : r.settings,
        quality: original ? r.quality : (r.quality ?? { snr: 0 }),
      },
      bytes: r.bytes,
      model: r.model,
      version: r.version,
      modelState: r.modelState,
      versionState: r.versionState,
      corrupt: r.corrupt,
    };
  });

function fieldValue(state: FieldState, value: string): string | null {
  switch (state) {
    case "ok":
      return value.trim() === "" ? "model-x" : value;
    case "null":
      return null;
    case "empty":
      return "";
    default:
      return "   ";
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Builds the manifest file for a side, with the true hash and byte count unless the case corrupts them. */
export async function materializeManifestFile(
  c: StemCase,
  sideId: string,
): Promise<{ file: ManifestFile; bytes: Uint8Array; trueSha256: string }> {
  const trueSha256 = await sha256Hex(c.bytes);
  let sha256 = trueSha256;
  let bytes = c.bytes.length;
  if (c.corrupt === "hash") {
    sha256 = (trueSha256.startsWith("0") ? "1" : "0") + trueSha256.slice(1);
  } else if (c.corrupt === "count") {
    bytes += 1;
  }
  return {
    file: {
      ...c.file,
      side: sideId,
      path: `pipeline/work/${sideId}/${c.file.kind}.${c.file.format}`,
      sha256,
      bytes,
      model: fieldValue(c.modelState, c.model),
      version: fieldValue(c.versionState, c.version),
    },
    bytes: c.bytes,
    trueSha256,
  };
}

/** A stem row for a given side, with a key that matches its parts. */
export function stemRow(sideId: string): fc.Arbitrary<StemRow> {
  return fc
    .record({
      kind: arbKind,
      format: fc.constantFrom<"wav" | "mp3">("wav", "mp3"),
      bytes: fc.integer({ min: 0, max: 5_000_000 }),
      sha256: fc.stringMatching(/^[0-9a-f]{64}$/),
      kbps: fc.option(fc.integer({ min: 32, max: 320 }), { nil: null }),
      sourceUrl: arbUrl,
      model: fc.option(arbName, { nil: null }),
      modelVersion: fc.option(arbName, { nil: null }),
      settings: arbSettings,
      quality: fc.option(fc.record({ snr: fc.integer({ min: 0, max: 60 }) }), { nil: null }),
      status: fc.constantFrom<"published" | "withheld">("published", "withheld"),
    })
    .map(
      (r): StemRow => ({
        sideId,
        kind: r.kind,
        format: r.format,
        r2Key: `${sideId}/${r.kind}.${r.format}`,
        bytes: r.bytes,
        sha256: r.sha256,
        durationSec: null,
        kbps: r.kbps,
        sourceUrl: r.sourceUrl,
        model: r.model,
        modelVersion: r.modelVersion,
        settings: r.settings,
        quality: r.quality,
        status: r.status,
      }),
    );
}

// ─── Store state generator ───────────────────────────────────────────────────

/** Why a side is, or is not, expected to appear. Fixed by the generator, never computed by the Policy. */
export type SideCategory =
  | "listable"
  | "serious"
  | "pending"
  | "invalid-rating"
  | "withdrawn"
  | "locked-no-date";

export interface SideLabel {
  category: SideCategory;
  /** Not withdrawn and rated `none` or `mild`. */
  visible: boolean;
  /** Visible, and the gate knows the complete free-on date (cleared or arriving) on every date. */
  listable: boolean;
}

export interface StoreState {
  discs: StoredDisc[];
  labels: Record<string, SideLabel>;
}

type DiscClass = "good" | "foreign" | "out-of-scope" | "no-year" | "low-confidence" | "no-catalog-number";
type SideClass = "good" | "no-rights-year" | "medium-song" | "no-source";
type RatingChoice = Rating | "invalid";

function highFact<T>(value: T): Confident<T> {
  return { value, confidence: "high" };
}

function buildSide(
  discId: string,
  index: 0 | 1,
  cls: SideClass,
  rating: RatingChoice,
  withdrawn: boolean,
  words: { title: string; performers: string; personnel: string },
  rightsYear: number,
  vocal: boolean,
  crate: Crate,
): StoredSide {
  return {
    id: `${discId}-${index}`,
    discId,
    position: index,
    title: words.title,
    performers: words.performers,
    personnel: [words.personnel],
    matrix: null,
    recorded: null,
    crate,
    vocal,
    sourceUrl: cls === "no-source" ? null : highFact("https://adp.library.ucsb.edu/index.php/matrix/detail/1"),
    song: {
      composers: ["A. Composer"],
      rightsYear:
        cls === "no-rights-year"
          ? null
          : { value: rightsYear, confidence: cls === "medium-song" ? "medium" : "high" },
      isTraditional: highFact(false),
      versionRegistration: highFact(null),
    },
    songEvidence: [],
    songNotes: null,
    rating,
    contentNote: rating === "mild" ? "A note." : null,
    credit: "Credit line.",
    bio: null,
    withdrawn,
  };
}

function discFacts(cls: DiscClass, year: number): Pick<StoredDisc, "issueYear" | "isUSIssue" | "catalogNumber"> {
  const base = { issueYear: highFact(year), isUSIssue: highFact(true), catalogNumber: "Cat 1" as string | null };
  switch (cls) {
    case "foreign":
      return { ...base, isUSIssue: highFact(false) };
    case "out-of-scope":
      return { ...base, issueYear: highFact(1947 + (year % 10)) };
    case "no-year":
      return { ...base, issueYear: null };
    case "low-confidence":
      return { ...base, issueYear: { value: year, confidence: "medium" } };
    case "no-catalog-number":
      return { ...base, catalogNumber: null };
    default:
      return base;
  }
}

const arbSideState = fc.record({
  cls: fc.constantFrom<SideClass>("good", "good", "good", "good", "no-rights-year", "medium-song", "no-source"),
  rating: fc.constantFrom<RatingChoice>("none", "none", "mild", "mild", "serious", "pending", "invalid"),
  withdrawn: fc.constantFrom(false, false, false, true),
  title: arbName,
  performers: arbName,
  personnel: arbName,
  rightsYear: fc.integer({ min: 1850, max: 1960 }),
  vocal: fc.boolean(),
  crate: fc.constantFrom<Crate>(...CRATES),
});

const arbDiscState = fc.record({
  cls: fc.constantFrom<DiscClass>(
    "good",
    "good",
    "good",
    "good",
    "foreign",
    "out-of-scope",
    "no-year",
    "low-confidence",
    "no-catalog-number",
  ),
  year: fc.integer({ min: 1895, max: 1946 }),
  sides: fc.oneof(
    arbSideState.map((s) => [s]),
    fc.tuple(arbSideState, arbSideState),
  ),
});

/** Discs in every state the Policy must handle, each side labelled with what it must do. */
export const storeState: fc.Arbitrary<StoreState> = fc
  .array(arbDiscState, { minLength: 1, maxLength: 4 })
  .map((raw): StoreState => {
    const labels: Record<string, SideLabel> = {};
    const discs = raw.map((d, i): StoredDisc => {
      const discId = `disc${i}`;
      const sides = d.sides.map((s, j) => {
        const side = buildSide(
          discId,
          j as 0 | 1,
          s.cls,
          s.rating,
          s.withdrawn,
          { title: s.title, performers: s.performers, personnel: s.personnel },
          s.rightsYear,
          s.vocal,
          s.crate,
        );
        const visible = !s.withdrawn && (s.rating === "none" || s.rating === "mild");
        const factsComplete = d.cls === "good" && s.cls === "good";
        let category: SideCategory;
        if (s.withdrawn) category = "withdrawn";
        else if (s.rating === "serious") category = "serious";
        else if (s.rating === "pending") category = "pending";
        else if (s.rating === "invalid") category = "invalid-rating";
        else category = factsComplete ? "listable" : "locked-no-date";
        labels[side.id] = { category, visible, listable: visible && factsComplete };
        return side;
      }) as StoredDisc["sides"];
      return { id: discId, label: "Label", ...discFacts(d.cls, d.year), issueEvidence: [], issueNotes: null, usIssueNotes: null, sides };
    });
    return { discs, labels };
  });

// ─── Conversion helper ───────────────────────────────────────────────────────

/** The stored form of a catalog disc, as the importer will write it and the decoder read it back. */
export function catalogToStored(disc: CatalogDisc): StoredDisc {
  const sides = disc.sides.map(
    (s, i): StoredSide => ({
      id: s.id,
      discId: disc.id,
      position: i as 0 | 1,
      title: s.title,
      performers: s.performers,
      personnel: s.personnel,
      matrix: s.matrix,
      recorded: s.recorded,
      crate: s.crate,
      vocal: s.vocal,
      sourceUrl: s.sourceUrl,
      song: s.song,
      songEvidence: s.songEvidence,
      songNotes: s.songNotes,
      rating: s.content.rating,
      contentNote: s.content.note,
      credit: s.credit,
      bio: null,
      withdrawn: false,
    }),
  ) as StoredDisc["sides"];
  return {
    id: disc.id,
    label: disc.label,
    catalogNumber: disc.catalogNumber,
    issueYear: disc.issueYear,
    isUSIssue: disc.isUSIssue,
    issueEvidence: disc.issueEvidence,
    issueNotes: disc.issueNotes,
    usIssueNotes: disc.usIssueNotes,
    sides,
  };
}
