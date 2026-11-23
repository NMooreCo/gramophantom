// What the séance table knows about a record's stems, with no DOM in it: which ribbons to raise,
// what each is called, and what solo and mute do. Nothing here plays audio.

import type { LoopPoint, RecordDetail, StemInfo } from "../api/index.js";

export interface Ribbon {
  /** The stem kind: "voice", "band" or "instrument-<name>". Unique within a record. */
  kind: string;
  /** What the ribbon says: "voice", "band", "piano". */
  label: string;
}

const INSTRUMENT = "instrument-";

/** The name a stem kind goes by on the table. Anything that is not a separated stem has none. */
export function ribbonLabel(kind: string): string | null {
  if (kind === "voice" || kind === "band") return kind;
  if (kind.startsWith(INSTRUMENT) && kind.length > INSTRUMENT.length) return kind.slice(INSTRUMENT.length).replaceAll("-", " ");
  return null;
}

/**
 * The ribbons a record can raise: voice, then band, then the instruments in the order listed.
 * The original, clean and dust takes belong to the turntable and are not ribbons. A stem offered
 * in two formats is one ribbon.
 */
export function ribbonsOf(stems: readonly StemInfo[] | undefined): Ribbon[] {
  const seen = new Set<string>();
  const found: Ribbon[] = [];
  for (const s of stems ?? []) {
    const label = ribbonLabel(s.kind);
    if (label === null || seen.has(s.kind)) continue;
    seen.add(s.kind);
    found.push({ kind: s.kind, label });
  }
  const rank = (k: string) => (k === "voice" ? 0 : k === "band" ? 1 : 2);
  // Array.prototype.sort is stable, so instruments keep their listed order.
  return found.sort((a, b) => rank(a.kind) - rank(b.kind));
}

export interface StemSource {
  format: "wav" | "mp3";
  url: string;
  bytes: number;
}

export interface Track extends Ribbon {
  sources: readonly StemSource[];
  tempoBpm: number | null;
  /** Beat times in seconds, from the first format that has them. */
  beats?: readonly number[];
  /** Loop points in seconds, from the first format that has them. */
  loopPoints?: readonly LoopPoint[];
}

export type TrackStatus = "loading" | "ready" | "unavailable";

/**
 * One Track per stem kind, with its formats grouped. Same order as ribbonsOf: voice, band, then
 * instruments as listed. tempoBpm is the first one listed among the kind's formats, else null.
 */
export function tracksOf(stems: readonly StemInfo[] | undefined): Track[] {
  const byKind = new Map<string, StemInfo[]>();
  for (const s of stems ?? []) {
    if (ribbonLabel(s.kind) === null) continue;
    const group = byKind.get(s.kind);
    if (group) group.push(s);
    else byKind.set(s.kind, [s]);
  }
  return ribbonsOf(stems).map((r) => {
    const group = byKind.get(r.kind) ?? [];
    const sources: StemSource[] = group
      .filter((s) => s.format === "wav" || s.format === "mp3")
      .map((s) => ({ format: s.format as "wav" | "mp3", url: s.url, bytes: s.bytes }));
    const tempo = group.find((s) => typeof s.tempoBpm === "number")?.tempoBpm;
    const beats = group.find((s) => s.beats !== undefined)?.beats;
    const loopPoints = group.find((s) => s.loopPoints !== undefined)?.loopPoints;
    return {
      ...r,
      sources,
      tempoBpm: tempo ?? null,
      ...(beats !== undefined ? { beats } : {}),
      ...(loopPoints !== undefined ? { loopPoints } : {}),
    };
  });
}

/** One row of the séance table: a stem, a stem that did not separate cleanly, or the original. */
export type LaneModel =
  | { type: "stem"; kind: string; label: string; track: Track }
  | { type: "withheld"; kind: string; label: string }
  | { type: "reference"; kind: "original"; label: "original"; track: Track };

/** Kind order: voice, band, then instruments by name. */
function kindRank(kind: string): number {
  return kind === "voice" ? 0 : kind === "band" ? 1 : 2;
}

/**
 * The lanes of a record: voice, band, then instruments, with published and withheld kinds
 * interleaved by kind name, and the reference lane (the original transfer) last. A kind that is
 * both published and withheld shows only its published lane. A stem offered in two formats is one
 * lane. Only `stem` and `reference` lanes carry a Track, so a greyed lane requests no audio.
 */
