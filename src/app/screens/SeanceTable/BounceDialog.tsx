import { useEffect, useId, useReducer, useRef } from "react";
import type { SyntheticEvent } from "react";
import type { BounceResult } from "../../engine/bounce.js";
import { ConfirmUs } from "../ExportSheet/ConfirmUs.js";
import { stemsStatement } from "./bounceFacts.js";
import type { BounceOutcome } from "./bounceDeliver.js";
import "../ExportSheet/export.css";
import "./bounceDialog.css";

// The bounce dialog: confirm US use, render with progress, deliver, then say how it ended.
// The phase logic is the pure `bounceReducer`; the component only wires injected actions to it.

export const BOUNCE_DONE = "Saved the bounce and its provenance file.";
export const BOUNCE_CANCELLED = "Bounce cancelled. Nothing was saved.";
export const BOUNCE_FAILED = "The bounce could not be saved. Nothing was kept, so you can try again.";

export type BouncePhase = "confirm" | "rendering" | "delivering" | "done" | "refused" | "failed" | "cancelled";

export interface BounceState {
  phase: BouncePhase;
  /** Whole percent, 0 to 100. */
  percent: number;
  /** The text of a refusal, or null. */
  message: string | null;
  /** The latest thing to say in the Live_Region; null before anything is said. */
  announcement: string | null;
  /** Highest quarter (0 to 4) announced so far. */
  band: number;
  /** Counts announcements so an identical text still announces again. */
  announceSeq: number;
  /** True once the dialog should close. */
  closed: boolean;
}

export type BounceAction =
  /** `stems` is set for a Stem_Bounce: its choice is announced with the start (mixing-desk R8.12). */
  | { type: "confirm"; target: string; stems?: "mixed" | "dry" }
  | { type: "decline" }
  | { type: "progress"; percent: number }
  | { type: "rendered"; result: BounceResult }
  | { type: "delivered"; outcome: BounceOutcome }
  | { type: "threw" }
  | { type: "cancel" }
  | { type: "dismiss" };

export const initialBounceState: BounceState = {
  phase: "confirm",
  percent: 0,
  message: null,
  announcement: null,
  band: 0,
  announceSeq: 0,
  closed: false,
};

function say(s: BounceState, text: string, patch: Partial<BounceState>): BounceState {
  return { ...s, ...patch, announcement: text, announceSeq: s.announceSeq + 1 };
}

export function wholePercent(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.min(100, Math.max(0, Math.round(p)));
}

export function bounceReducer(state: BounceState, action: BounceAction): BounceState {
  switch (action.type) {
    case "confirm":
      if (state.phase !== "confirm") return state;
      return say(
        state,
        `${action.stems === undefined ? "" : `${stemsStatement(action.stems)}. `}Bouncing the ${action.target}. 0 percent.`,
        { phase: "rendering", percent: 0, band: 0 },
      );
    case "decline":
      return state.phase === "confirm" ? { ...state, closed: true } : state;
    case "progress": {
      if (state.phase !== "rendering") return state;
      const percent = Math.max(state.percent, wholePercent(action.percent));
      const band = Math.min(3, Math.floor(percent / 25));
      if (band > state.band) return say(state, `${band * 25} percent.`, { percent, band });
      return { ...state, percent };
    }
    case "rendered": {
      if (state.phase !== "rendering") return state;
      const r = action.result;
      if (r.ok) return say(state, "Bounce rendered. Saving the files.", { phase: "delivering", percent: 100, band: 4 });
      if (r.reason === "cancelled") return say(state, BOUNCE_CANCELLED, { phase: "cancelled" });
      if (r.reason === "failed") return say(state, r.message, { phase: "failed", message: r.message });
      return say(state, r.message, { phase: "refused", message: r.message });
    }
    case "delivered": {
      if (state.phase !== "delivering") return state;
      const o = action.outcome;
      if (o.kind === "done") return say(state, BOUNCE_DONE, { phase: "done" });
      if (o.kind === "refused") return say(state, o.message, { phase: "refused", message: o.message });
      return say(state, BOUNCE_FAILED, { phase: "failed", message: BOUNCE_FAILED });
    }
    case "threw":
      if (state.phase !== "rendering" && state.phase !== "delivering") return state;
      return say(state, BOUNCE_FAILED, { phase: "failed", message: BOUNCE_FAILED });
    case "cancel":
      if (state.phase !== "rendering") return state;
      return say(state, BOUNCE_CANCELLED, { phase: "cancelled" });
    case "dismiss":
      return state.phase === "confirm" || state.phase === "rendering" || state.phase === "delivering"
        ? state
        : { ...state, closed: true };
  }
}

// mixing-desk R8.13: the "Dry stems" choice lives here for the visit. It is off on every page load and is
// never written to the Project_File or to storage.
let dryStems = false;
export const getDryStems = (): boolean => dryStems;
export const setDryStems = (on: boolean): void => {
  dryStems = on;
};

export interface BounceDialogProps {
  /** mixing-desk: offer the "Dry stems" toggle and announce the stems choice (a Stem_Bounce). */
  offerDry?: boolean;
  /** mixing-desk R7.4, R7.6, R8.5, R10.8: the statements about what the run will write, for the given stems choice. */
  describe?: (dry: boolean) => readonly string[];
  /** "song" or "scene C". */
  target: string;
  start: (signal: AbortSignal, onProgress: (percent: number) => void) => Promise<BounceResult>;
  deliver: (wav: Uint8Array) => Promise<BounceOutcome>;
  onClose: () => void;
  announce: (text: string) => void;
  /** the-program R21.5, R21.7: lines shown once the files are saved (each file's gain, skipped Tracks). */
  report?: () => readonly string[];
}

