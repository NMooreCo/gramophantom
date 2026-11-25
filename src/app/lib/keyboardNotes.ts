// Computer-keyboard piano for Live_Play. Pure: no DOM access, no clock, no Web Audio.
//
// Keys are matched on KeyboardEvent.code (the physical key), so the mapping is the
// same on every layout. LOWER_LETTERS and UPPER_LETTERS give the letters to draw
// on the visible keys (the US-layout legend, as the spec names them).
import { scaleRows } from "../audio/scale.js";
import type { RecordKey } from "../audio/recordKey.js";

export type KeyboardSnapMode = "scale" | "chromatic";

/** Lower row, left to right: Z X C V B N M , . / */
export const LOWER_ROW_CODES: readonly string[] = [
  "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash",
];
/** Upper row, left to right: Q W E R T Y U I O P */
export const UPPER_ROW_CODES: readonly string[] = [
  "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP",
];
/** Visible letters, in the same order as the codes above. */
export const LOWER_ROW_LETTERS: readonly string[] = ["Z", "X", "C", "V", "B", "N", "M", ",", ".", "/"];
export const UPPER_ROW_LETTERS: readonly string[] = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];

/** Pad_Keys belong to the Pads and never play a synth note. */
export const PAD_KEY_CODES: readonly string[] = [
  "KeyA", "KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL", "Semicolon",
];

/** The visible letter for a key code, or null when the key is not a piano key. */
export function letterForCode(code: string): string | null {
  const lo = LOWER_ROW_CODES.indexOf(code);
  if (lo >= 0) return LOWER_ROW_LETTERS[lo] ?? null;
  const up = UPPER_ROW_CODES.indexOf(code);
  if (up >= 0) return UPPER_ROW_LETTERS[up] ?? null;
  return null;
}

export const MIN_KEY_NOTE = 24;
export const MAX_KEY_NOTE = 108;

const clamp = (n: number): number => Math.min(MAX_KEY_NOTE, Math.max(MIN_KEY_NOTE, n));

export interface NoteForKeyOptions {
  /** MIDI note of the lower row's first key. */
  baseNote: number;
  key: RecordKey | null;
  snapMode: KeyboardSnapMode;
}

/**
 * The MIDI note (24..108) for a key code, or null for a key that plays nothing.
 *
 * Scale mode with a Record_Key: the lower row steps through successive scale degrees
 * starting at the first scale note at or above baseNote; the upper row starts one
 * octave (seven degrees) higher. Otherwise (chromatic, or no key): successive
 * semitones from baseNote, the upper row twelve higher.
 */
export function noteForKey(code: string, opts: NoteForKeyOptions): number | null {
  let index = LOWER_ROW_CODES.indexOf(code);
  let upper = false;
  if (index < 0) {
    index = UPPER_ROW_CODES.indexOf(code);
    upper = true;
  }
  if (index < 0) return null; // Pad_Keys and every other key
  const base = Number.isFinite(opts.baseNote) ? Math.round(opts.baseNote) : MIN_KEY_NOTE;

  if (opts.snapMode === "scale" && opts.key) {
    const rows = scaleRows(opts.key);
    let start = rows.findIndex((n) => n >= base);
    if (start < 0) start = rows.length - 1;
    // Stay on the scale at the top of the range: the highest scale note at or below the maximum
    // (clamping alone could give a note off the scale, for example 108 in D major).
    const inRange = rows.filter((n) => n <= MAX_KEY_NOTE);
    const at = Math.min(inRange.length - 1, start + (upper ? 7 : 0) + index);
    return clamp(inRange[at] as number);
  }
  return clamp(base + (upper ? 12 : 0) + index);
}

export interface KeyEventLike {
  repeat: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  /** Tag name of the event target, any case; null or undefined when none. */
  targetTag?: string | null;
  /** The `type` of the target when it is an input. */
  targetType?: string | null;
}

const TEXT_INPUT_TYPES: readonly string[] = [
  "", "text", "number", "search", "email", "url", "tel", "password",
];

/**
 * True when a key event must not play a note: auto-repeat, Ctrl/Alt/Meta held, or the
 * target is a text field, number field, textarea or select.
 */
export function shouldIgnore(event: KeyEventLike): boolean {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return true;
  const tag = (event.targetTag ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    return TEXT_INPUT_TYPES.includes((event.targetType ?? "").toLowerCase());
  }
  return false;
}
