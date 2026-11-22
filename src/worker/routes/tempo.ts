// Stem tempo for the record route. tempo_map_json is {"medianBpm": number}; other keys are ignored.

import type { SqlPort } from "../../catalog/ports.js";

/** The median BPM in a stored tempo map, or null when it is missing, malformed or not a positive finite number. */
export function medianBpmOf(json: string | null): number | null {
  if (typeof json !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null) return null;
    const bpm = (parsed as Record<string, unknown>)["medianBpm"];
    return typeof bpm === "number" && Number.isFinite(bpm) && bpm > 0 ? bpm : null;
  } catch {
    return null;
  }
}

/** Published stems of one side that have a usable tempo, keyed `kind/format`. */
export async function loadStemTempos(db: SqlPort, sideId: string): Promise<Map<string, number>> {
  const rows = await db.all(
    "SELECT kind, format, tempo_map_json FROM stems WHERE side_id = ? AND status = 'published'",
    [sideId],
  );
  const tempos = new Map<string, number>();
  for (const row of rows) {
    const bpm = medianBpmOf(typeof row["tempo_map_json"] === "string" ? row["tempo_map_json"] : null);
    if (bpm !== null) tempos.set(`${String(row["kind"])}/${String(row["format"])}`, bpm);
  }
  return tempos;
}
