// The needle: one HTMLAudioElement per Turntable that streams the original with
// the browser's own Range requests, then routes into the room's AudioContext.
// Engine file: the only place the Turntable touches the media element.
//
// Order in the click turn (usePlayer.drop), before any await:
//   dispatch, room.ensure(), needle.connect(), needle.play(at)
// Nothing here creates an AudioContext; `connect()` uses the one `room.ensure()` made.

import * as room from "./room.js";

export type NeedleEventName =
  | "canplay"
  | "playing"
  | "waiting"
  | "ended"
  | "error"
  | "timeupdate"
  | "pause";

export interface NeedleEvent {
  readonly type: NeedleEventName;
  /** Present on `error`: a short message for the failed state. */
  readonly message?: string;
}

export type NeedleListener = (event: NeedleEvent) => void;

export interface Needle {
  /** Create the element, set `preload = "auto"` and the absolute same-origin `src`. Creates no context. */
  arm(url: string): void;
  /** Route the element into the room with `createMediaElementSource`, once per element. */
  connect(ctx?: AudioContext): void;
  /** Start or resume from the current position. `at` is the click's `event.timeStamp` (dev readout). */
  play(at?: number): Promise<void>;
  /** Pause and keep `currentTime`. */
  pause(): void;
  /** Seconds into the current take. */
  readonly position: number;
  /** Whether the element is armed and not paused. */
  readonly playing: boolean;
  /** Switch take: set `src`, `load()`, position 0:00. Does not play. */
  setTake(url: string): void;
  /** Subscribe to an element event. Returns the unsubscribe function. */
  on(type: NeedleEventName, fn: NeedleListener): () => void;
  /** The element, for wavesurfer's `media` option. Null before `arm`. */
  readonly element: HTMLAudioElement | null;
  /** Pause, clear `src`, `load()`, disconnect and drop listeners. Safe to call twice. */
  dispose(): void;
}

/** A media element may have one source node for its whole life. */
const sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

const EVENTS: readonly NeedleEventName[] = [
  "canplay",
  "playing",
  "waiting",
  "ended",
  "error",
  "timeupdate",
  "pause",
];

type DevModule = typeof import("./clickToSound.js");

/** Dev builds only: Vite makes this branch dead in production, so the module is never emitted. */
function loadDev(): Promise<DevModule | null> {
  return import.meta.env.DEV ? import("./clickToSound.js") : Promise.resolve(null);
}

export function absoluteUrl(path: string): string {
  return new URL(path, globalThis.location?.href ?? "http://localhost/").href;
}

function errorMessage(el: HTMLMediaElement): string {
  const code = el.error?.code;
  switch (code) {
    case 2:
      return "The record could not be fetched.";
    case 3:
      return "The record could not be decoded.";
    case 4:
      return "The record could not be played.";
    default:
      return "The record stopped unexpectedly.";
  }
}

export function createNeedle(): Needle {
  let el: HTMLAudioElement | null = null;
  let disposed = false;
  let dev: DevModule | null = null;
  const listeners = new Map<NeedleEventName, Set<NeedleListener>>();
  const detach: Array<() => void> = [];

  const emit = (event: NeedleEvent): void => {
    const set = listeners.get(event.type);
    if (!set) return;
    for (const fn of [...set]) fn(event);
  };

  function setSrc(url: string): void {
    if (!el) return;
    el.src = absoluteUrl(url);
    el.load();
  }

  return {
    arm(url) {
      if (disposed) return;
      if (el) {
        setSrc(url);
        return;
      }
      const a = new Audio();
      a.preload = "auto";
      // No crossOrigin: the URL is same-origin, and createMediaElementSource needs no CORS there.
      el = a;
      for (const type of EVENTS) {
        const onEvent = (): void => {
          if (type === "playing") dev?.notePlaying();
          if (type === "error") emit({ type, message: errorMessage(a) });
          else emit({ type });
        };
        a.addEventListener(type, onEvent);
        detach.push(() => a.removeEventListener(type, onEvent));
      }
      setSrc(url);
      // Started at arm so the click never awaits it. Null in production.
      void loadDev().then((m) => {
        dev = m;
      });
    },

    connect(ctx) {
      if (!el) throw new Error("needle: connect() before arm()");
      const context = ctx ?? room.peek();
      if (!context) throw new Error("needle: connect() before room.ensure()");
      const existing = sources.get(el);
      if (existing) {
        if (existing.context !== context) {
          throw new Error("needle: the element is already routed into another context");
        }
        return;
      }
      const node = context.createMediaElementSource(el);
      node.connect(context.destination);
      sources.set(el, node);
    },

    async play(at) {
      if (!el) throw new Error("needle: play() before arm()");
      if (at !== undefined && dev) {
        dev.beginMeasure(at, room.peek());
        void room.resumed().then(() => dev?.noteRunning());
      }
      await el.play();
    },

    pause() {
      el?.pause();
    },

    get position() {
      return el?.currentTime ?? 0;
    },

    get playing() {
      return el !== null && !el.paused && !el.ended;
    },

    get element() {
      return el;
    },

    setTake(url) {
      if (disposed) return;
      if (!el) {
        this.arm(url);
        return;
      }
      setSrc(url);
    },

    on(type, fn) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
      return () => {
        set?.delete(fn);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      const a = el;
      for (const off of detach) off();
      detach.length = 0;
      listeners.clear();
      if (a) {
        a.pause();
        a.removeAttribute("src");
        a.load();
        // The WeakMap entry stays: the element can never be sourced again, and it is going away.
        try {
          sources.get(a)?.disconnect();
        } catch {
          // Already disconnected.
        }
      }
      el = null;
      dev = null;
    },
  };
}
