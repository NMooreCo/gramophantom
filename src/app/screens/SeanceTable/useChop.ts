// The Chop_Panel's state (the-program R8, R10): the Stretch, the method, the snap toggle and the
// by-hand slices. The slices themselves are a pure function of this state and the decoded Lane.
import { useMemo, useState } from "react";
import { findOnsets } from "../../audio/onsets.js";
import type { ChopSlice } from "../../audio/onsets.js";
import { addMarker, chopSlices, moveMarker, removeMarker } from "../../audio/slicing.js";
import type { ChopMethod, ChopOutcome } from "../../audio/slicing.js";

export interface ChopStretch {
  lane: string;
  start: number;
  end: number;
}

export interface UseChopInput {
  /** The Phrase_Selection, the default Stretch. */
  phrase: ChopStretch | null;
  buffer(lane: string): AudioBuffer | undefined;
  beats(lane: string): readonly number[];
}

export interface UseChop {
  stretch: ChopStretch | null;
  setStretch(s: ChopStretch | null): void;
  /** True while the Stretch follows the Phrase_Selection. */
  following: boolean;
  method: ChopMethod;
  setMethod(m: ChopMethod): void;
  snap: boolean;
  setSnap(on: boolean): void;
  outcome: ChopOutcome;
  slices: readonly ChopSlice[];
  addMarker(at: number): void;
  removeMarker(index: number): void;
  moveMarker(index: number, to: number): void;
}

export function useChop({ phrase, buffer, beats }: UseChopInput): UseChop {
  const [own, setOwn] = useState<ChopStretch | null>(null);
  const [method, setMethodRaw] = useState<ChopMethod>("transients");
  const [snap, setSnap] = useState(true);
  const [byHand, setByHand] = useState<readonly ChopSlice[]>([]);
  const stretch = own ?? phrase;
  const buf = stretch === null ? undefined : buffer(stretch.lane);
  const samples = buf === undefined ? null : buf.getChannelData(0);
  const beatList = stretch === null ? [] : beats(stretch.lane);

  const outcome = useMemo<ChopOutcome>(
    () =>
      stretch === null
        ? { ok: false, reason: "no-stretch" }
        : chopSlices(
            { method, stretch, samples, sampleRate: buf?.sampleRate ?? 48000, beats: beatList, byHand, snap },
            (s, sr, st) => findOnsets(s, sr, st),
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [method, stretch?.lane, stretch?.start, stretch?.end, samples, snap, byHand, beatList.length],
  );
  const slices = outcome.ok ? outcome.slices : [];

  const setMethod = (m: ChopMethod): void => {
    // By hand starts from the slices on screen, so a method can be refined by hand.
    if (m === "by-hand" && method !== "by-hand") setByHand(slices);
    setMethodRaw(m);
  };
  const editHand = (f: (s: readonly ChopSlice[]) => ChopSlice[]): void => {
    setByHand(f(slices));
    setMethodRaw("by-hand");
  };

  return {
    stretch,
    setStretch: setOwn,
    following: own === null,
    method,
    setMethod,
    snap,
    setSnap,
    outcome,
    slices,
    addMarker: (at) => editHand((s) => addMarker(s, at)),
    removeMarker: (i) => editHand((s) => removeMarker(s, i)),
    moveMarker: (i, to) => editHand((s) => moveMarker(s, i, to)),
  };
}
