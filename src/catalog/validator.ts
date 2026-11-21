// The Catalog_Validator. Hand-written so that it reports every error with its JSON path,
// checks `confidence` case-sensitively, and adds no dependency. Pure.

import { CATALOG_FORMAT, CRATES, ID_PATTERN, RATINGS } from "./types.js";
import type { CatalogFile } from "./types.js";

export interface ValidationError {
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; file: CatalogFile; warnings: string[] }
  | { ok: false; errors: ValidationError[] };

type Obj = Record<string, unknown>;

class Collector {
  readonly errors: ValidationError[] = [];
  readonly warnings: string[] = [];
  readonly ids = new Map<string, string>();

  error(path: string, message: string): void {
    this.errors.push({ path, message });
  }

  /** An object with exactly the required keys present. Unknown keys are warnings. */
  object(x: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Obj | null {
    if (typeof x !== "object" || x === null || Array.isArray(x)) {
      this.error(path, "must be an object");
      return null;
    }
    const o = x as Obj;
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(o, key)) this.error(`${path}.${key}`, "is required");
    }
    for (const key of Object.keys(o)) {
      if (!required.includes(key) && !optional.includes(key)) {
        this.warnings.push(`${path}.${key}: unknown key, ignored`);
      }
    }
    return o;
  }

  string(x: unknown, path: string): void {
    if (typeof x !== "string") this.error(path, "must be a string");
  }

  nullableString(x: unknown, path: string): void {
    if (x !== null && typeof x !== "string") this.error(path, "must be a string or null");
  }

  stringArray(x: unknown, path: string): void {
    if (!Array.isArray(x)) {
      this.error(path, "must be an array of strings");
      return;
    }
    x.forEach((e, i) => this.string(e, `${path}[${i}]`));
  }

  year(x: unknown, path: string): void {
    if (typeof x !== "number" || !Number.isInteger(x) || x < 1800 || x > 2100) {
      this.error(path, "must be a whole number from 1800 to 2100");
    }
  }

  boolean(x: unknown, path: string): void {
    if (typeof x !== "boolean") this.error(path, "must be true or false");
  }

  id(x: unknown, path: string): void {
    if (typeof x !== "string" || !ID_PATTERN.test(x)) {
      this.error(path, "must be a lowercase id of letters, digits and hyphens, up to 100 characters");
      return;
    }
    const first = this.ids.get(x);
    if (first !== undefined) {
      this.error(path, `duplicate id "${x}" (first used at ${first})`);
    } else {
      this.ids.set(x, path);
    }
  }

  /** A fact is `null` (not researched) or `{ value, confidence }`. */
  fact(x: unknown, path: string, value: (v: unknown, p: string) => void): void {
    if (x === null) return;
    const o = this.object(x, path, ["value", "confidence"]);
    if (o === null) return;
    if (o.confidence !== "high" && o.confidence !== "medium" && o.confidence !== "low") {
      this.error(`${path}.confidence`, 'must be exactly "high", "medium" or "low"');
    }
    if (Object.prototype.hasOwnProperty.call(o, "value")) value(o.value, `${path}.value`);
  }

  evidence(x: unknown, path: string): void {
    if (!Array.isArray(x)) {
      this.error(path, "must be an array of evidence items");
      return;
    }
    x.forEach((item, i) => {
      const o = this.object(item, `${path}[${i}]`, ["url", "quote", "kind"]);
      if (o === null) return;
      this.string(o.url, `${path}[${i}].url`);
      this.string(o.quote, `${path}[${i}].quote`);
      this.string(o.kind, `${path}[${i}].kind`);
    });
  }
}

function validateSong(c: Collector, x: unknown, path: string): void {
  const o = c.object(x, path, ["composers", "rightsYear", "isTraditional", "versionRegistration"]);
  if (o === null) return;
  c.stringArray(o.composers, `${path}.composers`);
  c.fact(o.rightsYear, `${path}.rightsYear`, (v, p) => c.year(v, p));
  c.fact(o.isTraditional, `${path}.isTraditional`, (v, p) => c.boolean(v, p));
  c.fact(o.versionRegistration, `${path}.versionRegistration`, (v, p) => {
    if (v === null) return;
    const reg = c.object(v, p, ["year"]);
    if (reg !== null && Object.prototype.hasOwnProperty.call(reg, "year")) c.year(reg.year, `${p}.year`);
  });
}

