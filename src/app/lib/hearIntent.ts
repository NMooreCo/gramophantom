// Hear_It_Built's one-shot message from the Shop_Floor to the next screen (first-visit R1.11).
// A module variable: it never reaches the URL or storage, so a reload, Back or a shared link carries nothing.
export type HearKind = "play" | "no-stems";
export interface HearIntent {
  readonly id: string;
  readonly kind: HearKind;
}

let pending: HearIntent | null = null;

export function setHearIntent(id: string, kind: HearKind): void {
  pending = { id, kind };
}

/** Returns the intent for `id` once. Always clears, so a stale intent never replays on another record. */
export function takeHearIntent(id: string): HearIntent | null {
  const found = pending !== null && pending.id === id ? pending : null;
  pending = null;
  return found;
}