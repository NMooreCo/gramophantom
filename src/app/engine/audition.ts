// Audition: plays the eight-note audition phrase on one Patch through the Table_API (Requirement 20.14, 20.15).
// Nothing runs until playAudition is called, and it changes no Project state: the Patch sounds on a
// dedicated live part that is removed when the phrase ends or is stopped. Pitches follow the record's
// key through the engine (setRecordKey), so `keyCents` is only used to say whether the phrase is tuned.

import type { AuditionNote } from "../audio/auditionPhrase.js";
import type { Patch } from "../audio/patchSchema.js";
import type { LiveSynthPartConfig } from "./tableCore.js";
import type { NoteResult } from "./synthVoices.js";

/** The slice of the Table_API an audition uses. */
export interface AuditionTable {
  prime(): void;
  setSynthPart(partId: string, config: LiveSynthPartConfig | null): void;
  playSynthNote(partId: string, note: number, velocity: number, time?: number): NoteResult;
  releaseSynthNote(partId: string, note: number, time?: number): void;
}

/** Timers, injected so a test can drive them. */
export interface AuditionClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AuditionOptions {
  /** Session_Tempo in beats per minute; a step is a 16th note. Default 90. */
  tempo?: number;
  clock?: AuditionClock;
}

export type AuditionResult = { ok: true } | { ok: false; message: string };

export interface AuditionHandle {
  result: AuditionResult;
  stop(): void;
}

export const AUDITION_PART_ID = "audition";
export const PICK_A_PHRASE_FIRST = "Pick a phrase first";

const DEFAULT_TEMPO = 90;
const defaultClock: AuditionClock = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

let current: { stop(): void } | null = null;

/** Stops the audition that is playing, if any. */
export function stopAudition(): void {
  current?.stop();
}

export function playAudition(
  table: AuditionTable,
  patch: Patch,
  notes: readonly AuditionNote[],
  keyCents: number,
  options: AuditionOptions = {},
): AuditionHandle {
  void keyCents; // The engine tunes by the record key it already holds.
  stopAudition();

  const clock = options.clock ?? defaultClock;
  const tempo = options.tempo !== undefined && options.tempo > 0 ? options.tempo : DEFAULT_TEMPO;
  const stepMs = 60000 / tempo / 4;

  table.prime(); // called from the Audition press: the first moment a context may exist
  table.setSynthPart(AUDITION_PART_ID, { patch, volume: 1, mute: false });

  const timers: unknown[] = [];
  const sounding = new Set<number>();
  let over = false;

  const handle: AuditionHandle = {
    result: { ok: true },
    stop() {
      if (over) return;
      over = true;
      for (const t of timers) clock.clearTimeout(t);
      timers.length = 0;
      for (const n of sounding) table.releaseSynthNote(AUDITION_PART_ID, n);
      sounding.clear();
      table.setSynthPart(AUDITION_PART_ID, null);
      if (current === handle) current = null;
    },
  };

  const first = notes[0];
  if (first === undefined) {
    handle.stop();
    return handle;
  }

  // The first note starts now, so a Sampler with no Phrase_Selection is refused before anything is scheduled.
  const opened = table.playSynthNote(AUDITION_PART_ID, first.note, first.velocity);
  if (!opened.ok) {
    handle.stop();
    handle.result =
      opened.reason === "no-phrase"
        ? { ok: false, message: PICK_A_PHRASE_FIRST }
        : { ok: false, message: "The audio engine is not ready." };
    return handle;
  }

  current = handle;
  let lastEnd = 0;
  notes.forEach((n, i) => {
    const endMs = (n.startStep + n.steps) * stepMs;
    lastEnd = Math.max(lastEnd, endMs);
    if (i === 0) sounding.add(n.note);
    else {
      timers.push(
        clock.setTimeout(() => {
          if (over) return;
          if (table.playSynthNote(AUDITION_PART_ID, n.note, n.velocity).ok) sounding.add(n.note);
        }, n.startStep * stepMs),
      );
    }
    timers.push(
      clock.setTimeout(() => {
        if (over) return;
        table.releaseSynthNote(AUDITION_PART_ID, n.note);
        sounding.delete(n.note);
      }, endMs),
    );
  });
  timers.push(clock.setTimeout(() => handle.stop(), lastEnd + 1));
  return handle;
}
