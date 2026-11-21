// Reads from D1 through a SqlPort, decoded with d1-mapping.ts. Failures propagate, so callers refuse.
// A row that does not decode makes its whole disc (or stem) fail to decode; callers treat that as a refusal.

import { decodeDisc, decodeStem, rowToResult } from "./d1-mapping.js";
import type { SqlPort, SqlRow } from "./ports.js";
import type { Decoded, StemRow, StoredDisc, StoredResult } from "./types.js";

function groupBy(rows: SqlRow[], key: string): Map<string, SqlRow[]> {
  const out = new Map<string, SqlRow[]>();
  for (const row of rows) {
    const k = String(row[key]);
    const list = out.get(k);
    if (list === undefined) out.set(k, [row]);
    else list.push(row);
  }
  return out;
}

/** Every disc, decoded. A disc that does not decode is returned as a failure that names its sides. */
export async function loadDiscs(db: SqlPort): Promise<Decoded<StoredDisc>[]> {
  const discs = await db.all("SELECT * FROM discs ORDER BY id");
  const sides = groupBy(await db.all("SELECT * FROM sides ORDER BY disc_id, position"), "disc_id");
  return discs.map((d) => decodeDisc(d, sides.get(String(d.id)) ?? []));
}

/** The disc that holds a side, or `null` when no such side exists. */
export async function loadDiscBySideId(db: SqlPort, sideId: string): Promise<Decoded<StoredDisc> | null> {
  const found = await db.all("SELECT disc_id FROM sides WHERE id = ?", [sideId]);
  const first = found[0];
  if (first === undefined) return null;
  const discId = String(first.disc_id);
  const discs = await db.all("SELECT * FROM discs WHERE id = ?", [discId]);
  const disc = discs[0];
  if (disc === undefined) return { ok: false, id: discId, sideIds: [sideId] };
  const sides = await db.all("SELECT * FROM sides WHERE disc_id = ? ORDER BY position", [discId]);
  return decodeDisc(disc, sides);
}

/** One stem by its key, or `null` when there is no row or it does not decode. */
export async function loadStem(db: SqlPort, r2Key: string): Promise<StemRow | null> {
  const rows = await db.all("SELECT * FROM stems WHERE r2_key = ?", [r2Key]);
  const row = rows[0];
  if (row === undefined) return null;
  const decoded = decodeStem(row);
  return decoded.ok ? decoded.value : null;
}

/** One side's stem rows that decode, ordered by key. */
export async function loadSideStems(db: SqlPort, sideId: string): Promise<StemRow[]> {
  const rows = await db.all("SELECT * FROM stems WHERE side_id = ? ORDER BY r2_key", [sideId]);
  const out: StemRow[] = [];
  for (const row of rows) {
    const decoded = decodeStem(row);
    if (decoded.ok) out.push(decoded.value);
  }
  return out;
}

/** Every stem row that decodes, grouped by side id and ordered by key. */
export async function loadStemsBySide(db: SqlPort): Promise<Map<string, StemRow[]>> {
  const rows = await db.all("SELECT * FROM stems ORDER BY r2_key");
  const out = new Map<string, StemRow[]>();
  for (const row of rows) {
    const decoded = decodeStem(row);
    if (!decoded.ok) continue;
    const list = out.get(decoded.value.sideId);
    if (list === undefined) out.set(decoded.value.sideId, [decoded.value]);
    else list.push(decoded.value);
  }
  return out;
}

/** The stored gate results that decode, by side id. */
export async function loadResults(db: SqlPort): Promise<Map<string, StoredResult>> {
  const rows = await db.all("SELECT * FROM gate_results");
  const out = new Map<string, StoredResult>();
  for (const row of rows) {
    const decoded = rowToResult(row);
    if (decoded.ok) out.set(decoded.value.sideId, decoded.value);
  }
  return out;
}
