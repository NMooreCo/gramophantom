// The shop floor preview: the first 15 seconds of a record's original transfer.
// Built on the needle. Nothing here runs at import time, and no AudioContext exists
// until the first press (`room.ensure()` is called inside the press, in the click turn).
//
// Every dependency is an argument with a default, so tests pass fakes.

import { nowPlaying as defaultNowPlaying } from "../lib/nowPlaying.js";
import { createNeedle, type Needle } from "./needle.js";
import * as defaultRoom from "./room.js";

/** Played seconds after which a preview stops. */
export const PREVIEW_LIMIT_SECONDS = 15;
/** What the sleeve shows in its status line when a preview fails. */
export const PREVIEW_FAILURE_MESSAGE = "The preview could not be played.";

export interface PreviewDeps {
  createNeedle: () => Needle;
  ensure: () => unknown;
  nowPlaying: Pick<typeof defaultNowPlaying, "claim" | "release" | "setState" | "getState">;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface PressOptions {
  title: string;
  /** Called once with the message to show ("The preview could not be played.") when a preview fails. */
  onFailure?: (message: string) => void;
}

export type PressResult = { ok: true } | { ok: false; message: string };

export interface Preview {
  /**
   * Press Preview on a record. Call it synchronously in the click handler. A press on the record
   * that is already previewing pauses or resumes it. Resolves when playback has started or failed.
   */
  press(id: string, opts: PressOptions): Promise<PressResult>;
  /** Stop the current preview, if any. */
  stop(): void;
  /** The id being previewed, or null. */
  readonly activeId: string | null;
}

const defaults: PreviewDeps = {
  createNeedle,
  ensure: () => defaultRoom.ensure(),
  nowPlaying: defaultNowPlaying,
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

interface Session {
  id: string;
  needle: Needle;
  timer: unknown;
  offs: Array<() => void>;
  done: boolean;
}

export function createPreview(overrides: Partial<PreviewDeps> = {}): Preview {
  const deps: PreviewDeps = { ...defaults, ...overrides };
  let session: Session | null = null;

  function end(s: Session): boolean {
    if (s.done) return false;
    s.done = true;
    if (s.timer !== null) deps.clearTimeout(s.timer);
    s.timer = null;
    for (const off of s.offs) off();
    s.offs.length = 0;
    try {
      s.needle.dispose();
    } catch {
      // The element is going away either way.
    }
    if (session === s) session = null;
    return true;
  }

  /** Ends the session and gives the player up if this session still holds it. */
  function finish(s: Session): void {
    if (!end(s)) return;
    const now = deps.nowPlaying.getState();
    if (now.owner === "preview" && now.recordId === s.id) deps.nowPlaying.release("preview");
  }

  function fail(s: Session, opts: PressOptions): PressResult {
    const wasLive = !s.done;
    finish(s);
    if (wasLive) opts.onFailure?.(PREVIEW_FAILURE_MESSAGE);
    return { ok: false, message: PREVIEW_FAILURE_MESSAGE };
  }

  function overLimit(s: Session): boolean {
    return s.needle.position >= PREVIEW_LIMIT_SECONDS;
  }

  function armTimer(s: Session): void {
    if (s.timer !== null) deps.clearTimeout(s.timer);
    const remaining = Math.max(0, PREVIEW_LIMIT_SECONDS - s.needle.position);
    s.timer = deps.setTimeout(() => {
      s.timer = null;
      if (s.done) return;
      if (overLimit(s)) finish(s);
      else if (s.needle.playing) armTimer(s); // fired early: wait out the rest
    }, Math.ceil(remaining * 1000));
  }

  function toggle(s: Session): void {
    if (s.done) return;
    if (s.needle.playing) s.needle.pause();
    else void s.needle.play().catch(() => undefined);
  }

  return {
    get activeId() {
      return session?.id ?? null;
    },

    stop() {
      if (session) finish(session);
    },

    press(id, opts) {
      if (session && session.id === id) {
        toggle(session);
        return Promise.resolve({ ok: true });
      }

      // Everything up to needle.play() runs in the click turn, before any await.
      let s: Session | null = null;
      try {
        const needle = deps.createNeedle();
        s = { id, needle, timer: null, offs: [], done: false };
        const mine = s;
        // Claiming stops any other owner (including a previous preview of another record).
        deps.nowPlaying.claim("preview", id, {
          title: opts.title,
          toggle: () => toggle(mine),
          stop: () => {
            end(mine);
          },
        });
        session = mine;
        deps.ensure();
        needle.arm(`/audio/${encodeURIComponent(id)}/original`);
        needle.connect();
        mine.offs.push(
          needle.on("playing", () => {
            if (mine.done) return;
            deps.nowPlaying.setState("preview", "playing");
            armTimer(mine);
          }),
          needle.on("timeupdate", () => {
            if (!mine.done && overLimit(mine)) finish(mine);
          }),
          needle.on("pause", () => {
            if (mine.done) return;
            if (mine.timer !== null) deps.clearTimeout(mine.timer);
            mine.timer = null;
            deps.nowPlaying.setState("preview", "paused");
          }),
          needle.on("ended", () => finish(mine)),
          needle.on("error", () => {
            fail(mine, opts);
          }),
        );
        const started = needle.play();
        return started.then(
          () => ({ ok: true }) as PressResult,
          () => {
            // A pause or stop during load rejects play(); that is not a failure.
            if (mine.done) return { ok: true } as PressResult;
            return fail(mine, opts);
          },
        );
      } catch {
        if (s) return Promise.resolve(fail(s, opts));
        opts.onFailure?.(PREVIEW_FAILURE_MESSAGE);
        return Promise.resolve({ ok: false, message: PREVIEW_FAILURE_MESSAGE });
      }
    },
  };
}

/** The page's one preview controller. */
export const preview: Preview = createPreview();
