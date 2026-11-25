// mixing-desk task 1.1: FROZEN copy of src/app/screens/SeanceTable/guestBounce.ts taken from HEAD before any edit (the Frozen_Reference).
// Only the import paths differ. Never imported by src/. Never edited: see frozen-manifest.json.
// Guest preparation for a Bounce (guest-spirits R11, R12, R14). Runs after the US-use confirmation and before
// any render. Order: re-check each guest with the Worker, fetch every provenance text, load the audio, then
// build the Provenance_File from exactly the guests whose audio is in the render. A guest that fails any
// step is unavailable: its hits render silence, its audio is absent and its provenance is not written.
import type { RecordDetail } from "../../../../src/app/api/index.js";
import type { GuestEntry } from "../../../../src/app/audio/guestEntry.js";
import { audibleGuests, guestKindsUsed, silentGuestHits } from "./guestProvenanceFrozen.js";
import type { PadBank } from "../../../../src/app/audio/padBank.js";
import type { ScheduledEvent } from "../../../../src/app/audio/bounceSchedule.js";
import { buildProvenanceFile, fetchGuestTexts } from "../../../../src/app/screens/SeanceTable/provenanceCompose.js";
import { exportOffer } from "../../../../src/app/lib/exportSheet.js";

export interface GuestPrepDeps {
  fetchRecord?: ((id: string) => Promise<RecordDetail>) | undefined;
  fetchProvenance: (id: string) => Promise<string>;
  fetchFile: (url: string, signal: AbortSignal) => Promise<Blob>;
  decode: (blob: Blob) => Promise<AudioBuffer>;
}

export interface GuestPrep {
  ok: true;
  guestStems: Map<string, AudioBuffer>;
  unavailable: Set<string>;
  /** The combined Provenance_File text. */
  text: string;
  /** Pad hits silenced per unavailable record id. */
  silent: Map<string, number>;
  /** Id -> the record's own title, artist and year, from the Worker's detail. */
  names: Map<string, { title: string; artist: string; year: string }>;
}
export type GuestPrepResult = GuestPrep | { ok: false; reason: "host-failed"; error: unknown } | { ok: false; reason: "cancelled" };

export async function prepareGuests(
  hostId: string,
  guests: readonly GuestEntry[],
  banks: readonly PadBank[],
  events: readonly ScheduledEvent[],
  deps: GuestPrepDeps,
  signal: AbortSignal,
  hostText?: string,
): Promise<GuestPrepResult> {
  const kindsUsed = guestKindsUsed(events, banks);
  const used = guests.filter((g) => kindsUsed.has(g.id));
  const unavailable = new Set<string>();
  const names = new Map<string, { title: string; artist: string; year: string }>();
  const urls = new Map<string, Map<string, string>>();

  // 1. Re-check each guest with the Worker (R11.1): cleared, and every spirit used still published as WAV.
  for (const g of used) {
    try {
      const d = deps.fetchRecord === undefined ? null : await deps.fetchRecord(g.id);
      if (signal.aborted) return { ok: false, reason: "cancelled" };
      if (d === null || d.status !== "cleared") {
        unavailable.add(g.id);
        continue;
      }
      const choices = exportOffer({ kind: "record", record: { status: d.status, ...(d.stems === undefined ? {} : { stems: d.stems }) } }).choices;
      const map = new Map(choices.map((c) => [c.kind, c.url] as const));
      if (!(kindsUsed.get(g.id) ?? []).every((k) => map.has(k))) {
        unavailable.add(g.id);
        continue;
      }
      urls.set(g.id, map);
      names.set(g.id, { title: d.title, artist: d.artist, year: String(d.year) });
    } catch {
      if (signal.aborted) return { ok: false, reason: "cancelled" };
      unavailable.add(g.id);
    }
  }

  // 2. Provenance: host first (a failure ships nothing), then each guest that passed the re-check.
  let host = hostText;
  if (host === undefined) {
    try {
      host = await deps.fetchProvenance(hostId);
    } catch (e) {
      return { ok: false, reason: "host-failed", error: e };
    }
  }
  const survivors = used.filter((g) => !unavailable.has(g.id));
  const { texts, failed } = await fetchGuestTexts(survivors.map((g) => g.id), deps.fetchProvenance);
  for (const id of failed) unavailable.add(id);

  // 3. Audio, only for guests still available.
  const guestStems = new Map<string, AudioBuffer>();
  for (const g of used) {
    if (unavailable.has(g.id)) continue;
    try {
      const loaded: [string, AudioBuffer][] = [];
      for (const kind of kindsUsed.get(g.id) ?? []) {
        const url = urls.get(g.id)?.get(kind) as string;
        loaded.push([`${g.id}\u0000${kind}`, await deps.decode(await deps.fetchFile(url, signal))]);
      }
      for (const [k, b] of loaded) guestStems.set(k, b);
    } catch {
      if (signal.aborted) return { ok: false, reason: "cancelled" };
      unavailable.add(g.id);
    }
  }

  // 4. The file names exactly the guests whose audio is in the render.
  const audible = audibleGuests(events, banks, guests, unavailable).map((entry) => ({ entry, kinds: kindsUsed.get(entry.id) ?? [] }));
  const text = buildProvenanceFile(host, audible, texts);
  return { ok: true, guestStems, unavailable, text, silent: silentGuestHits(events, banks, unavailable), names };
}
