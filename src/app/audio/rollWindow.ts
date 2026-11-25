// The Melodic_Roll's opening window (the-program R23). Pure.
export const WINDOW_MIN = 24;
export const WINDOW_MAX = 108;
/** Window bases: C1 (24) to C7 (96); the top window, 96 to 107, also counts a note at 108. */
export const WINDOW_BASES: readonly number[] = [24, 36, 48, 60, 72, 84, 96];
export const BASS_EMPTY_BASE = 36; // C2
export const EMPTY_BASE = 60; // C4

export function baseOfPitch(pitch: number): number {
  const b = Math.floor(pitch / 12) * 12;
  return Math.min(96, Math.max(24, b));
}

/** The C-based octave that holds the most notes (the lower on a tie); C2 for a bass and C4 otherwise when empty. */
export function openWindow(notes: readonly { pitch: number }[], isBass: boolean): number {
  if (notes.length === 0) return isBass ? BASS_EMPTY_BASE : EMPTY_BASE;
  let best = WINDOW_BASES[0] as number;
  let bestCount = -1;
  for (const base of WINDOW_BASES) {
    const n = notes.filter((x) => baseOfPitch(x.pitch) === base).length;
    if (n > bestCount) {
      best = base;
      bestCount = n;
    }
  }
  return best;
}

/** Notes above and below a window starting at `base`, and the base of the nearest one each way. */
export function outsideWindow(notes: readonly { pitch: number }[], base: number): { above: number; below: number; upTo: number | null; downTo: number | null } {
  const top = base + 11;
  const up = notes.filter((n) => n.pitch > top).map((n) => n.pitch);
  const down = notes.filter((n) => n.pitch < base).map((n) => n.pitch);
  return {
    above: up.length,
    below: down.length,
    upTo: up.length === 0 ? null : baseOfPitch(Math.min(...up)),
    downTo: down.length === 0 ? null : baseOfPitch(Math.max(...down)),
  };
}
