// Queue writer core. Pure.
//
// `buildQueue` assesses every disc with the Policy and asks `decideQueue` about each side.
// `renderQueue` writes `gramophantom-queue/1` with a fixed key order, two-space indent and
// `\n` line endings. The output holds no timestamp and no date, so two runs on unchanged
// data give identical bytes.

import type { CalendarDate } from "../rights/index.js";
import defaultPolicy from "./policy.js";
import type { Policy } from "./policy.js";
import type { Decoded, StemRow, StoredDisc, StoredSide } from "./types.js";

export const QUEUE_FORMAT = "gramophantom-queue/1";

export interface SeparateEntry {
  side: string;
  credit: string;
  sourceUrl: string | null;
  originalKey: string | null;
}

export interface TranscriptEntry extends SeparateEntry {
  purpose: "content-screen";
}

export interface Queue {
  format: typeof QUEUE_FORMAT;
  separate: SeparateEntry[];
  transcripts: TranscriptEntry[];
}

/** The key of the side's published original, WAV preferred over MP3, or `null`. */
function originalKeyOf(stems: StemRow[]): string | null {
  const originals = stems.filter((s) => s.kind === "original" && s.status === "published");
  const pick = originals.find((s) => s.format === "wav") ?? originals.find((s) => s.format === "mp3");
  return pick === undefined ? null : pick.r2Key;
}

const bySide = (a: { side: string }, b: { side: string }): number => (a.side < b.side ? -1 : a.side > b.side ? 1 : 0);

export function buildQueue(
  discs: Decoded<StoredDisc>[],
  stemsBySide: Map<string, StemRow[]>,
  date: CalendarDate,
  deps: { policy: Policy } = { policy: defaultPolicy },
): Queue {
  const separate: SeparateEntry[] = [];
  const transcripts: TranscriptEntry[] = [];
  for (const disc of discs) {
    if (!disc.ok) continue;
    const assessment = deps.policy.assessDisc(disc, date);
    for (const a of assessment.sides) {
      const side: StoredSide | undefined = disc.value.sides.find((s) => s.id === a.sideId);
      if (side === undefined) continue;
      const stems = stemsBySide.get(side.id) ?? [];
      const decision = deps.policy.decideQueue(a, side, stems);
      if (decision.action === "skip") continue;
      const entry: SeparateEntry = {
        side: side.id,
        credit: side.credit,
        sourceUrl: side.sourceUrl === null ? null : side.sourceUrl.value,
        originalKey: originalKeyOf(stems),
      };
      if (decision.action === "separate") separate.push(entry);
      else transcripts.push({ ...entry, purpose: "content-screen" });
    }
  }
  separate.sort(bySide);
  transcripts.sort(bySide);
  return { format: QUEUE_FORMAT, separate, transcripts };
}

export function renderQueue(queue: Queue): string {
  // Rebuild every object so the key order is fixed whatever order the caller used.
  const ordered = {
    format: QUEUE_FORMAT,
    separate: queue.separate.map((e) => ({
      side: e.side,
      credit: e.credit,
      sourceUrl: e.sourceUrl,
      originalKey: e.originalKey,
    })),
    transcripts: queue.transcripts.map((e) => ({
      side: e.side,
      credit: e.credit,
      sourceUrl: e.sourceUrl,
      originalKey: e.originalKey,
      purpose: e.purpose,
    })),
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}
