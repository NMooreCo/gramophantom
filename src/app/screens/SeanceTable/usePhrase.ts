// The phrase model for the séance table. Every accepted selection goes to the engine's setPhrase,
// which cuts the 8 slices at once and drops the old ones. The first ready lane with marks is
// preselected (never over a selection that already exists), with the note the design names.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PhraseEvent, PhraseModel } from "../../audio/phrase.js";
import { phraseReducer, preselectAcross, preselectPhrase } from "../../audio/phrase.js";
import type { AcrossLane, Marks } from "../../audio/phrase.js";
import type { PhraseSelection } from "../../audio/chop.js";
import { spanPeak } from "../../audio/level.js";
import type { ReadoutNote } from "./PhraseReadout.js";
import type { UseTable } from "./useTable.js";

export interface PhraseLane extends Marks {
  kind: string;
}

export interface UsePhrase {
  model: PhraseModel;
  note: ReadoutNote | null;
  dispatch: (e: PhraseEvent) => void;
  adopt: (phrase: { kind: string; start: number; end: number } | null) => void;
}

/**
 * Which lane to preselect on, or "wait" while a lane with marks is still loading, or null when
 * nothing is ready. Lane order is kept: the first ready lane with marks wins, else the first ready lane.
 */
export function startLane(
  lanes: readonly PhraseLane[],
  statusOf: (kind: string) => string | undefined,
): PhraseLane | "wait" | null {
  const hasMarks = isMarked;
  // Lane order is deterministic: the first marked lane wins. If it is still loading, wait for it
  // (never fall to a later lane because that one decoded first). Only a failed lane is skipped.
  for (const l of lanes.filter(hasMarks)) {
    const s = statusOf(l.kind);
    if (s === "ready") return l;
    if (s !== "unavailable" && s !== "failed") return "wait";
  }
  return lanes.find((l) => statusOf(l.kind) === "ready") ?? null;
}

const REFERENCE_KIND = "original";
const isMarked = (l: PhraseLane): boolean =>
  l.kind !== REFERENCE_KIND && (l.beats !== undefined || l.loopPoints !== undefined);

export function usePhrase(table: UseTable, lanes: readonly PhraseLane[]): UsePhrase {
  const [model, setModel] = useState<PhraseModel>({ selection: null, lane: null });
  const [note, setNote] = useState<ReadoutNote | null>(null);
  const modelRef = useRef(model);
  const preselected = useRef(false);
  const setPhrase = table.setPhrase;

  const accept = useCallback(
    (next: PhraseModel): void => {
      modelRef.current = next;
      setModel(next);
      if (next.selection !== null && next.lane !== null) {
        void setPhrase({ kind: next.lane, start: next.selection.start, end: next.selection.end });
      }
    },
    [setPhrase],
  );

  const dispatch = useCallback(
    (e: PhraseEvent): void => {
      const result = phraseReducer(modelRef.current, e);
      if (result.model !== modelRef.current) {
        preselected.current = true; // a selection exists now, so preselection must never replace it
        accept(result.model);
        setNote(null);
      } else if (result.note !== null) {
        setNote(result.note);
      }
    },
    [accept],
  );

  /** Shows a phrase the engine already holds (a Scene applied it). Does not call the engine. */
  const adopt = useCallback((p: { kind: string; start: number; end: number } | null): void => {
    preselected.current = true;
    const next: PhraseModel =
      p === null ? { selection: null, lane: null } : { selection: { start: p.start, end: p.end }, lane: p.kind };
    modelRef.current = next;
    setModel(next);
    setNote(null);
  }, []);

  const statusKey = table.state.tracks.map((t) => `${t.kind}:${t.status}`).join(",");
  useEffect(() => {
    if (table.status !== "ready" || preselected.current) return;
    if (modelRef.current.selection !== null) {
      preselected.current = true;
      return;
    }
    const status = (kind: string): string | undefined => table.state.tracks.find((t) => t.kind === kind)?.status;
    const buffers = table.getBuffers();
    const marked = lanes.filter(isMarked);
    const across: AcrossLane[] = marked.map((l) => {
      const s = status(l.kind);
      const buffer = buffers.get(l.kind);
      if (s === "unavailable" || s === "failed") return { ...l, status: "skip", duration: 0, peak: () => 0 };
      if (s !== "ready" || buffer === undefined) return { ...l, status: "pending", duration: 0, peak: () => 0 };
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      return {
        ...l,
        status: "ready",
        duration: buffer.duration,
        peak: (start, end) => spanPeak(channels, buffer.sampleRate, start, end),
      };
    });
    let pick: { lane: string; selection: PhraseSelection | null; source: string } | null = null;
    if (marked.length > 0) {
      const r = preselectAcross(across);
      if (r === "wait") return;
      if (r !== null) pick = r;
    }
    if (pick === null) {
      // No marked lane is usable: the first ready lane, blind.
      const lane = startLane(lanes, status);
      if (lane === "wait" || lane === null) return;
      const buffer = buffers.get(lane.kind);
      if (buffer === undefined) return;
      const blind = preselectPhrase(lane, buffer.duration);
      pick = { lane: lane.kind, selection: blind.selection, source: blind.selection ? blind.source : "none" };
    }
    preselected.current = true;
    if (pick.selection === null) {
      setNote("track-too-short");
      return;
    }
    const result = phraseReducer(modelRef.current, { type: "preselect", lane: pick.lane, selection: pick.selection });
    accept(result.model);
    setNote(pick.source === "start-of-lane" ? "starting-selection" : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table.status, statusKey]);

  return { model, note, dispatch, adopt };
}
