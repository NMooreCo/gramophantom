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
 * Whether a stem would be heard. A muted stem is silent. While any stem is soloed, only the
 * soloed ones can be heard, so a stem that is both soloed and muted stays silent.
 */
export function isAudible(mix: Mix, kind: string): boolean {
  if (mix.mute.includes(kind)) return false;
  return mix.solo.length === 0 || mix.solo.includes(kind);
}
