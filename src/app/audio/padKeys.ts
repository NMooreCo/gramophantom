// The 16 Pad_Keys and the bank keys (the-program R2.1 to R2.7). Pure.
// Digits are read by `code` (Shift+1 gives "!" as `key`), letters by `key`, so the printed labels
// stay true on every layout. chop.ts keeps its own 8-key map for the Sampler's phrase pads.

export interface PadKeyEntry {
  pad: number; // 0..15
  label: string;
}

export const PAD_KEY_LABELS = ["1", "2", "3", "4", "5", "6", "7", "8", "A", "S", "D", "F", "J", "K", "L", ";"] as const;
export const PAD_KEY_MAP: readonly PadKeyEntry[] = PAD_KEY_LABELS.map((label, pad) => ({ pad, label }));

export type PadKeyAction =
  | { type: "play"; pad: number }
  | { type: "bank"; position: number }
  | { type: "ignore" };

export interface PadKeyEvent {
  key: string;
  code: string;
  shiftKey: boolean;
  repeat: boolean;
  typing: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  /** Focus is inside the Pad_Step_Row: its digits pick a Pad for the Step instead. */
  inStepRow: boolean;
}

function digitOf(code: string): number | null {
  const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
  return m === null ? null : Number(m[1]);
}

export function padKeyAction16(e: PadKeyEvent): PadKeyAction {
  if (e.repeat || e.typing || e.ctrl || e.alt || e.meta) return { type: "ignore" };
  const d = digitOf(e.code);
  if (d !== null) {
    if (e.shiftKey) return { type: "bank", position: d - 1 };
    if (e.inStepRow) return { type: "ignore" };
    return { type: "play", pad: d - 1 };
  }
  if (e.shiftKey) return { type: "ignore" };
  const k = e.key.toUpperCase();
  const at = PAD_KEY_LABELS.indexOf(k as (typeof PAD_KEY_LABELS)[number], 8);
  return at >= 8 ? { type: "play", pad: at } : { type: "ignore" };
}

export function padKeyLabel(pad: number): string {
  return PAD_KEY_LABELS[pad] ?? "?";
}