export function lanesOf(record: Pick<RecordDetail, "id" | "stems" | "withheld">): LaneModel[] {
  const tracks = tracksOf(record.stems);
  const published = new Set(tracks.map((t) => t.kind));
  const stemLanes: LaneModel[] = tracks.map((track) => ({ type: "stem", kind: track.kind, label: track.label, track }));

  const seen = new Set<string>();
  const greyed: LaneModel[] = [];
  for (const w of record.withheld ?? []) {
    const label = ribbonLabel(w.kind);
    if (label === null || published.has(w.kind) || seen.has(w.kind)) continue;
    seen.add(w.kind);
    greyed.push({ type: "withheld", kind: w.kind, label });
  }
  greyed.sort((a, b) => kindRank(a.kind) - kindRank(b.kind));

  // Merge the two lists, each already in voice, band, instrument order, by rank then kind name.
  const merged: LaneModel[] = [];
  let i = 0;
  let j = 0;
  while (i < stemLanes.length || j < greyed.length) {
    const a = stemLanes[i];
    const b = greyed[j];
    if (b === undefined || (a !== undefined && !laneBefore(b, a))) {
      merged.push(a as LaneModel);
      i += 1;
    } else {
      merged.push(b);
      j += 1;
    }
  }

  const firstWith = <K extends "tempoBpm" | "beats" | "loopPoints">(key: K): Track[K] | undefined =>
    tracks.find((t) => t[key] !== undefined && t[key] !== null)?.[key];
  const tempoBpm = firstWith("tempoBpm");
  const beats = firstWith("beats");
  const loopPoints = firstWith("loopPoints");
  const reference: Track = {
    kind: "original",
    label: "original",
    sources: [{ format: "mp3", url: `/audio/${record.id}/original`, bytes: 0 }],
    tempoBpm: tempoBpm ?? null,
    ...(beats !== undefined ? { beats } : {}),
    ...(loopPoints !== undefined ? { loopPoints } : {}),
  };
  merged.push({ type: "reference", kind: "original", label: "original", track: reference });
  return merged;
}

/** True when lane `x` sorts strictly before lane `y`. */
function laneBefore(x: LaneModel, y: LaneModel): boolean {
  const r = kindRank(x.kind) - kindRank(y.kind);
  if (r !== 0) return r < 0;
  return x.kind < y.kind;
}

/** Development only: the ribbons that stand in for a record with no stems, so the look can be checked. */
export const PREVIEW_RIBBONS: readonly Ribbon[] = [
  { kind: "voice", label: "voice" },
  { kind: "band", label: "band" },
  { kind: "instrument-piano", label: "piano" },
];

export interface Mix {
  solo: readonly string[];
  mute: readonly string[];
}

export const EMPTY_MIX: Mix = { solo: [], mute: [] };

/** The mix a table starts with: everything audible except the reference lane, the original. */
export const INITIAL_MIX: Mix = { solo: [], mute: ["original"] };

function flip(list: readonly string[], kind: string): string[] {
  return list.includes(kind) ? list.filter((k) => k !== kind) : [...list, kind];
}

export function toggleSolo(mix: Mix, kind: string): Mix {
  return { ...mix, solo: flip(mix.solo, kind) };
}

export function toggleMute(mix: Mix, kind: string): Mix {
  return { ...mix, mute: flip(mix.mute, kind) };
}

/**
 * The mix with unavailable Tracks removed from both lists, so an unavailable Track is invisible
 * to the solo rule: a soloed Track that cannot play never silences the others.
 */
export function effectiveMix(mix: Mix, unavailableKinds: readonly string[]): Mix {
  if (unavailableKinds.length === 0) return mix;
  const keep = (k: string) => !unavailableKinds.includes(k);
  return { solo: mix.solo.filter(keep), mute: mix.mute.filter(keep) };
}

/**
 * Whether a stem would be heard. A muted stem is silent. While any stem is soloed, only the
 * soloed ones can be heard, so a stem that is both soloed and muted stays silent.
 */
export function isAudible(mix: Mix, kind: string): boolean {
  if (mix.mute.includes(kind)) return false;
  return mix.solo.length === 0 || mix.solo.includes(kind);
}
