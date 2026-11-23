// What is playing right now, shared by the shop floor previews, the turntable and the mini
// player. A small external store (works with React's useSyncExternalStore). Only one owner can
// hold it: claiming it stops the previous owner first.

export type NowPlayingOwner = "preview" | "turntable";

export interface NowPlayingState {
  owner: NowPlayingOwner | null;
  recordId: string | null;
  title: string;
  state: "playing" | "paused";
}

export interface NowPlayingHandlers {
  title?: string;
  toggle?: () => void;
  stop?: () => void;
}

const IDLE: NowPlayingState = { owner: null, recordId: null, title: "", state: "playing" };

let current: NowPlayingState = IDLE;
let handlers: NowPlayingHandlers = {};
const listeners = new Set<() => void>();

function set(next: NowPlayingState): void {
  current = next;
  for (const l of [...listeners]) l();
}

export const nowPlaying = {
  getState(): NowPlayingState {
    return current;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Takes the player. The previous owner, if it is a different one, is stopped first. */
  claim(owner: NowPlayingOwner, recordId: string, opts: NowPlayingHandlers = {}): void {
    const previous = handlers;
    const same = current.owner === owner && current.recordId === recordId;
    // Clear first, so a stop callback that releases itself cannot clear the new claim.
    handlers = {};
    if (current.owner !== null && !same) {
      try {
        previous.stop?.();
      } catch {
        // A failing owner must not block the new one.
      }
    }
    handlers = opts;
    set({ owner, recordId, title: opts.title ?? "", state: "playing" });
  },

  setState(owner: NowPlayingOwner, state: "playing" | "paused"): void {
    if (current.owner !== owner || current.state === state) return;
    set({ ...current, state });
  },

  /** Gives the player up. Does nothing if `owner` is not the current owner. Does not call stop. */
  release(owner: NowPlayingOwner): void {
    if (current.owner !== owner) return;
    handlers = {};
    set(IDLE);
  },

  /** The mini player's play and pause button. */
  toggle(): void {
    handlers.toggle?.();
  },

  /** Stops whoever is playing. */
  stop(): void {
    if (current.owner === null) return;
    const h = handlers;
    handlers = {};
    set(IDLE);
    h.stop?.();
  },
};
