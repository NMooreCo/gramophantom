/**
 * better-songs R1, R3: Passages cut on the record's own Beat_Map.
 * Pure: no DOM, no clock, no random value.
 */

export interface BeatLane {
  kind: string;
  /** Strictly increasing beat times in seconds. */
  beats: readonly number[];
  /** The Lane's decoded length in seconds; a Passage must end at or before it. */
  durationSeconds: number;
}

export type PassageLengthBeats = 16 | 32 | 48;

export interface Passage {
  /** Index into the Lane's beats. */
  startBeat: number;
  /** Index into the Lane's beats; endBeat - startBeat is 16, 32 or 48. */
  endBeat: number;
  /** beats[startBeat], in seconds. */
  start: number;
  /** beats[endBeat], in seconds. */
  end: number;
  lengthBars: 4 | 8 | 12;
}

/** A usable Beat_Lane has at least this many beats (32 intervals). */
export const MIN_USABLE_BEATS = 33;
export const MIN_PASSAGE_BPM = 60;
export const MAX_PASSAGE_BPM = 180;

const BARS_OF: Readonly<Record<PassageLengthBeats, 4 | 8 | 12>> = { 16: 4, 32: 8, 48: 12 };

export function isUsableBeatLane(lane: Pick<BeatLane, "beats">): boolean {
  return lane.beats.length >= MIN_USABLE_BEATS;
}

/** Band if usable, else voice, then the instrument Lanes (lane order), then the original. Null if none is usable. */
export function chooseBeatLane(lanes: readonly BeatLane[]): BeatLane | null {
  const usable = lanes.filter(isUsableBeatLane);
  const band = usable.find((l) => l.kind === "band");
  if (band !== undefined) return band;
  const voice = usable.find((l) => l.kind === "voice");
  if (voice !== undefined) return voice;
  const instrument = usable.find((l) => l.kind.startsWith("instrument-"));
  if (instrument !== undefined) return instrument;
  return usable.find((l) => l.kind === "original") ?? null;
}

/** Every Passage of `lengthBeats` whose start and end lie inside the beats and within the decoded duration. */
export function passagesOfLength(lane: BeatLane, lengthBeats: PassageLengthBeats): readonly Passage[] {
  const { beats, durationSeconds } = lane;
  const out: Passage[] = [];
  for (let s = 0; s + lengthBeats < beats.length; s++) {
    const e = s + lengthBeats;
    const start = beats[s] as number;
    const end = beats[e] as number;
    if (!(start >= 0) || !(end <= durationSeconds) || !(end > start)) continue;
    out.push({ startBeat: s, endBeat: e, start, end, lengthBars: BARS_OF[lengthBeats] });
  }
  return out;
}

/** All 4- and 8-Bar Passages, plus 12-Bar Passages only when `blues` is true and at least one exists. */
export function allPassages(lane: BeatLane, blues: boolean): readonly Passage[] {
  const base = [...passagesOfLength(lane, 16), ...passagesOfLength(lane, 32)];
  if (!blues) return base;
  const twelve = passagesOfLength(lane, 48);
  return twelve.length > 0 ? [...base, ...twelve] : base;
}

/** Doubles or halves a tempo into 60..180 (Requirement 3.3). */
export function fold(bpm: number): number {
  return foldCounted(bpm).bpm;
}

function foldCounted(bpm: number): { bpm: number; folds: number } {
  if (!(bpm > 0) || !Number.isFinite(bpm)) return { bpm: MIN_PASSAGE_BPM, folds: 0 };
  let v = bpm;
  let folds = 0;
  while (v < MIN_PASSAGE_BPM) {
    v *= 2;
    folds++;
  }
  while (v > MAX_PASSAGE_BPM) {
    v /= 2;
    folds++;
  }
  return { bpm: v, folds };
}

/** 60 x beats / (end - start): the tempo at which the Passage's whole span is exactly its beats long. */
function spanTempo(passage: Passage): number {
  const span = passage.end - passage.start;
  return span > 0 ? (60 * (passage.endBeat - passage.startBeat)) / span : 0;
}

/** The Passage's own tempo (Span_Tempo): 60 x beats / (end - start), doubled or halved into 60..180 (Requirements 3.1, 3.3). */
export function passageTempo(_lane: BeatLane, passage: Passage): number {
  return foldCounted(spanTempo(passage)).bpm;
}

/** How many times `passageTempo` doubled or halved the raw Span_Tempo; 0 means it was not folded. */
export function tempoFold(_lane: BeatLane, passage: Passage): number {
  return foldCounted(spanTempo(passage)).folds;
}
/** The Passage's own tempo over the Session_Tempo. */
export function stretchRatio(passageTempoBpm: number, sessionTempo: number): number {
  return passageTempoBpm / sessionTempo;
}
