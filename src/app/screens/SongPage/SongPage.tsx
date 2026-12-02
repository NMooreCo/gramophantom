// The Song_Page (song-sharing 8): a shared song, opened from #/song/<id>, played read-only.
//
// It loads the song, parses it with parseProjectText against the Project's own record id, then loads the
// Host_Record and each Guest_Record. Any refusal or failure reads the same: "This song isn't available." with a
// link to the shop floor, naming no record and no reason. Nothing is written to storage until the visitor
// activates "Make your own from this": no store is made before then, and SongPageTable receives none.

import { useEffect, useRef, useState } from "react";
import { api as defaultApi } from "../../api/index.js";
import type { Api, RecordDetail } from "../../api/index.js";
import { addSong, barsOf } from "../../audio/shelf.js";
import { parseProjectText } from "../../audio/projectSchema.js";
import type { ProjectFile } from "../../audio/projectSchema.js";
import { say } from "../../components/Announcer.js";
import { RecordFrame } from "../../components/ScreenFrame.js";
import { FLOOR_HASH, recordHash, seanceHash } from "../../lib/route.js";
import { createLocalStore } from "../../lib/store.js";
import type { Store } from "../../lib/store.js";
import { playerCredit, webUrl } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { SongPageTable } from "./SongPageTable.js";
import "./songpage.css";

export const SONG_LOADING = "Fetching the song\u2026";
export const SONG_UNAVAILABLE = "This song isn't available.";
export const SONG_SHELF_FULL = "The shelf is full. Delete a song to make room.";
export const SONG_NOT_SAVED = "This browser would not save the song.";
/** The fixed neutral name of a song made from a shared one. */
export const SONG_NEUTRAL_NAME = "A song from the shop";

export interface LoadedSongPage {
  project: ProjectFile;
  host: RecordDetail;
  /** The Guest_Records, in the Project's order, without the host and without repeats. */
  guests: RecordDetail[];
}

/**
 * Loads a shared song and its records. Throws on any refusal, failure or Project that does not parse, so the
 * caller can say one thing for all of them.
 */
export async function loadSongPage(api: Pick<Api, "sharedSong" | "record">, id: string, signal?: AbortSignal): Promise<LoadedSongPage> {
  const shared = await api.sharedSong(id, signal);
  const wire = shared.project;
  const recordId = typeof wire === "object" && wire !== null ? (wire as { recordId?: unknown }).recordId : undefined;
  if (typeof recordId !== "string") throw new Error("unavailable");
  const parsed = parseProjectText(JSON.stringify(wire), recordId);
  if (!parsed.ok) throw new Error("unavailable");
  const project = parsed.project;
  const guestIds = [...new Set(project.guests.map((g) => g.id))].filter((g) => g !== project.recordId);
  const [host, ...guests] = await Promise.all([project.recordId, ...guestIds].map((rid) => api.record(rid, signal)));
  if (host === undefined) throw new Error("unavailable");
  for (const r of [host, ...guests]) if (r.status !== "cleared") throw new Error("unavailable");
  return { project, host, guests };
}

export type MakeOwnOutcome = { ok: true; hostId: string; songId: string } | { ok: false; message: string };

/**
 * "Make your own from this": adds the Project as a new song of the Host_Record through the shelf store and makes it
 * the Active_Song (addSong does that). Adds nothing when the shelf is full or the store cannot write.
 */
export function makeYourOwn(store: Store, project: ProjectFile, now: number): MakeOwnOutcome {
  const hostId = project.recordId;
  const { shelf } = store.loadShelf(hostId);
  const added = addSong(shelf, { name: SONG_NEUTRAL_NAME, take: null, form: null, bars: barsOf(project.song), editedAt: now });
  if (!added.ok) return { ok: false, message: SONG_SHELF_FULL };
  if (store.createSong(added.shelf, added.id, project) === "failed") return { ok: false, message: SONG_NOT_SAVED };
  return { ok: true, hostId, songId: added.id };
}

export type SongPageView =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; page: LoadedSongPage };

