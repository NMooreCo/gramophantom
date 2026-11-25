// The Project's borrowed records at run time (guest-spirits R8, R10): which are available, their record
// details (key, tempo, artist), and their decoded audio, loaded on demand through the Guest_Cache.
// Nothing here decides rights: a record is available only when the Worker says it is cleared today and
// still lists every spirit the Project uses.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api/index.js";
import type { RecordDetail, StemInfo } from "../../api/index.js";
import { guestShortTitle } from "../../audio/guestEntry.js";
import type { GuestEntry } from "../../audio/guestEntry.js";
import { usedGuestKinds } from "../../audio/guestEntry.js";
import type { PadBank } from "../../audio/padBank.js";
import { createGuestCache } from "../../engine/guestCache.js";
import type { GuestCache } from "../../engine/guestCache.js";
import { defaultDecode, pickSource } from "../../engine/stems.js";
import type { TableEngine } from "../../engine/tableCore.js";
import { say } from "../../components/Announcer.js";

export type GuestStatus = "checking" | "ok" | "unavailable";

export const GUEST_NOT_LOADED = "A borrowed spirit did not load";

/** The URL of a spirit to play in the room: mp3 when listed (smaller), else wav. */
export function guestUrl(detail: RecordDetail, kind: string): string | null {
  const sources = (detail.stems ?? [])
    .filter((s: StemInfo) => s.kind === kind && (s.format === "wav" || s.format === "mp3"))
    .map((s) => ({ format: s.format as "wav" | "mp3", url: s.url, bytes: s.bytes }));
  return pickSource(sources)?.url ?? null;
}

/** Cleared today, and every spirit the Project uses still came through. */
export function classifyGuest(detail: RecordDetail | null, entry: GuestEntry): GuestStatus {
  if (detail === null || detail.status !== "cleared") return "unavailable";
  const have = new Set((detail.stems ?? []).map((s) => s.kind));
  return entry.stems.every((k) => have.has(k)) ? "ok" : "unavailable";
}

export interface UseGuests {
  cache: GuestCache;
  statusOf(id: string): GuestStatus;
  detailOf(id: string): RecordDetail | undefined;
  /** True while the pad's spirit is still being fetched or decoded. */
  loadingOf(id: string, kind: string): boolean;
  /** Remember a detail the picker already fetched (so the hint shows at once). */
  remember(detail: RecordDetail): void;
  /** Loads what these banks borrow, once each. Safe to call often. */
  ensureFor(banks: readonly PadBank[]): void;
  /** "Check again" after a record could not be checked. */
  recheck(): void;
  unavailable: ReadonlySet<string>;
  /** Changes whenever a buffer lands, so the table redraws. */
  version: number;
}

interface Input {
  guests: readonly GuestEntry[];
  banks: readonly PadBank[];
  table: Pick<TableEngine, "setGuestSource">;
  ready: boolean;
}

export function useGuests({ guests, banks, table, ready }: Input): UseGuests {
  const cache = useMemo(
    () =>
      createGuestCache({
        fetchFile: (url, signal) => api.file(url, signal),
        decode: (data) => defaultDecode(data),
      }),
    [],
  );
  const [status, setStatus] = useState<ReadonlyMap<string, GuestStatus>>(new Map());
  const [details, setDetails] = useState<ReadonlyMap<string, RecordDetail>>(new Map());
  const [version, setVersion] = useState(0);
  const [round, setRound] = useState(0);
  const statusRef = useRef(status);
  statusRef.current = status;
  const detailsRef = useRef(details);
  detailsRef.current = details;
  const tableRef = useRef(table);
  tableRef.current = table;
  const asked = useRef(new Set<string>());
  const announced = useRef("");

  // The engine finds a borrowed spirit's audio here; an unavailable record is silent.
  useEffect(() => {
    if (!ready) return undefined;
    tableRef.current.setGuestSource((record, kind) => (statusRef.current.get(record) === "unavailable" ? null : cache.get(record, kind)));
    return () => tableRef.current.setGuestSource(null);
  }, [ready, cache]);

  // Closing the table releases the cache and aborts what is pending (R8.8).
  useEffect(() => () => cache.release(), [cache]);

  // On load, ask the Worker about each guest: record detail only, no audio (R10.4).
  useEffect(() => {
    const abort = new AbortController();
    const pending = new Set<string>();
    for (const g of guests) {
      if (asked.current.has(g.id)) continue;
      asked.current.add(g.id);
      pending.add(g.id);
      setStatus((m) => new Map(m).set(g.id, "checking"));
      api.record(g.id, abort.signal).then(
        (d) => {
          pending.delete(g.id);
          setDetails((m) => new Map(m).set(g.id, d));
          setStatus((m) => new Map(m).set(g.id, classifyGuest(d, g)));
          setVersion((v) => v + 1);
        },
        () => {
          if (abort.signal.aborted) return;
          pending.delete(g.id);
          // The Worker did not answer: unavailable for now; "Check again" asks once more.
          asked.current.delete(g.id);
          setStatus((m) => new Map(m).set(g.id, "unavailable"));
        },
      );
    }
    return () => {
      // A cancelled run (React re-runs effects in development) must let the next run ask again.
      abort.abort();
      for (const id of pending) asked.current.delete(id);
    };
  }, [guests, round]);

  // Say once which borrowed records are unavailable (R10.9).
  useEffect(() => {
    const bad = guests.filter((g) => status.get(g.id) === "unavailable");
    const pending = guests.some((g) => status.get(g.id) === "checking" || !status.has(g.id));
    if (pending || bad.length === 0) return;
    const text = `${bad.length} borrowed ${bad.length === 1 ? "record is" : "records are"} unavailable: ${bad.map((g) => guestShortTitle(g.title)).join(", ")}. Those pads are silent.`;
    if (announced.current === text) return;
    announced.current = text;
    say(text);
  }, [guests, status]);

  const ensureFor = useCallback(
    (list: readonly PadBank[]): void => {
      for (const g of guests) {
        if (statusRef.current.get(g.id) !== "ok") continue;
        const d = detailsRef.current.get(g.id);
        if (d === undefined) continue;
        for (const kind of usedGuestKinds(list, g.id)) {
          if (cache.get(g.id, kind) !== null || cache.pending(g.id, kind)) continue;
          const url = guestUrl(d, kind);
          if (url === null) {
            setStatus((m) => new Map(m).set(g.id, "unavailable"));
            continue;
          }
          void cache.load(g.id, kind, url).then((r) => {
            if (r.ok) setVersion((v) => v + 1);
            else if (r.reason !== "cancelled") {
              setStatus((m) => new Map(m).set(g.id, "unavailable"));
              say(GUEST_NOT_LOADED);
            }
          });
        }
      }
    },
    [guests, cache],
  );

  // A record the picker just chose is available by construction: the Worker listed and served it.
  const remember = useCallback((detail: RecordDetail): void => {
    asked.current.add(detail.id);
    setDetails((m) => new Map(m).set(detail.id, detail));
    setStatus((m) => new Map(m).set(detail.id, "ok"));
    setVersion((v) => v + 1);
  }, []);

  const unavailable = useMemo(() => new Set([...status].filter(([, s]) => s === "unavailable").map(([id]) => id)), [status]);

  return {
    cache,
    statusOf: (id) => status.get(id) ?? "checking",
    detailOf: (id) => details.get(id),
    loadingOf: (id, kind) => status.get(id) === "ok" && cache.get(id, kind) === null,
    remember,
    ensureFor,
    recheck: () => {
      asked.current.clear();
      announced.current = "";
      setRound((n) => n + 1);
    },
    unavailable,
    version,
  };
}
