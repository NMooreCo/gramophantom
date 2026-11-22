import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { exportControl, exportOffer, exportReducer, initialExportState, ruleWords } from "../../lib/exportSheet.js";
import type { ExportAction, ExportState, FileStatus } from "../../lib/exportSheet.js";
import { recordHash } from "../../lib/route.js";
import { ribbonLabel } from "../../lib/seance.js";
import { longDate, webUrl } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { ConfirmUs } from "./ConfirmUs.js";
import { NOT_ON_TABLE, retryFile, runExport, save as saveFile } from "./runExport.js";
import type { ExportDeps } from "./runExport.js";
import "../Turntable/turntable.css";
import "./export.css";

// The export sheet, "Leave an offering": choose Stems, confirm US use, and the browser saves the
// provenance file and each Stem. The inner view is purely presentational so tests can render it
// statically; the wrapper below loads the record and runs the export.

/** What the sheet learned about a record: the record itself, or that it is not on the table. */
export type LoadedAnswer = { kind: "record"; record: RecordDetail } | { kind: "refused" };

export interface ExportSheetViewProps {
  answer: LoadedAnswer;
  state: ExportState;
  onToggle: (kind: string) => void;
  onStart: () => void;
  onConfirm: () => void;
  onDecline: () => void;
  onRetry: (id: string) => void;
  /** The "Leave an offering" control, where focus returns when the dialog closes. */
  offerRef?: RefObject<HTMLButtonElement | null>;
}

export const NOT_SEPARATED =
  "This record’s spirits haven’t been separated yet, so there is nothing to take home.";

function fileLabel(id: string): string {
  return id === "provenance" ? "Provenance file" : (ribbonLabel(id) ?? id);
}

function statusText(s: FileStatus): string {
  switch (s.state) {
    case "queued":
      return "Waiting";
    case "working":
      return "Saving…";
    case "done":
      return "Saved";
    case "failed":
      return s.retry ? "Could not be saved" : "Not available";
  }
}

