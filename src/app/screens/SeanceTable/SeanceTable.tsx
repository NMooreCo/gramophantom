import { useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { recordHash } from "../../lib/route.js";
import type { Ribbon, TrackStatus } from "../../lib/seance.js";
import { EMPTY_MIX, PREVIEW_RIBBONS, toggleMute, toggleSolo, tracksOf } from "../../lib/seance.js";
import { useLoad } from "../../lib/useLoad.js";
import { Desk } from "./Desk.js";
import { Lamp } from "./Lamp.js";
import { RibbonList, TRACK_DRAG_TYPE } from "./Ribbons.js";
import { useTable } from "./useTable.js";
import "../Turntable/turntable.css";
import "./seance.css";

// The séance table: a round table under one hanging lamp. Summon on the turntable brings you here.
// The record's stems rise out of it as ribbons, each with solo, mute and lock. The desk below holds
// the step grid, the pads, the phrase card, the tempo and the offering link.

export const NOT_ON_TABLE = "That record is not on the table.";

/** What the screen shows before there is a record to put on the table. */
export type SeanceView =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; record: RecordDetail };

type Fetched = { kind: "record"; record: RecordDetail } | { kind: "missing" };

async function fetchRecord(id: string, signal: AbortSignal): Promise<Fetched> {
  try {
    const record = await api.record(id, signal);
    // Only a cleared record goes on the table. An arriving one is treated like an unknown one.
    return record.status === "cleared" ? { kind: "record", record } : { kind: "missing" };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { kind: "missing" };
    throw e;
  }
}

export function SeanceTable({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => fetchRecord(id, signal), true);
  let view: SeanceView;
  if (result.state === "ready") {
    view = result.value.kind === "missing" ? { kind: "missing" } : { kind: "ready", record: result.value.record };
  } else if (result.state === "error") {
    view = { kind: "error" };
  } else {
    view = { kind: "loading" };
  }
  return (
    <SeanceFrame
      view={view}
      backTo={recordHash(id)}
      onRetry={load}
      table={(record) => (
        <Table
          record={record}
          preview={
            import.meta.env.DEV
              ? { button: "Development preview: raise placeholder spirits", ribbons: PREVIEW_RIBBONS }
              : undefined
          }
        />
      )}
    />
  );
}

