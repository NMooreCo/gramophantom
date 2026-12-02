import { useEffect, useState } from "react";
import { api as realApi } from "../../api/index.js";
import type { Api, RecordDetail } from "../../api/index.js";
import { Sleeve } from "../../components/Sleeve.js";
import { FEATURED_SONG_IDS } from "../../lib/featuredSongs.js";
import { songHash } from "../../lib/route.js";
import "./listening-room.css";

// The Listening_Room: songs people made in the shop that Nick features. Each entry is a sleeve of its
// Host_Record and a link to the Song_Page. It shows nothing at all until at least one song and its
// record have loaded; a refused or failed id is skipped silently. This file does not read the project
// (no sharedProject or projectSchema), to keep the shop-floor bundle light.

export type ListeningPhase = "loading" | "ready" | "none";

export interface ListeningEntry {
  id: string;
  host: RecordDetail;
}

export interface ListeningRoomProps {
  ids?: readonly string[];
  api?: Pick<Api, "sharedSong" | "record">;
  /** Reports the phase, so the shop floor can leave out the whole section on `none`. */
  onPhase?: (phase: ListeningPhase) => void;
}

/** The Host_Record id of an unvalidated wire project, or null when it is missing or not a usable string. */
export function hostIdOf(project: unknown): string | null {
  if (typeof project !== "object" || project === null) return null;
  const id = (project as Record<string, unknown>)["recordId"];
  return typeof id === "string" && id.trim() !== "" ? id : null;
}

/** Loads the featured entries in list order. Keeps only those whose song and cleared record both load. */
export async function loadEntries(
  ids: readonly string[],
  api: Pick<Api, "sharedSong" | "record">,
  signal?: AbortSignal,
): Promise<ListeningEntry[]> {
  const settled = await Promise.all(
    ids.map(async (id): Promise<ListeningEntry | null> => {
      try {
        const song = await api.sharedSong(id, signal);
        const hostId = hostIdOf(song.project);
        if (hostId === null) return null;
        const host = await api.record(hostId, signal);
        return host.status === "cleared" ? { id, host } : null;
      } catch {
        return null;
      }
    }),
  );
  return settled.filter((e): e is ListeningEntry => e !== null);
}

export function ListeningRoom({ ids = FEATURED_SONG_IDS, api = realApi, onPhase }: ListeningRoomProps) {
  const [state, setState] = useState<{ phase: ListeningPhase; entries: ListeningEntry[] }>(() => ({
    phase: ids.length === 0 ? "none" : "loading",
    entries: [],
  }));

  useEffect(() => {
    if (ids.length === 0) {
      setState({ phase: "none", entries: [] });
      return;
    }
    const ctl = new AbortController();
    void loadEntries(ids, api, ctl.signal).then((entries) => {
      if (!ctl.signal.aborted) setState({ phase: entries.length > 0 ? "ready" : "none", entries });
    });
    return () => ctl.abort();
  }, [ids, api]);

  useEffect(() => {
    onPhase?.(state.phase);
  }, [state.phase, onPhase]);

  return <ListeningRoomView phase={state.phase} entries={state.entries} />;
}

export function ListeningRoomView({ phase, entries }: { phase: ListeningPhase; entries: readonly ListeningEntry[] }) {
  if (phase !== "ready" || entries.length === 0) return null;
  return (
    <section className="listening-room" aria-labelledby="listening-room-heading">
      <h2 id="listening-room-heading" className="listening-heading">
        The listening room
      </h2>
      <ul className="listening-list">
        {entries.map(({ id, host }) => (
          <li key={id} className="listening-item">
            <div className="listening-sleeve">
              <Sleeve record={host} crate={host.sleeve.crate} catalogNumber={host.sleeve.catalogNumber} />
            </div>
            <a className="listening-link" href={songHash(id)}>
              Made in the shop from {host.title}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
