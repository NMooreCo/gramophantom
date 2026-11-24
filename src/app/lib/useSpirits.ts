import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { api } from "../api/index.js";
import type { RecordDetail } from "../api/index.js";
import { catalogNumberOnly } from "./text.js";

/** Published kinds the shop floor shows as spirits, in order: voice, band, then instruments. */
export function spiritKinds(stems: readonly { kind: string }[] | undefined): readonly string[] {
  const seen = new Set<string>();
  for (const s of stems ?? []) seen.add(s.kind);
  const instruments = [...seen].filter((k) => k.startsWith("instrument-") && k.length > "instrument-".length);
  return [...(seen.has("voice") ? ["voice"] : []), ...(seen.has("band") ? ["band"] : []), ...instruments];
}

export type SpiritEntry = readonly string[] | "failed";

export interface SpiritsSnapshot {
  readonly cache: ReadonlyMap<string, SpiritEntry>;
  /** Requests started or waiting since the queue was last idle. */
  readonly total: number;
  /** Of those, how many have finished (answered or failed). */
  readonly done: number;
  /** True while any request is waiting or in flight. */
  readonly outstanding: boolean;
}

export interface SpiritsStore {
  /** Queues a cleared record's detail request. Arriving records, cached, queued and in-flight ids are ignored. */
  enqueue(item: { id: string; status: string }): void;
  enqueueAll(items: readonly { id: string; status: string }[]): void;
  getSnapshot(): SpiritsSnapshot;
  subscribe(listener: () => void): () => void;
}

export interface SpiritsDeps {
  fetchRecord(id: string): Promise<Pick<RecordDetail, "stems">>;
  /** Concurrent requests allowed. Default 4. */
  limit?: number;
}

/** The queue and cache, with its dependencies passed in. The cache is the caller's map so it can live at module level. */
export function createSpiritsStore(deps: SpiritsDeps, cache: Map<string, SpiritEntry> = new Map()): SpiritsStore {
  const limit = deps.limit ?? 4;
  const listeners = new Set<() => void>();
  const waiting: string[] = [];
  const queued = new Set<string>();
  let inFlight = 0;
  let total = 0;
  let done = 0;
  let snapshot: SpiritsSnapshot = { cache, total, done, outstanding: false };

  const publish = (): void => {
    const outstanding = inFlight > 0 || waiting.length > 0;
    if (!outstanding) {
      total = 0;
      done = 0;
    }
    snapshot = { cache: new Map(cache), total, done, outstanding };
    listeners.forEach((l) => l());
  };

  const pump = (): void => {
    while (inFlight < limit && waiting.length > 0) {
      const id = waiting.shift() as string;
      inFlight += 1;
      let call: Promise<Pick<RecordDetail, "stems">>;
      try {
        call = deps.fetchRecord(id);
      } catch {
        call = Promise.reject(new Error("request failed"));
      }
      void call.then(
        (detail) => {
          cache.set(id, spiritKinds(detail.stems));
        },
        () => {
          cache.set(id, "failed");
        },
      ).then(() => {
        inFlight -= 1;
        done += 1;
        queued.delete(id);
        pump();
        publish();
      });
    }
  };

  const add = (item: { id: string; status: string }): boolean => {
    if (item.status !== "cleared" || cache.has(item.id) || queued.has(item.id)) return false;
    queued.add(item.id);
    waiting.push(item.id);
    total += 1;
    return true;
  };

  return {
    enqueue(item) {
      if (!add(item)) return;
      pump();
      publish();
    },
    enqueueAll(items) {
      let any = false;
      for (const it of items) any = add(it) || any;
      if (!any) return;
      pump();
      publish();
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The status line, or null when nothing is outstanding or no stem chip is pressed. */
export function spiritsStatusText(s: Pick<SpiritsSnapshot, "outstanding" | "total" | "done">, stemChipPressed: boolean): string | null {
  if (!s.outstanding || !stemChipPressed) return null;
  return `Checking the spirits, ${Math.min(s.done, s.total)} of ${s.total}`;
}

/** Published spirit kinds for a record, or undefined while unknown or failed (no badges, no stem chip lists it). */
export function spiritsFor(s: SpiritsSnapshot, id: string): readonly string[] | undefined {
  const e = s.cache.get(id);
  return e === undefined || e === "failed" ? undefined : e;
}

const spiritCache = new Map<string, SpiritEntry>();
/** Catalogue numbers (without the label company) seen in the same detail requests, for the drawn labels. */
const catalogNumbers = new Map<string, string | null>();
export const spirits: SpiritsStore = createSpiritsStore(
  {
    fetchRecord: async (id) => {
      const detail = await api.record(id);
      catalogNumbers.set(id, catalogNumberOnly(detail.sleeve.catalogNumber, detail.sleeve.label));
      return detail;
    },
  },
  spiritCache,
);

export interface UseSpirits {
  snapshot: SpiritsSnapshot;
  /** Published kinds by record id; absent when unknown or failed. */
  kindsOf(id: string): readonly string[] | undefined;
  /** Ref callback for a sleeve: enqueues the record once it is within 400 px of the viewport. */
  observe(item: { id: string; status: string }): (el: Element | null) => void;
  /** Call when a stem chip is pressed: enqueues every listed cleared record. */
  checkAll(items: readonly { id: string; status: string }[]): void;
  /** The record's catalogue number alone, once its detail has been read; otherwise undefined. */
  catalogOf?(id: string): string | null | undefined;
}

export function useSpirits(): UseSpirits {
  const snapshot = useSyncExternalStore(spirits.subscribe, spirits.getSnapshot, spirits.getSnapshot);
  const items = useRef(new Map<Element, { id: string; status: string }>());
  const observer = useRef<IntersectionObserver | null>(null);

  const getObserver = useCallback((): IntersectionObserver | null => {
    if (observer.current === null && typeof IntersectionObserver !== "undefined") {
      observer.current = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const item = items.current.get(e.target);
            if (item !== undefined) {
              spirits.enqueue(item);
              observer.current?.unobserve(e.target);
            }
          }
        },
        { rootMargin: "400px" },
      );
    }
    return observer.current;
  }, []);

  useEffect(
    () => () => {
      observer.current?.disconnect();
      observer.current = null;
      items.current.clear();
    },
    [],
  );

  const observe = useCallback(
    (item: { id: string; status: string }) => (el: Element | null) => {
      if (el === null || item.status !== "cleared") return;
      items.current.set(el, item);
      getObserver()?.observe(el);
    },
    [getObserver],
  );

  const checkAll = useCallback((list: readonly { id: string; status: string }[]) => spirits.enqueueAll(list), []);
  const kindsOf = useCallback((id: string) => spiritsFor(snapshot, id), [snapshot]);
  // The map is read on each render; the store's snapshot changes after every answered request, which re-renders the floor.
  const catalogOf = useCallback((id: string) => (snapshot.cache.has(id) ? catalogNumbers.get(id) : undefined), [snapshot]);
  return { snapshot, kindsOf, observe, checkAll, catalogOf };
}
