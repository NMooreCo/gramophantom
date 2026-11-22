// Pure chop-pad logic: phrase check, 8 Slices, frame ranges, Pad_Keys, key action.
// No DOM or Web Audio use.

export interface PhraseSelection {
  start: number;
  end: number;
}
export interface Slice {
  index: number;
  key: PadKey;
  start: number;
  end: number;
}

export const PAD_KEYS = ["A", "S", "D", "F", "J", "K", "L", ";"] as const;
export type PadKey = (typeof PAD_KEYS)[number];

export const MIN_PHRASE_SECONDS = 0.08;
const PHRASE_TOLERANCE = 1e-9;
const SLICE_COUNT = 8;

export function validatePhrase(
  sel: PhraseSelection,
): { ok: true } | { ok: false; reason: "too-short" | "invalid" } {
  if (!Number.isFinite(sel.start) || !Number.isFinite(sel.end) || sel.start < 0 || sel.end < sel.start) {
    return { ok: false, reason: "invalid" };
  }
  if (sel.end - sel.start < MIN_PHRASE_SECONDS - PHRASE_TOLERANCE) {
    return { ok: false, reason: "too-short" };
  }
  return { ok: true };
}

export function sliceSelection(sel: PhraseSelection): Slice[] {
  const { start, end } = sel;
  const bound = (i: number): number => (i === SLICE_COUNT ? end : start + ((end - start) * i) / SLICE_COUNT);
  const slices: Slice[] = [];
  for (let i = 0; i < SLICE_COUNT; i++) {
    slices.push({ index: i, key: PAD_KEYS[i]!, start: bound(i), end: bound(i + 1) });
  }
  return slices;
}

/** Frame boundaries after stretching by `rate`; neighbours share a boundary because both use the same expression. */
export function frameRanges(
  slices: readonly Slice[],
  phraseStart: number,
  rate: number,
  sampleRate: number,
): { startFrame: number; endFrame: number }[] {
  const frame = (t: number): number => Math.round(((t - phraseStart) / rate) * sampleRate);
  return slices.map((s) => ({ startFrame: frame(s.start), endFrame: frame(s.end) }));
}

export type KeyAction = { type: "play"; pad: number } | { type: "ignore" };

export function padKeyAction(e: {
  key: string;
  repeat: boolean;
  typing: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}): KeyAction {
  if (e.repeat || e.typing || e.ctrl || e.alt || e.meta) return { type: "ignore" };
  const k = e.key.toUpperCase();
  const pad = (PAD_KEYS as readonly string[]).indexOf(k);
  return pad >= 0 ? { type: "play", pad } : { type: "ignore" };
}

const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "button",
  "range",
  "submit",
  "reset",
  "image",
  "file",
  "color",
]);

export function isTextEntry(t: { tagName: string; type?: string; isContentEditable?: boolean }): boolean {
  if (t.isContentEditable === true) return true;
  const tag = t.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUT_TYPES.has((t.type ?? "text").toLowerCase());
  return false;
}
