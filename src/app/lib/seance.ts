// What the séance table knows about a record's stems, with no DOM in it: which ribbons to raise,
// what each is called, and what solo and mute do. Nothing here plays audio.

import type { StemInfo } from "../api/index.js";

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
    return { ...r, sources, tempoBpm: tempo ?? null };
  });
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
