// Publisher core: moves finished audio files into R2 and their rows into D1.
//
// Every decision comes from `policy.decidePublish`. The upload comes first and the stem row
// second, so a failure between them leaves an object with no row, and a row is never served
// without its object. A refused file is skipped and listed with its reason.

import type { CalendarDate } from "../rights/index.js";
import { decodeStem } from "./d1-mapping.js";
import { parseManifest } from "./manifest.js";
import defaultPolicy from "./policy.js";
import type { Policy } from "./policy.js";
import type { BlobSource, ObjectPort, SqlPort, SqlValue } from "./ports.js";
import { loadDiscBySideId } from "./store.js";
import type { RefusalReason, SideAssessment, StemRow } from "./types.js";

export type PublishIO = BlobSource;

export interface PublishReport {
  /** R2 keys of the files that were accepted (stored now, or already stored and matching). */
  accepted: string[];
  refused: { side: string; kind: string; reason: RefusalReason }[];
  /** Set when the whole manifest was refused. */
  manifestRefused?: RefusalReason;
}

export interface PublishDeps {
  policy: Policy;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const asText = (x: unknown): string => (typeof x === "string" ? x : "");

function stemParams(row: StemRow): SqlValue[] {
  return [
    row.sideId,
    row.kind,
    row.format,
    row.r2Key,
    row.bytes,
    row.sha256,
    row.kbps,
    row.sourceUrl,
    row.model,
    row.modelVersion,
    JSON.stringify(row.settings),
    row.quality === null ? null : JSON.stringify(row.quality),
    row.status,
  ];
}

// duration_sec and the tempo, key and loop columns belong to the pipeline and are left alone.
const UPSERT_STEM =
  "INSERT INTO stems (side_id, kind, format, r2_key, bytes, sha256, kbps, source_url, model, model_version, " +
  "settings_json, quality_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
  "ON CONFLICT(side_id, kind, format) DO UPDATE SET r2_key = excluded.r2_key, bytes = excluded.bytes, " +
  "sha256 = excluded.sha256, kbps = excluded.kbps, source_url = excluded.source_url, model = excluded.model, " +
  "model_version = excluded.model_version, settings_json = excluded.settings_json, " +
  "quality_json = excluded.quality_json, status = excluded.status";

async function assess(
  db: SqlPort,
  sideId: string,
  date: CalendarDate,
  policy: Policy,
): Promise<SideAssessment | null> {
  if (sideId === "") return null;
  const disc = await loadDiscBySideId(db, sideId);
  if (disc === null) return null;
  return policy.assessDisc(disc, date).sides.find((s) => s.sideId === sideId) ?? null;
}

export async function publish(
  manifest: unknown,
  io: PublishIO,
  db: SqlPort,
  bucket: ObjectPort,
  date: CalendarDate,
  deps: PublishDeps = { policy: defaultPolicy },
): Promise<PublishReport> {
  const report: PublishReport = { accepted: [], refused: [] };
  const parsed = parseManifest(manifest);
  if (!parsed.allow) {
    report.manifestRefused = parsed.reason;
    return report;
  }

  for (const file of parsed.value.files) {
    const record = typeof file === "object" && file !== null ? (file as Record<string, unknown>) : {};
    const sideId = asText(record.side);
    const path = asText(record.path);

    let bytes: Uint8Array | null = null;
    if (path !== "") {
      try {
        bytes = await io.readFile(path);
      } catch {
        bytes = null;
      }
    }
    const observed = bytes === null ? null : { sha256: await sha256Hex(bytes), bytes: bytes.length };
    const assessment = await assess(db, sideId, date, deps.policy);

    let decision;
    try {
      decision = deps.policy.decidePublish({ file, observed, assessment });
    } catch {
      decision = { allow: false as const, reason: "malformed" as const };
    }
    if (!decision.allow) {
      report.refused.push({ side: sideId, kind: asText(record.kind), reason: decision.reason });
      continue;
    }
    if (bytes === null) {
      // The Policy allowed a file we could not read: refuse it rather than store nothing.
      report.refused.push({ side: sideId, kind: asText(record.kind), reason: "unreadable-file" });
      continue;
    }

    const row = decision.value;
    const existingRows = await db.all("SELECT * FROM stems WHERE r2_key = ?", [row.r2Key]);
    const existingRow = existingRows[0];
    const existing = existingRow === undefined ? null : decodeStem(existingRow);

    // The bytes are already stored when the row's SHA-256 and byte count match and R2 holds an object of that size.
    const head = await bucket.head(row.r2Key);
    const bytesStored =
      existing !== null &&
      existing.ok &&
      existing.value.sha256 === row.sha256 &&
      existing.value.bytes === row.bytes &&
      head !== null &&
      head.size === row.bytes;

    if (!bytesStored) {
      await bucket.put(row.r2Key, bytes);
    }

    const rowSame =
      bytesStored &&
      existing !== null &&
      existing.ok &&
      JSON.stringify(stemParams(existing.value)) === JSON.stringify(stemParams(row));
    if (!rowSame) {
      await db.run(UPSERT_STEM, stemParams(row));
    }
    report.accepted.push(row.r2Key);
  }
  return report;
}