function validateSide(c: Collector, x: unknown, path: string): void {
  const o = c.object(x, path, [
    "id",
    "title",
    "performers",
    "personnel",
    "matrix",
    "recorded",
    "crate",
    "vocal",
    "sourceUrl",
    "song",
    "songEvidence",
    "songNotes",
    "content",
    "credit",
  ]);
  if (o === null) return;
  c.id(o.id, `${path}.id`);
  c.string(o.title, `${path}.title`);
  c.string(o.performers, `${path}.performers`);
  c.stringArray(o.personnel, `${path}.personnel`);
  c.nullableString(o.matrix, `${path}.matrix`);
  c.nullableString(o.recorded, `${path}.recorded`);
  if (typeof o.crate !== "string" || !(CRATES as readonly string[]).includes(o.crate)) {
    c.error(`${path}.crate`, `must be one of ${CRATES.join(", ")}`);
  }
  c.boolean(o.vocal, `${path}.vocal`);
  c.fact(o.sourceUrl, `${path}.sourceUrl`, (v, p) => c.string(v, p));
  validateSong(c, o.song, `${path}.song`);
  c.evidence(o.songEvidence, `${path}.songEvidence`);
  c.nullableString(o.songNotes, `${path}.songNotes`);
  const content = c.object(o.content, `${path}.content`, ["rating", "note"]);
  if (content !== null) {
    if (typeof content.rating !== "string" || !(RATINGS as readonly string[]).includes(content.rating)) {
      c.error(`${path}.content.rating`, `must be one of ${RATINGS.join(", ")}`);
    }
    c.nullableString(content.note, `${path}.content.note`);
  }
  c.string(o.credit, `${path}.credit`);
}

function validateDisc(c: Collector, x: unknown, path: string): void {
  const o = c.object(x, path, [
    "id",
    "label",
    "catalogNumber",
    "issueYear",
    "isUSIssue",
    "issueEvidence",
    "issueNotes",
    "usIssueNotes",
    "sides",
  ]);
  if (o === null) return;
  c.id(o.id, `${path}.id`);
  c.nullableString(o.label, `${path}.label`);
  c.nullableString(o.catalogNumber, `${path}.catalogNumber`);
  c.fact(o.issueYear, `${path}.issueYear`, (v, p) => c.year(v, p));
  c.fact(o.isUSIssue, `${path}.isUSIssue`, (v, p) => c.boolean(v, p));
  c.evidence(o.issueEvidence, `${path}.issueEvidence`);
  c.nullableString(o.issueNotes, `${path}.issueNotes`);
  c.nullableString(o.usIssueNotes, `${path}.usIssueNotes`);
  const sides = o.sides;
  if (!Array.isArray(sides)) {
    c.error(`${path}.sides`, "must be an array of one or two sides");
    return;
  }
  if (sides.length < 1 || sides.length > 2) {
    c.error(`${path}.sides`, `a disc has one or two sides, not ${sides.length}`);
  }
  sides.forEach((s, i) => validateSide(c, s, `${path}.sides[${i}]`));
}

/** Checks the whole file and collects every error. Nothing is written on any error. */
export function validateCatalogFile(input: unknown): ValidationResult {
  const c = new Collector();
  try {
    const top = c.object(input, "$", ["format", "discs"], ["compiled", "notes"]);
    if (top === null) return { ok: false, errors: c.errors };
    if (top.format !== CATALOG_FORMAT) c.error("$.format", `must be "${CATALOG_FORMAT}"`);
    if (Object.prototype.hasOwnProperty.call(top, "compiled")) c.string(top.compiled, "$.compiled");
    if (Object.prototype.hasOwnProperty.call(top, "notes")) c.string(top.notes, "$.notes");
    if (!Array.isArray(top.discs)) {
      c.error("$.discs", "must be an array of discs");
    } else {
      top.discs.forEach((d, i) => validateDisc(c, d, `$.discs[${i}]`));
    }
    if (c.errors.length > 0) return { ok: false, errors: c.errors };
    return { ok: true, file: input as CatalogFile, warnings: c.warnings };
  } catch {
    c.error("$", "the file could not be checked");
    return { ok: false, errors: c.errors };
  }
}
