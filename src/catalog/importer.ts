// Catalog importer core. `planImport` is pure; `applyImport` writes through a SqlPort.
//
// Every disc is evaluated through `policy.assessDisc`, so the importer holds no gate logic
// of its own. The rating is taken only from the catalog file, and this is the only module
// that writes it. No timestamp is written, so a second import on the same date writes
// identical values and reports every side as unchanged.
//
// SQL uses anonymous `?` placeholders only, and every data value is bound as a parameter.
// The cf-ports adapter relies on this: it rewrites each `?` for the `cf d1 raw` text-only parameters.

import type { CalendarDate, GateResult } from "../rights/index.js";
import type { Bio } from "./bios.js";
import { calendarToText, encodeBool, encodeFact, encodeVersionRegistration } from "./d1-mapping.js";
import defaultPolicy from "./policy.js";
import type { Policy } from "./policy.js";
import type { SqlPort, SqlRow, SqlStatement, SqlValue } from "./ports.js";
import type { CatalogDisc, CatalogFile, Evidence, StoredDisc, StoredSide } from "./types.js";

export interface ImportOptions {
  withdrawMissing: boolean;
}

export interface ImportCounts {
  inserted: number;
  updated: number;
  unchanged: number;
  withdrawn: number;
  cleared: number;
  locked: number;
}

export interface ImportPlan {
  /** Statement groups in the order they must run. Empty when blocked. Each group is under `MAX_GROUP_CHARS`. */
  groups: SqlStatement[][];
  blocked: { wouldWithdraw: string[] } | null;
  counts: ImportCounts;
}

export interface ExistingState {
  discs: Map<string, SqlRow>;
  sides: Map<string, SqlRow>;
  results: Map<string, SqlRow>;
}

export interface ImportDeps {
  policy: Policy;
}

/** The most characters (SQL text plus bound parameters) sent to `cf` in one call. */
export const MAX_GROUP_CHARS = 20_000;

type Columns = Record<string, SqlValue>;

// ─── Row building ────────────────────────────────────────────────────────────

const evidenceJson = (items: Evidence[]): string =>
  JSON.stringify(items.map((e) => ({ url: e.url, quote: e.quote, kind: e.kind })));

export function discColumns(disc: StoredDisc): Columns {
  const year = encodeFact(disc.issueYear);
  const us = encodeFact(disc.isUSIssue);
  return {
    id: disc.id,
    label: disc.label,
    catalog_number: disc.catalogNumber,
    issue_year: year.value,
    issue_year_conf: year.conf,
    is_us_issue: encodeBool(us.value),
    is_us_issue_conf: us.conf,
    issue_evidence_json: evidenceJson(disc.issueEvidence),
    issue_notes: disc.issueNotes,
    us_issue_notes: disc.usIssueNotes,
  };
}

export function sideColumns(side: StoredSide): Columns {
  const source = encodeFact(side.sourceUrl);
  const rights = encodeFact(side.song.rightsYear);
  const trad = encodeFact(side.song.isTraditional);
  const vr = encodeVersionRegistration(side.song.versionRegistration);
  if (side.rating === "invalid") throw new TypeError("importer: invalid rating");
  return {
    id: side.id,
    disc_id: side.discId,
    position: side.position,
    title: side.title,
    performers: side.performers,
    personnel_json: JSON.stringify(side.personnel),
    matrix: side.matrix,
    recorded: side.recorded,
    crate: side.crate,
    vocal: encodeBool(side.vocal),
    source_url: source.value,
    source_url_conf: source.conf,
    composers_json: JSON.stringify(side.song.composers),
    rights_year: rights.value,
    rights_year_conf: rights.conf,
    is_traditional: encodeBool(trad.value),
    is_traditional_conf: trad.conf,
    vr_state: vr.state,
    vr_year: vr.year,
    vr_conf: vr.conf,
    song_evidence_json: evidenceJson(side.songEvidence),
    song_notes: side.songNotes,
    rating: side.rating,
    content_note: side.contentNote,
    credit: side.credit,
    bio_text: side.bio === null ? null : side.bio.text,
    bio_sources_json: side.bio === null ? null : JSON.stringify(side.bio.sources),
    withdrawn: encodeBool(side.withdrawn),
  };
}

const dateText = (d: CalendarDate | null | undefined): string | null =>
  d === null || d === undefined ? null : calendarToText(d);

export function resultColumns(sideId: string, gate: GateResult, date: CalendarDate): Columns {
  return {
    side_id: sideId,
    status: gate.status,
    recording_rule: gate.recordingRule?.rule ?? null,
    recording_free_on: dateText(gate.recordingRule?.freeOn),
    song_rule: gate.songRule?.rule ?? null,
    song_free_on: dateText(gate.songRule?.freeOn),
    lock_reason: gate.lockReason ?? null,
    free_on: dateText(gate.freeOn),
    reason: gate.reason,
    evaluated_on: calendarToText(date),
  };
}

