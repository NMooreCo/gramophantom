// The phrase readout: start, end and length of the selection to 3 decimals, and the one note or
// message that goes with it. Every message is also spoken through the page's announcer.

import { useEffect } from "react";
import type { PhraseSelection } from "../../audio/chop";
import type { PhraseNote } from "../../audio/phrase";
import { seconds3 } from "../../audio/surface";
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
  /** The lane's name, shown beside the numbers. */
  laneLabel?: string | undefined;
  note?: ReadoutNote | null | undefined;
}

export function PhraseReadout({ selection, laneLabel, note = null }: PhraseReadoutProps) {
  const message = noteMessage(note);
  useEffect(() => {
    if (message !== null) say(message);
  }, [message]);

  return (
    <section className="phrase-readout" aria-label="Phrase" data-note={note ?? undefined}>
      {selection === null ? (
        <p className="phrase-empty">No phrase selected. Drag across a lane.</p>
      ) : (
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
      {laneLabel !== undefined && selection !== null ? <p className="phrase-lane">On {laneLabel}</p> : null}
      <p className="phrase-note">{message ?? ""}</p>
    </section>
  );
}
