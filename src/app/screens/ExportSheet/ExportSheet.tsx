import { useEffect, useId, useMemo, useRef, useSyncExternalStore } from "react";
import type { MouseEvent, ReactNode, RefObject, SyntheticEvent } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { dispatchRun, getRunView, resetRun, retryRun, startRun, subscribeRun } from "../../lib/exportRun.js";
import {
  cancelEffect,
  exportControl,
  exportOffer,
  fileCount,
  filePercent,
  formatDuration,
  formatSize,
  ruleWords,
  wavSeconds,
} from "../../lib/exportSheet.js";
import type { ExportState, FileStatus } from "../../lib/exportSheet.js";
import { recordHash } from "../../lib/route.js";
import { ribbonLabel } from "../../lib/seance.js";
import { longDate, webUrl } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { ConfirmUs } from "./ConfirmUs.js";
import { NOT_ON_TABLE } from "./runExport.js";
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
  /** Closes the sheet (Escape, the close control, a click outside). */
  onClose?: () => void;
  /** Each working file's fraction 0 to 1, or null when its size is unknown. */
  progress?: Readonly<Record<string, number | null>>;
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

/** "Saving… 42%" while working, "Saved 100%" when done, and the plain status otherwise. */
function progressText(s: FileStatus, fraction: number | null | undefined): string {
  if (s.state === "failed" || s.state === "queued") return statusText(s);
  const pct = filePercent(s, fraction);
  return pct === null ? statusText(s) : `${statusText(s)} ${pct}%`;
}

const TITLE_ID = "ex-title";

interface SheetProps {
  /** Closes the sheet (back to the screen underneath). */
  onClose?: () => void;
  /** True while the US-use confirmation shows: Escape then dismisses only the confirmation. */
  confirming?: boolean;
  onDecline?: () => void;
  children: ReactNode;
}

/**
 * The shell: a modal <dialog> opened with showModal() on mount, which gives the focus trap, the inert
 * background and the dialog role. A static render (no document) uses the `open` attribute instead.
 */
function Sheet({ onClose, confirming = false, onDecline, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const isStatic = typeof document === "undefined";

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  // Escape: while the confirmation shows, only it is dismissed; otherwise the sheet closes.
  const onCancel = (e: SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    if (cancelEffect(confirming) === "decline") onDecline?.();
    else onClose?.();
  };

  // A click on the dialog element itself (it has no padding) is a click outside the panel.
  const onDialogClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !confirming) onClose?.();
  };

  return (
    <dialog
      ref={ref}
      className="ex-sheet"
      aria-labelledby={TITLE_ID}
      open={isStatic}
      onCancel={onCancel}
      onClick={onDialogClick}
    >
      <div className="ex-body">
        <header className="ex-head">
          <h2 className="ex-title" id={TITLE_ID}>
            Leave an offering
          </h2>
          <button type="button" className="ex-close" onClick={onClose}>
            Close<span className="sr-only"> the offering sheet</span>
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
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
      <Sheet onClose={props.onClose}>
        <p className="ex-gone" role="status">
          {NOT_SEPARATED}
        </p>
        <p className="ex-back">
          <a className="ex-link" href={recordHash(answer.record.id)}>
            <span aria-hidden="true">&larr; </span>Back to the turntable
          </a>
        </p>
      </Sheet>
    );
  }

  if (!open || answer.kind !== "record") {
    return (
      <Sheet onClose={props.onClose}>
        <p className="ex-gone" role="status">
          {NOT_ON_TABLE}
        </p>
      </Sheet>
    );
  }

  const { record } = answer;
  const control = exportControl(offer, state.selected);
  const busy = state.phase === "running";
  const entries = Object.entries(state.files);
  const count = fileCount(state.files);
  const sourceUrl = webUrl(record.archiveCredit.url);

  return (
    <Sheet onClose={props.onClose} confirming={state.phase === "confirming"} onDecline={props.onDecline}>
      <p className="ex-record">
        {record.artist}, <em>{record.title}</em>, {record.year}
      </p>

      <fieldset className="ex-choices" disabled={busy}>
        <legend>Choose your Stems</legend>
        {offer.choices.map((c) => (
          <label key={c.kind} className="ex-choice">
            <input type="checkbox" checked={state.selected.includes(c.kind)} onChange={() => props.onToggle(c.kind)} />
            <span className="ex-choice-name">{c.label}</span>
            <span className="ex-choice-meta">
              {formatDuration(wavSeconds(c.bytes))}, {formatSize(c.bytes)}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="ex-action">
        <button
          type="button"
          ref={offerRef}
          className="ex-offer"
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

      {entries.length > 0 ? (
        <p className="ex-count">
          {count.done} of {count.total} files done
        </p>
      ) : null}
      <ul className="ex-files" aria-label="Files">
        {entries.map(([id, s]) => (
          <li key={id} className={`ex-file ex-file-${s.state}`}>
            <span className="ex-file-name">{fileLabel(id)}</span>
            <span className="ex-file-state">{progressText(s, props.progress?.[id])}</span>
            {s.state === "failed" && s.retry ? (
              <button type="button" className="ex-retry" onClick={() => props.onRetry(id)}>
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
    </Sheet>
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

/** The sheet over its base screen. `onClose` sets the address back to the base route. */
export function ExportSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { result, load } = useLoad((signal) => loadAnswer(id, signal), true);

  if (result.state === "ready") return <Loaded answer={result.value} onClose={onClose} />;

  return (
    <Sheet onClose={onClose}>
      {result.state === "error" ? (
        <p className="ex-status" role="alert">
          The shop could not be reached.{" "}
          <button type="button" className="ex-again" onClick={load}>
            Try again
          </button>
        </p>
      ) : (
        <p className="ex-status" role="status">
          Setting out the offering plate…
        </p>
      )}
    </Sheet>
  );
}
/** first-load R4.5: identifies the export sheet's chunk; check:bundle fails if it reaches the entry chunk. */
ExportSheet.chunkMarker = "__GRAMOPHANTOM_EXPORT_CHUNK__";

function Loaded({ answer, onClose }: { answer: LoadedAnswer; onClose: () => void }) {
  const offerRef = useRef<HTMLButtonElement | null>(null);
  const offer = useMemo(() => exportOffer(answer), [answer]);
  const rid = answer.kind === "record" ? answer.record.id : "";

  // The export lives in the controller, so it keeps running when this sheet closes and is shown again on reopening.
  const view = useSyncExternalStore(subscribeRun, () => getRunView(rid), () => getRunView(rid));

  useEffect(() => {
    if (getRunView(rid).state.phase === "refused") resetRun(rid);
  }, [rid]);

  const record =
    answer.kind === "record"
      ? { id: answer.record.id, artist: answer.record.artist, title: answer.record.title, year: answer.record.year }
      : null;

  return (
    <ExportSheetView
      answer={answer}
      state={view.state}
      progress={view.progress}
      offerRef={offerRef}
      onClose={onClose}
      onToggle={(kind) => dispatchRun(rid, { type: "toggle", kind })}
      onStart={() => dispatchRun(rid, { type: "start" })}
      onDecline={() => dispatchRun(rid, { type: "decline" })}
      onConfirm={() => {
        if (record) void startRun(record, offer.choices);
      }}
      onRetry={(fileId) => {
        if (record) void retryRun(record, offer.choices, fileId);
      }}
    />
  );
}
