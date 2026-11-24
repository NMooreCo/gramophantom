// The phrase readout: start, end and length of the selection to 3 decimals, and the one note or
// message that goes with it. Every message is also spoken through the page's announcer.

import { useEffect } from "react";
import type { PhraseSelection } from "../../audio/chop";
import type { PhraseNote } from "../../audio/phrase";
import { NUDGE_SHIFT_SECONDS, seconds3 } from "../../audio/surface";
import { say } from "../../components/Announcer.js";
import "./pads.css";

/** What the readout can say besides the numbers. */
export type ReadoutNote = PhraseNote | "starting-selection" | "track-too-short";

export const STARTING_SELECTION_NOTE = "This is a starting selection. Drag across a lane to choose your own.";
export const TRACK_TOO_SHORT_NOTE = "This track is too short to slice.";
export const PHRASE_TOO_SHORT_MESSAGE = "The phrase must be at least 80 ms long.";
export const PHRASE_OUTSIDE_MESSAGE = "The selection must stay inside the track, from 0 seconds to its end.";

/** The words for a note, or null for none. */
export function noteMessage(note: ReadoutNote | null | undefined): string | null {
  switch (note) {
    case "starting-selection":
      return STARTING_SELECTION_NOTE;
    case "track-too-short":
      return TRACK_TOO_SHORT_NOTE;
    case "too-short":
      return PHRASE_TOO_SHORT_MESSAGE;
    case "outside-track":
      return PHRASE_OUTSIDE_MESSAGE;
    default:
      return null;
  }
}

export interface PhraseReadoutProps {
  selection: PhraseSelection | null;
  /** The lane's name, shown in the header. */
  laneLabel?: string | undefined;
  note?: ReadoutNote | null | undefined;
  /** Nudges the phrase: "move" shifts both ends, "end" moves the end only. Absent: no nudge buttons. */
  onNudge?: ((mode: "move" | "end", delta: number) => void) | undefined;
}

/** The header line, with the times to one decimal. The exact times follow in the list below it. */
export function phraseHeader(selection: PhraseSelection | null, laneLabel: string | undefined): string {
  if (selection === null) return "Phrase: none yet. Drag on any lane to pick one";
  const from = selection.start.toFixed(1);
  const to = selection.end.toFixed(1);
  return `Phrase: ${laneLabel ?? "lane"}, ${from} to ${to} s. Drag on any lane to change it`;
}

const NUDGES: readonly { text: string; label: string; mode: "move" | "end"; sign: 1 | -1 }[] = [
  { text: "Earlier", label: "Earlier by 0.1 seconds", mode: "move", sign: -1 },
  { text: "Later", label: "Later by 0.1 seconds", mode: "move", sign: 1 },
  { text: "Shorter", label: "Shorter by 0.1 seconds", mode: "end", sign: -1 },
  { text: "Longer", label: "Longer by 0.1 seconds", mode: "end", sign: 1 },
];

export function PhraseReadout({ selection, laneLabel, note = null, onNudge }: PhraseReadoutProps) {
  const message = noteMessage(note);
  useEffect(() => {
    if (message !== null) say(message);
  }, [message]);

  return (
    <section className="phrase-readout" aria-label="Phrase" data-note={note ?? undefined}>
      <h2 className="phrase-head">Pads</h2>
      <p className="phrase-sub">{phraseHeader(selection, laneLabel)}</p>
      {onNudge !== undefined ? (
        <div className="phrase-nudges" role="group" aria-label="Nudge the phrase">
          {NUDGES.map((n) => (
            <button
              key={n.text}
              type="button"
              className="phrase-nudge"
              aria-label={n.label}
              disabled={selection === null}
              onClick={() => onNudge(n.mode, n.sign * NUDGE_SHIFT_SECONDS)}
            >
              {n.text}
            </button>
          ))}
        </div>
      ) : null}
      {selection === null ? null : (
        <dl className="phrase-numbers" data-lane-label={laneLabel}>
          <div>
            <dt>Start</dt>
            <dd>{seconds3(selection.start)} s</dd>
          </div>
          <div>
            <dt>End</dt>
            <dd>{seconds3(selection.end)} s</dd>
          </div>
          <div>
            <dt>Length</dt>
            <dd>{seconds3(selection.end - selection.start)} s</dd>
          </div>
        </dl>
      )}
      {message !== null ? <p className="phrase-note">{message}</p> : null}
    </section>
  );
}
