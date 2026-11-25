// Pure Song arrangement logic for the Dance_Card. No I/O, no clock, no DOM.

import { makeFill } from "./drumFill";
import type { Pattern } from "./grid";
import type { Scene } from "./sceneModel";
import type { Chord } from "./chords";
import { resizeChords } from "./chords";

/** the-program R19: the boundary effects stored in `transition` (fill keeps its own field). */
export type TransitionKind = "riser" | "drop" | "tape-stop";
export const TRANSITION_KINDS: readonly TransitionKind[] = ["riser", "drop", "tape-stop"];

/** Per-Section changes on top of the Scene. Every field is optional; absent means default. */
export interface SectionOverrides {
  readonly drumsOff?: true;
  /** Part indexes 0..3, unique, sorted ascending. */
  readonly mutedParts?: readonly number[];
  /** Fill seed, 0..4294967295. The last Bar plays makeFill(scene.pattern, fill). */
  readonly fill?: number;
  /** the-program R14: Track_Ids off in this Section ("lane:<kind>", "original", "bank:<id>"), unique, sorted. */
  readonly trackMutes?: readonly string[];
  /** the-program R19: never together with `fill`. */
  readonly transition?: TransitionKind;
}

export interface Section {
  readonly sceneIndex: number;
  readonly bars: number;
  /** the-program R16: one Chord per Bar; absent means "1" on every Bar. */
  readonly chords?: readonly Chord[];
  readonly overrides?: SectionOverrides;
}

export type Song = readonly Section[];

export const MAX_SECTIONS = 64;
export const MAX_TOTAL_BARS = 256;
export const MIN_SECTION_BARS = 1;
export const MAX_SECTION_BARS = 64;

export type SongRefusal = "too-many-sections" | "too-many-bars" | "bad-length";

export type SongResult =
  | { readonly ok: true; readonly song: Song }
  | { readonly ok: false; readonly reason: SongRefusal };

export interface TimelineSection {
  readonly start: number;
  readonly end: number;
}

export interface Timeline {
  readonly sections: readonly TimelineSection[];
  readonly totalBars: number;
}

export function isValidSectionLength(bars: number): boolean {
  return (
    typeof bars === "number" &&
    Number.isInteger(bars) &&
    bars >= MIN_SECTION_BARS &&
    bars <= MAX_SECTION_BARS
  );
}

export function totalBars(song: Song): number {
  let total = 0;
  for (const s of song) total += s.bars;
  return total;
}

export function addSection(song: Song, sceneIndex: number, bars: number): SongResult {
  if (song.length >= MAX_SECTIONS) return { ok: false, reason: "too-many-sections" };
  if (!isValidSectionLength(bars)) return { ok: false, reason: "bad-length" };
  if (totalBars(song) + bars > MAX_TOTAL_BARS) return { ok: false, reason: "too-many-bars" };
  return { ok: true, song: [...song, { sceneIndex, bars }] };
}

function normalizeOverrides(o: SectionOverrides): SectionOverrides | undefined {
  const out: { drumsOff?: true; mutedParts?: number[]; fill?: number; trackMutes?: string[]; transition?: TransitionKind } = {};
  if (o.drumsOff === true) out.drumsOff = true;
  if (o.mutedParts !== undefined && o.mutedParts.length > 0) {
    out.mutedParts = [...new Set(o.mutedParts)].sort((a, b) => a - b);
  }
  if (typeof o.fill === "number") out.fill = o.fill;
  if (o.trackMutes !== undefined && o.trackMutes.length > 0) {
    out.trackMutes = [...new Set(o.trackMutes)].sort();
  }
  if (o.transition !== undefined && out.fill === undefined) out.transition = o.transition;
  return Object.keys(out).length === 0 ? undefined : out;
}

/**
 * Sets a Section's overrides. An all-default object removes them. Keeps
 * `mutedParts` unique and sorted. Out-of-range index returns the song unchanged.
 */
export function setSectionOverrides(song: Song, index: number, overrides: SectionOverrides): Song {
  const current = Number.isInteger(index) ? song[index] : undefined;
  if (current === undefined) return song;
  const next = normalizeOverrides(overrides);
  const { overrides: _old, ...rest } = current;
  const section: Section = next === undefined ? rest : { ...rest, overrides: next };
  return song.map((s, i) => (i === index ? section : s));
}

export interface SectionBarPlan {
  /** The drum pattern for this Bar, or null when drums are off. */
  readonly drums: Pattern | null;
  /** Part indexes silenced in this Section (only those the Scene has). */
  readonly mutedParts: ReadonlySet<number>;
}

/** The drums and muted parts for one Bar (0-based within the Section). */
export function sectionBarPlan(section: Section, scene: Scene, bar: number): SectionBarPlan {
  const o = section.overrides;
  const muted = new Set<number>();
  for (const p of o?.mutedParts ?? []) {
    if (Number.isInteger(p) && p >= 0 && p < scene.parts.length) muted.add(p);
  }
  if (o?.drumsOff === true) return { drums: null, mutedParts: muted };
  if (o?.fill !== undefined && bar === section.bars - 1) {
    return { drums: makeFill(scene.pattern, o.fill), mutedParts: muted };
  }
  return { drums: scene.pattern, mutedParts: muted };
}

/** Out-of-range index returns the song unchanged. */
export function removeSection(song: Song, index: number): Song {
  if (!Number.isInteger(index) || index < 0 || index >= song.length) return song;
  return song.filter((_, i) => i !== index);
}

/** Moves the Section at `from` so it ends up at position `to`. Out-of-range returns the song unchanged. */
export function moveSection(song: Song, from: number, to: number): Song {
  const n = song.length;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return song;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return song;
  const next = song.slice();
  const [item] = next.splice(from, 1);
  if (item === undefined) return song;
  next.splice(to, 0, item);
  return next;
}

export function resizeSection(song: Song, index: number, bars: number): SongResult {
  if (!isValidSectionLength(bars)) return { ok: false, reason: "bad-length" };
  const current = Number.isInteger(index) ? song[index] : undefined;
  if (current === undefined) return { ok: true, song };
  if (totalBars(song) - current.bars + bars > MAX_TOTAL_BARS) {
    return { ok: false, reason: "too-many-bars" };
  }
  return {
    ok: true,
    song: song.map((s, i) => {
      if (i !== index) return s;
      const chords = resizeChords(s.chords, bars);
      return chords === undefined ? { ...s, bars } : { ...s, bars, chords };
    }),
  };
}

export function timelineOf(song: Song): Timeline {
  let cursor = 0;
  const sections: TimelineSection[] = [];
  for (const s of song) {
    sections.push({ start: cursor, end: cursor + s.bars });
    cursor += s.bars;
  }
  return { sections, totalBars: cursor };
}

/** Maps a position in Bars to a Section index and offset. Null outside [0, total). */
export function positionToSection(
  song: Song,
  positionBars: number,
): { index: number; offsetBars: number } | null {
  if (!Number.isFinite(positionBars) || positionBars < 0) return null;
  let start = 0;
  for (let i = 0; i < song.length; i++) {
    const end = start + (song[i] as Section).bars;
    if (positionBars < end) return { index: i, offsetBars: positionBars - start };
    start = end;
  }
  return null;
}
