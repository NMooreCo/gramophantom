// The Guest_Cache (guest-spirits R8): decoded audio of borrowed spirits, one entry per record and kind.
// The only code that fetches and decodes a Guest_Spirit. Part of the lazy guest chunk.
// A request for a key already in flight is shared; a failure is never kept.

export type GuestLoadResult =
  | { ok: true; buffer: AudioBuffer }
  | { ok: false; reason: "refused" | "failed" | "cancelled" };

export interface GuestCacheDeps {
  /** The existing gated audio endpoint, through the api client. Rejects with an error carrying `status` when refused. */
  fetchFile(url: string, signal: AbortSignal): Promise<Blob>;
  decode(data: ArrayBuffer): Promise<AudioBuffer>;
}

export interface GuestCache {
  load(recordId: string, kind: string, url: string, signal?: AbortSignal): Promise<GuestLoadResult>;
  get(recordId: string, kind: string): AudioBuffer | null;
  /** True while a request for the key is in flight. */
  pending(recordId: string, kind: string): boolean;
  /** Aborts every pending request and drops every buffer (R8.8). */
  release(): void;
}

export function guestKey(recordId: string, kind: string): string {
  return `${recordId}\u0000${kind}`;
}

/** Only the same-origin gated audio path is ever requested (R8.2). */
export function isGuestAudioUrl(url: string): boolean {
  return url.startsWith("/audio/") && !url.startsWith("//");
}

interface Flight {
  promise: Promise<GuestLoadResult>;
  controller: AbortController;
  waiters: number;
}

function statusOf(e: unknown): number | null {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : null;
}

export function createGuestCache(deps: GuestCacheDeps): GuestCache {
  const settled = new Map<string, AudioBuffer>();
  const flights = new Map<string, Flight>();
  let epoch = 0;

  function start(key: string, url: string): Flight {
    const controller = new AbortController();
    const myEpoch = epoch;
    const promise = (async (): Promise<GuestLoadResult> => {
      try {
        const blob = await deps.fetchFile(url, controller.signal);
        if (controller.signal.aborted || myEpoch !== epoch) return { ok: false, reason: "cancelled" };
        const buffer = await deps.decode(await blob.arrayBuffer());
        if (controller.signal.aborted || myEpoch !== epoch) return { ok: false, reason: "cancelled" };
        settled.set(key, buffer);
        return { ok: true, buffer };
      } catch (e) {
        if (controller.signal.aborted || myEpoch !== epoch) return { ok: false, reason: "cancelled" };
        const status = statusOf(e);
        return { ok: false, reason: status === 403 || status === 404 ? "refused" : "failed" };
      } finally {
        if (flights.get(key)?.controller === controller) flights.delete(key);
      }
    })();
    return { promise, controller, waiters: 0 };
  }

  return {
    async load(recordId, kind, url, signal) {
      const key = guestKey(recordId, kind);
      const have = settled.get(key);
      if (have !== undefined) return { ok: true, buffer: have };
      if (!isGuestAudioUrl(url)) return { ok: false, reason: "refused" };
      if (signal?.aborted === true) return { ok: false, reason: "cancelled" };
      let flight = flights.get(key);
      if (flight === undefined) {
        flight = start(key, url);
        flights.set(key, flight);
      }
      const f = flight;
      f.waiters += 1;
      let onAbort: (() => void) | null = null;
      const cancelled = new Promise<GuestLoadResult>((resolve) => {
        onAbort = () => {
          f.waiters -= 1;
          if (f.waiters <= 0) f.controller.abort();
          resolve({ ok: false, reason: "cancelled" });
        };
        signal?.addEventListener("abort", onAbort, { once: true });
      });
      try {
        return await Promise.race([f.promise, cancelled]);
      } finally {
        if (onAbort !== null) signal?.removeEventListener("abort", onAbort);
      }
    },
    get(recordId, kind) {
      return settled.get(guestKey(recordId, kind)) ?? null;
    },
    pending(recordId, kind) {
      return flights.has(guestKey(recordId, kind));
    },
    release() {
      epoch += 1;
      for (const f of flights.values()) f.controller.abort();
      flights.clear();
      settled.clear();
    },
  };
}