export interface SongPageViewProps {
  view: SongPageView;
  /** The status line under the button: the refusal text, or nothing. */
  note?: string;
  onMakeOwn?: () => void;
}

function Credit({ record }: { record: RecordDetail }) {
  const href = webUrl(record.archiveCredit.url);
  return (
    <p className="sp-credit">
      Audio: {href === null ? record.archiveCredit.text : <a href={href}>{record.archiveCredit.text}</a>}.
    </p>
  );
}

/** The screen as a pure function of its props, so it can be rendered statically. */
export function SongPageScreen({ view, note = "", onMakeOwn = () => undefined }: SongPageViewProps) {
  if (view.kind === "loading") {
    return (
      <RecordFrame>
        <p className="shop-note sp-wait">{SONG_LOADING}</p>
      </RecordFrame>
    );
  }
  if (view.kind === "unavailable") {
    return (
      <RecordFrame>
        <div className="sp-page">
          <h1 className="sp-heading" tabIndex={-1}>
            {SONG_UNAVAILABLE}
          </h1>
          <a className="btn btn-ghost sp-link" href={FLOOR_HASH}>
            Back to the shop floor
          </a>
        </div>
      </RecordFrame>
    );
  }
  const { project, host, guests } = view.page;
  const players = host.sleeve.personnel.map(playerCredit).filter((s) => s !== "");
  const credits = [host.sleeve.performers, ...players].filter((s) => s.trim() !== "").join(" \u00b7 ");
  return (
    <RecordFrame>
      <article className="sp-page" aria-labelledby="sp-heading">
        <h1 className="sp-heading" id="sp-heading" tabIndex={-1}>
          A song from {host.title}
        </h1>
        <p className="sp-credits">
          {credits}
          {host.year > 0 ? ` \u00b7 ${host.year}` : ""}
        </p>
        <Credit record={host} />
        <SongPageTable project={project} record={host}>
          <ul className="sp-why-list">
            {[host, ...guests].map((r) => (
              <li key={r.id}>
                <a className="btn btn-ghost sp-link" href={recordHash(r.id)}>
                  Why it&rsquo;s free<span className="sr-only"> for {r.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </SongPageTable>
        <div className="sp-own">
          <button type="button" className="btn btn-brass sp-make" onClick={onMakeOwn}>
            Make your own from this
          </button>
          <p className="sp-own-note">{note}</p>
        </div>
        <p className="sp-law">Our reading of US law, not legal advice.</p>
      </article>
    </RecordFrame>
  );
}

export interface SongPageProps {
  id: string;
  api?: Pick<Api, "sharedSong" | "record">;
  /** Made on demand when absent, and only when the button is activated. */
  store?: Store;
  now?: () => number;
  navigate?: (hash: string) => void;
}

export function SongPage({ id, api = defaultApi, store, now = Date.now, navigate = (h) => void (window.location.hash = h) }: SongPageProps) {
  const { result } = useLoad((signal) => loadSongPage(api, id, signal), true);
  const [note, setNote] = useState("");
  const told = useRef("");

  const view: SongPageView =
    result.state === "ready" ? { kind: "ready", page: result.value } : result.state === "error" ? { kind: "unavailable" } : { kind: "loading" };

  // Statuses are text in the Live_Region.
  const status = view.kind === "loading" ? SONG_LOADING : view.kind === "unavailable" ? SONG_UNAVAILABLE : "";
  useEffect(() => {
    if (status !== "" && told.current !== status) {
      told.current = status;
      say(status);
    }
  }, [status]);

  const onMakeOwn = (): void => {
    if (result.state !== "ready") return;
    const out = makeYourOwn(store ?? createLocalStore(), result.value.project, now());
    if (!out.ok) {
      setNote(out.message);
      say(out.message);
      return;
    }
    setNote("");
    navigate(seanceHash(out.hostId));
  };

  return <SongPageScreen view={view} note={note} onMakeOwn={onMakeOwn} />;
}
/** Identifies the song page's chunk, as the other screens do. */
SongPage.chunkMarker = "__GRAMOPHANTOM_SONGPAGE_CHUNK__";
