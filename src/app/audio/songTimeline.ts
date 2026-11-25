// Pure Song arrangement logic for the Dance_Card. No I/O, no clock, no DOM.

export interface Section {
  readonly sceneIndex: number;
  readonly bars: number;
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
    song: song.map((s, i) => (i === index ? { sceneIndex: s.sceneIndex, bars } : s)),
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