export function BounceDialog({ target, start, deliver, onClose, announce, report, offerDry, describe }: BounceDialogProps) {
  const [state, dispatch] = useReducer(bounceReducer, initialBounceState);
  // Re-renders the dialog when the module-level "Dry stems" choice changes.
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const factsRef = useRef<{ key: string; lines: readonly string[] } | null>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const startedRef = useRef(false);
  const lastSeq = useRef(0);
  const isStatic = typeof document === "undefined";

  // Remember where focus was, to give it back when the dialog closes.
  useEffect(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTo = returnFocusRef.current;
    return () => focusTo?.focus();
  }, []);

  // Say each announcement once.
  useEffect(() => {
    if (state.announcement !== null && state.announceSeq !== lastSeq.current) {
      lastSeq.current = state.announceSeq;
      announce(state.announcement);
    }
  }, [state.announcement, state.announceSeq, announce]);

  // Render when confirmed. Nothing starts before that.
  useEffect(() => {
    if (state.phase !== "rendering" || startedRef.current) return;
    startedRef.current = true;
    const controller = new AbortController();
    controllerRef.current = controller;
    start(controller.signal, (p) => dispatch({ type: "progress", percent: p })).then(
      (result) => {
        dispatch({ type: "rendered", result });
        if (result.ok) {
          deliver(result.wav).then(
            (outcome) => dispatch({ type: "delivered", outcome }),
            () => dispatch({ type: "threw" }),
          );
        }
      },
      () => dispatch({ type: "threw" }),
    );
  }, [state.phase, start, deliver]);

  // Leaving the screen mid-render stops the render.
  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    if (state.closed) onClose();
  }, [state.closed, onClose]);

  // The working dialog (everything after the confirmation) is a modal <dialog>.
  const working = state.phase !== "confirm";
  useEffect(() => {
    const dialog = dialogRef.current;
    if (working && dialog && !dialog.open && typeof dialog.showModal === "function") dialog.showModal();
  }, [working]);

  const cancel = () => {
    controllerRef.current?.abort();
    dispatch({ type: "cancel" });
  };

  const onCancelEvent = (e: SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    if (state.phase === "rendering") cancel();
    else dispatch({ type: "dismiss" });
  };

  // The statements are made once per phase and stems choice, not on every progress tick.
  const dry = getDryStems();
  let facts: readonly string[] = [];
  if (describe !== undefined) {
    const key = `${state.phase}|${state.percent > 0}|${dry}`;
    if (factsRef.current === null || factsRef.current.key !== key) factsRef.current = { key, lines: describe(dry) };
    facts = factsRef.current.lines;
  }
  const factList =
    facts.length > 0 ? (
      <ul className="bounce-dialog__facts" aria-label="What this bounce makes">
        {facts.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    ) : null;

  const confirm = (
    <ConfirmUs
      open={state.phase === "confirm" && !state.closed}
      onConfirm={() => dispatch({ type: "confirm", target, ...(offerDry === true ? { stems: dry ? ("dry" as const) : ("mixed" as const) } : {}) })}
      onDecline={() => dispatch({ type: "decline" })}
      returnFocusRef={returnFocusRef}
    >
      {offerDry === true ? (
        <button
          type="button"
          className="bounce-dialog__dry"
          aria-pressed={dry}
          onClick={() => {
            setDryStems(!dry);
            bump();
          }}
        >
          Dry stems
        </button>
      ) : null}
      {factList}
    </ConfirmUs>
  );

  if (state.phase === "confirm") return confirm;

  const ended = state.phase === "done" || state.phase === "refused" || state.phase === "failed" || state.phase === "cancelled";

  let body;
  if (state.phase === "rendering") {
    body = (
      <>
        <p role="status" className="bounce-dialog__status">
          Bouncing the {target}… <span className="bounce-dialog__percent">{state.percent}%</span>
        </p>
        {factList}
        <progress className="bounce-dialog__bar" max={100} value={state.percent} aria-label="Bounce progress" />
        <div className="bounce-dialog__actions">
          <button type="button" className="bounce-dialog__cancel" onClick={cancel}>
            Cancel
          </button>
        </div>
      </>
    );
  } else if (state.phase === "delivering") {
    body = (
      <>
        <p role="status" className="bounce-dialog__status">
          Saving the bounce and its provenance file…
        </p>
        {factList}
      </>
    );
  } else {
    const text =
      state.phase === "done"
        ? BOUNCE_DONE
        : state.phase === "cancelled"
          ? BOUNCE_CANCELLED
          : (state.message ?? BOUNCE_FAILED);
    const lines = state.phase === "done" && report !== undefined ? report() : [];
    body = (
      <>
        <p role="status" className={`bounce-dialog__status bounce-dialog__status--${state.phase}`}>
          {text}
        </p>
        {state.phase === "done" ? factList : null}
        {lines.length > 0 ? (
          <ul className="bounce-dialog__report">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
      </>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="bounce-dialog"
      aria-labelledby={titleId}
      open={isStatic ? true : undefined}
      onCancel={onCancelEvent}
    >
      <div className="bounce-dialog__body">
        <h2 id={titleId} className="bounce-dialog__title">
          Bounce the {target}
        </h2>
        {body}
        {ended ? (
          <div className="bounce-dialog__actions">
            <button type="button" className="bounce-dialog__close" autoFocus onClick={() => dispatch({ type: "dismiss" })}>
              Close
            </button>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
