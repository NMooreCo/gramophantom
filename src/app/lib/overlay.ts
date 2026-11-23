// Which control opened the export sheet, so closing the sheet can return focus to it.
// A tiny module-level store: no DOM access beyond holding the element it is given.

export interface Opener {
  /** The element to return focus to. May be gone by the time the sheet closes. */
  element: { isConnected: boolean; focus: () => void } | null;
  /** The record the sheet was opened for. */
  id: string;
}

let current: Opener | null = null;

/** Records the control that opened the sheet. */
export function setOpener(opener: Opener | null): void {
  current = opener;
}

/** The control that opened the sheet, or null when none was recorded. */
export function getOpener(): Opener | null {
  return current;
}

/** Forgets the recorded opener. */
export function clearOpener(): void {
  current = null;
}
