// The room: the one native AudioContext for the whole page.
// Nothing here runs at import time. The context is created by `ensure()`,
// which must be called inside a user gesture (the needle drop, Play or a pad),
// so that no context is running before the user asks for sound.

let context: AudioContext | null = null;
let lastResume: Promise<void> = Promise.resolve();

/**
 * Create the context on the first call, then call `resume()` on every call.
 * Call this synchronously in the click turn, before any `await`.
 */
export function ensure(): AudioContext {
  if (context === null || context.state === "closed") {
    context = new AudioContext({ sampleRate: 44100, latencyHint: "interactive" });
  }
  if (context.state !== "running") {
    // resume() rejects only if the context is closed; the play() that follows reports real failures.
    lastResume = context.resume().catch(() => undefined);
  } else {
    lastResume = Promise.resolve();
  }
  return context;
}

let seanceOpen = false;

/** The séance table sets this while it is mounted; the Turntable leaves the room running then. */
export function setSeanceOpen(open: boolean): void {
  seanceOpen = open;
}

export function isSeanceOpen(): boolean {
  return seanceOpen;
}

/** The context if `ensure()` has created one, else null. Never creates one. */
export function peek(): AudioContext | null {
  return context;
}

/** Resolves when the most recent `ensure()` resume call has settled. */
export function resumed(): Promise<void> {
  return lastResume;
}

/**
 * Suspend the context. The caller (the Turntable on unmount) calls this only
 * when the séance table is not open. A no-op when no context exists.
 */
export async function suspend(): Promise<void> {
  if (context !== null && context.state === "running") {
    try {
      await context.suspend();
    } catch {
      // A closed context cannot be suspended; nothing to do.
    }
  }
}