export function ExportSheetView(props: ExportSheetViewProps) {
  const { answer, state } = props;
  const fallbackRef = useRef<HTMLButtonElement | null>(null);
  const offerRef = props.offerRef ?? fallbackRef;
  const hintId = useId();

  const offer = exportOffer(answer);
  const open =
    answer.kind === "record" && answer.record.status === "cleared" && state.phase !== "refused" && offer.choices.length > 0;

  if (
    answer.kind === "record" &&
    answer.record.status === "cleared" &&
    state.phase !== "refused" &&
    offer.choices.length === 0
  ) {
    return (
      <div className="ex-gone">
        <p className="shop-note" role="status">
          {NOT_SEPARATED}
        </p>
        <p>
          <a className="back-link" href={recordHash(answer.record.id)}>
            <span aria-hidden="true">&larr; </span>Back to the turntable
          </a>
        </p>
      </div>
    );
  }

  if (!open || answer.kind !== "record") {
    return (
      <p className="shop-note ex-gone" role="status">
        {NOT_ON_TABLE}
      </p>
    );
  }

  const { record } = answer;
  const control = exportControl(offer, state.selected);
  const busy = state.phase === "running";
  const entries = Object.entries(state.files);
  const sourceUrl = webUrl(record.archiveCredit.url);

  return (
    <article className="ex-sheet" aria-labelledby="ex-title">
      <h1 className="tt-title" id="ex-title">
        Leave an offering
      </h1>
      <p className="tt-artist">
        {record.artist}, <em>{record.title}</em>, {record.year}
      </p>

      <fieldset className="ex-choices" disabled={busy}>
        <legend>Choose your Stems</legend>
        {offer.choices.map((c) => (
          <label key={c.kind} className="ex-choice">
            <input type="checkbox" checked={state.selected.includes(c.kind)} onChange={() => props.onToggle(c.kind)} />
            <span className="ex-choice-name">{c.label}</span>
          </label>
        ))}
      </fieldset>

      <div className="ex-action">
        <button
          type="button"
          ref={offerRef}
          className="summon ex-offer"
          disabled={!control.enabled || busy}
          aria-describedby={control.hint === null ? undefined : hintId}
          onClick={props.onStart}
        >
          Leave an offering
        </button>
        {control.hint !== null ? (
          <p className="ex-hint" id={hintId}>
            {control.hint}
          </p>
        ) : null}
      </div>
      <p className="ex-note">Your browser may ask to allow several downloads. Say yes, and each file will save in turn.</p>

      <section className="ex-rights" aria-label="Why this record is free">
        <p>{record.rights !== undefined ? ruleWords(record.rights) : "Public domain in the US."}</p>
        <p>This is our reading of US law, not legal advice.</p>
      </section>

      <section className="ex-credit" aria-label="Credit">
        <p>
          {record.credit || `${record.artist}, "${record.title}", ${record.year}`}
        </p>
        <p>
          Transfer from{" "}
          {sourceUrl === null ? (
            record.archiveCredit.text
          ) : (
            <a href={sourceUrl} rel="noreferrer">
              {record.archiveCredit.text}
            </a>
          )}
          .
        </p>
        {record.rights !== undefined ? <p>Free in the US from {longDate(record.rights.freeOn ?? record.rights.evaluatedOn)}.</p> : null}
      </section>

      <ul className="ex-files" aria-live="polite" aria-label="Files">
        {entries.map(([id, s]) => (
          <li key={id} className={`ex-file ex-file-${s.state}`}>
            <span className="ex-file-name">{fileLabel(id)}</span>
            <span className="ex-file-state">{statusText(s)}</span>
            {s.state === "failed" && s.retry ? (
              <button type="button" className="link-button ex-retry" onClick={() => props.onRetry(id)}>
                Retry<span className="sr-only"> {fileLabel(id)}</span>
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <ConfirmUs
        open={state.phase === "confirming"}
        onConfirm={props.onConfirm}
        onDecline={props.onDecline}
        returnFocusRef={offerRef}
      />
    </article>
  );
}

async function loadAnswer(id: string, signal: AbortSignal): Promise<LoadedAnswer> {
  try {
    return { kind: "record", record: await api.record(id, signal) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { kind: "refused" };
    throw e;
  }
}

export function ExportSheet({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => loadAnswer(id, signal), true);

  return (
    <div className="shop turntable export">
      <Dust />
      <header className="tt-bar">
        <a className="back-link" href={recordHash(id)}>
          <span aria-hidden="true">&larr; </span>Back to the turntable
        </a>
      </header>
      <main className="tt-main">
        {result.state === "loading" || result.state === "idle" ? (
          <p className="shop-note" role="status">
            Setting out the offering plate…
          </p>
        ) : null}
        {result.state === "error" ? (
          <p className="shop-note" role="alert">
            The shop could not be reached.{" "}
            <button type="button" className="link-button" onClick={load}>
              Try again
            </button>
          </p>
        ) : null}
        {result.state === "ready" ? <Loaded answer={result.value} /> : null}
      </main>
      <footer className="shop-foot">
        <p>This is our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

function Loaded({ answer }: { answer: LoadedAnswer }) {
  const [state, setState] = useState<ExportState>(initialExportState);
  const live = useRef<ExportState>(initialExportState);
  const offerRef = useRef<HTMLButtonElement | null>(null);

  const dispatch = useCallback((action: ExportAction) => {
    live.current = exportReducer(live.current, action);
    setState(live.current);
  }, []);

  const offer = useMemo(() => exportOffer(answer), [answer]);

  const deps = (): ExportDeps | null => {
    if (answer.kind !== "record") return null;
    const { record } = answer;
    return {
      record: { id: record.id, artist: record.artist, title: record.title, year: record.year },
      choices: offer.choices.filter((c) => live.current.selected.includes(c.kind)),
      getState: () => live.current,
      dispatch,
      fetchProvenance: (rid) => api.provenance(rid),
      fetchStem: (url) => api.file(url),
      save: saveFile,
    };
  };

  return (
    <ExportSheetView
      answer={answer}
      state={state}
      offerRef={offerRef}
      onToggle={(kind) => dispatch({ type: "toggle", kind })}
      onStart={() => dispatch({ type: "start" })}
      onDecline={() => dispatch({ type: "decline" })}
      onConfirm={() => {
        dispatch({ type: "confirm" });
        const d = deps();
        if (d) void runExport(d);
      }}
      onRetry={(rid) => {
        const d = deps();
        if (d) void retryFile(d, rid);
      }}
    />
  );
}