/** The stored form of a catalog disc, with approved bios attached. */
export function catalogDiscToStored(disc: CatalogDisc, bios: Map<string, Bio>): StoredDisc {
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
      bio: bios.get(s.id) ?? null,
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

// ─── Statements ──────────────────────────────────────────────────────────────

export function upsert(table: string, key: string, columns: Columns): SqlStatement {
  const names = Object.keys(columns);
  const updates = names.filter((n) => n !== key).map((n) => `${n} = excluded.${n}`);
  return {
    sql:
      `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")}) ` +
      `ON CONFLICT(${key}) DO UPDATE SET ${updates.join(", ")}`,
    params: names.map((n) => columns[n] as SqlValue),
  };
}

const statementSize = (s: SqlStatement): number => s.sql.length + JSON.stringify(s.params).length;

/** Splits statements, keeping their order, into groups under the character limit. */
function chunk(statements: SqlStatement[]): SqlStatement[][] {
  const groups: SqlStatement[][] = [];
  let current: SqlStatement[] = [];
  let size = 0;
  for (const s of statements) {
    const n = statementSize(s);
    if (n > MAX_GROUP_CHARS) {
      throw new RangeError(`importer: one statement is ${n} characters, over the ${MAX_GROUP_CHARS} limit`);
    }
    if (size + n > MAX_GROUP_CHARS && current.length > 0) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(s);
    size += n;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function sameColumns(columns: Columns, row: SqlRow | undefined): boolean {
  if (row === undefined) return false;
  return Object.keys(columns).every((k) => row[k] === columns[k]);
}

// ─── Plan ────────────────────────────────────────────────────────────────────

export function planImport(
  file: CatalogFile,
  bios: Map<string, Bio>,
  existing: ExistingState,
  date: CalendarDate,
  opts: ImportOptions,
  deps: ImportDeps = { policy: defaultPolicy },
): ImportPlan {
  const counts: ImportCounts = { inserted: 0, updated: 0, unchanged: 0, withdrawn: 0, cleared: 0, locked: 0 };
  const inFile = new Set<string>();
  for (const disc of file.discs) for (const side of disc.sides) inFile.add(side.id);

  const wouldWithdraw = [...existing.sides.entries()]
    .filter(([id, row]) => !inFile.has(id) && row.withdrawn !== 1)
    .map(([id]) => id)
    .sort();
  if (wouldWithdraw.length > 0 && !opts.withdrawMissing) {
    return { groups: [], blocked: { wouldWithdraw }, counts };
  }

  const statements: SqlStatement[] = [];
  for (const catalogDisc of file.discs) {
    const stored = catalogDiscToStored(catalogDisc, bios);
    const assessment = deps.policy.assessDisc({ ok: true, value: stored }, date);
    if (assessment.sides.length !== stored.sides.length) {
      throw new Error(`importer: could not evaluate disc ${stored.id}`);
    }
    const discCols = discColumns(stored);
    const discSame = sameColumns(discCols, existing.discs.get(stored.id));
    statements.push(upsert("discs", "id", discCols));

    const sideStatements: SqlStatement[] = [];
    const resultStatements: SqlStatement[] = [];
    stored.sides.forEach((side, i) => {
      const gate = assessment.sides[i]?.gate ?? null;
      if (gate === null) throw new Error(`importer: could not evaluate side ${side.id}`);
      const sideCols = sideColumns(side);
      const resultCols = resultColumns(side.id, gate, date);
      const existingSide = existing.sides.get(side.id);
      if (existingSide === undefined) {
        counts.inserted++;
      } else if (
        discSame &&
        sameColumns(sideCols, existingSide) &&
        sameColumns(resultCols, existing.results.get(side.id))
      ) {
        counts.unchanged++;
      } else {
        counts.updated++;
      }
      if (gate.status === "cleared") counts.cleared++;
      else counts.locked++;
      sideStatements.push(upsert("sides", "id", sideCols));
      resultStatements.push(upsert("gate_results", "side_id", resultCols));
    });
    statements.push(...sideStatements, ...resultStatements);
  }

  for (const id of wouldWithdraw) {
    statements.push({ sql: "UPDATE sides SET withdrawn = 1 WHERE id = ?", params: [id] });
    counts.withdrawn++;
  }

  return { groups: chunk(statements), blocked: null, counts };
}

// ─── Apply ───────────────────────────────────────────────────────────────────

export async function loadExisting(db: SqlPort): Promise<ExistingState> {
  const [discs, sides, results] = await Promise.all([
    db.all("SELECT * FROM discs"),
    db.all("SELECT * FROM sides"),
    db.all("SELECT * FROM gate_results"),
  ]);
  const byKey = (rows: SqlRow[], key: string): Map<string, SqlRow> =>
    new Map(rows.map((r) => [String(r[key]), r]));
  return { discs: byKey(discs, "id"), sides: byKey(sides, "id"), results: byKey(results, "side_id") };
}

export async function applyImport(db: SqlPort, plan: ImportPlan): Promise<void> {
  if (plan.blocked !== null) return;
  for (const group of plan.groups) {
    await db.batch(group);
  }
}

export async function importCatalog(
  db: SqlPort,
  file: CatalogFile,
  bios: Map<string, Bio>,
  date: CalendarDate,
  opts: ImportOptions,
  deps: ImportDeps = { policy: defaultPolicy },
): Promise<ImportPlan> {
  const existing = await loadExisting(db);
  const plan = planImport(file, bios, existing, date, opts, deps);
  await applyImport(db, plan);
  return plan;
}