/** The screen's frame. Presentational, so it can be rendered statically. */
export function SeanceFrame({
  view,
  backTo,
  onRetry,
  table,
}: {
  view: SeanceView;
  backTo: string;
  onRetry: () => void;
  table: (record: RecordDetail) => ReactNode;
}) {
  return (
    <div className="shop seance">
      <Dust />
      <header className="tt-bar">
        <a className="back-link" href={backTo}>
          <span aria-hidden="true">&larr; </span>Back to the turntable
        </a>
      </header>
      <main className="tt-main">
        {view.kind === "loading" ? (
          <p className="shop-note" role="status">
            Lighting the lamp…
          </p>
        ) : null}
        {view.kind === "missing" ? (
          <p className="shop-note" role="alert">
            {NOT_ON_TABLE}
          </p>
        ) : null}
        {view.kind === "error" ? (
          <p className="shop-note" role="alert">
            The shop could not be reached.{" "}
            <button type="button" className="link-button" onClick={onRetry}>
              Try again
            </button>
          </p>
        ) : null}
        {view.kind === "ready" ? table(view.record) : null}
      </main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

type TableRecord = Pick<RecordDetail, "title" | "artist" | "year" | "stems"> & {
  id?: string | undefined;
  status?: RecordDetail["status"] | undefined;
};

/** Placeholder ribbons for checking the look, and the words on the button that raises them. */
export interface Preview {
  button: string;
  ribbons: readonly Ribbon[];
}

/**
 * The room itself, with its engine. `preview` is passed only in a development build (its text and
 * ribbons are written inline under `import.meta.env.DEV` above, so a production build drops them).
 * It offers placeholder ribbons for a record that has no stems.
 */
export function Table({ record, preview }: { record: TableRecord; preview?: Preview | undefined }) {
  const cleared = record.status === "cleared";
  const table = useTable({ cleared, stems: record.stems });
  const { state, status } = table;

  const tracks = tracksOf(record.stems);
  const real = tracks.length > 0;
  const [previewing, setPreviewing] = useState(false);
  const [previewMix, setPreviewMix] = useState(EMPTY_MIX);
  const [over, setOver] = useState(false);

  // The first pointer or key event primes the audio context (it must happen inside a gesture).
  // It is retried until the engine exists, then not again.
  const primed = useRef(false);
  const prime = (): void => {
    if (primed.current || status !== "ready") return;
    primed.current = true;
    table.prime();
  };

  const showPreview = !real && preview !== undefined && previewing;
  const mix = real ? state.mix : previewMix;

  const statuses: Record<string, TrackStatus> = {};
  for (const t of state.tracks) statuses[t.kind] = t.status;
  const locks: Record<string, (typeof state.tracks)[number]["lock"]> = {};
  for (const t of state.tracks) locks[t.kind] = t.lock;

  const toggleLock = (kind: string): void => {
    const t = state.tracks.find((x) => x.kind === kind);
    if (t === undefined) return;
    void (t.locked ? table.unlockTrack(kind) : table.lockTrack(kind));
  };

  const draggedKind = (e: DragEvent<HTMLDivElement>): boolean => e.dataTransfer.types.includes(TRACK_DRAG_TYPE);
  const onDragOver = (e: DragEvent<HTMLDivElement>): void => {
    if (!real || !draggedKind(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setOver(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    if (!real || !draggedKind(e)) return;
    e.preventDefault();
    setOver(false);
    const kind = e.dataTransfer.getData(TRACK_DRAG_TYPE);
    const t = state.tracks.find((x) => x.kind === kind);
    if (t !== undefined && t.status !== "unavailable" && !t.locked) void table.lockTrack(kind);
  };

  return (
    <article className="st-ready" aria-labelledby="st-title" onPointerDownCapture={prime} onKeyDownCapture={prime}>
      <h1 className="tt-title" id="st-title">
        Séance table
      </h1>
      <p className="tt-artist">
        {record.title}, {record.artist}, {record.year}
      </p>

      <div className="st-room">
        <Lamp />
        <div
          className={`st-table${over ? " st-table-over" : ""}`}
          onDragOver={onDragOver}
          onDragEnter={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {real ? (
            <RibbonList
              ribbons={tracks}
              mix={mix}
              statuses={statuses}
              locked={state.tracks.filter((t) => t.locked).map((t) => t.kind)}
              locks={locks}
              stretchFailed={state.tracks.filter((t) => t.stretchFailed).map((t) => t.kind)}
              sessionTempo={state.tempo}
              onSolo={(kind) => table.setMix(toggleSolo(state.mix, kind))}
              onMute={(kind) => table.setMix(toggleMute(state.mix, kind))}
              onToggleLock={toggleLock}
            />
          ) : showPreview ? (
            <RibbonList
              ribbons={preview.ribbons}
              mix={mix}
              onSolo={(kind) => setPreviewMix((m) => toggleSolo(m, kind))}
              onMute={(kind) => setPreviewMix((m) => toggleMute(m, kind))}
            />
          ) : (
            <p className="st-quiet" role="status">
              This record&rsquo;s spirits haven&rsquo;t been separated yet.
            </p>
          )}
          <div className="st-record" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <circle className="vinyl" cx="60" cy="60" r="58" />
              <circle className="groove" cx="60" cy="60" r="48" />
              <circle className="groove" cx="60" cy="60" r="38" />
              <circle className="label" cx="60" cy="60" r="18" />
              <circle className="spindle" cx="60" cy="60" r="2.5" />
            </svg>
          </div>
        </div>
        {!real && preview !== undefined && !previewing ? (
          <button type="button" className="st-preview" onClick={() => setPreviewing(true)}>
            {preview.button}
          </button>
        ) : null}
      </div>

      <Desk recordId={record.id} cleared={cleared} table={table} />
    </article>
  );
}
