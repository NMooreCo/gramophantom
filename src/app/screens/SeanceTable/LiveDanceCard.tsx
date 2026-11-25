// The Dance_Card with a finer playhead: while the Song plays, the playing Section's progress is the bars
// already played plus the fraction of the current Bar, read from the table on each animation frame.
// The frame state lives here so the rest of the table does not re-render sixty times a second.

import { useEffect, useState } from "react";
import { DanceCard } from "./DanceCard.js";
import type { DanceCardProps } from "./DanceCard.js";

const BEATS_PER_BAR = 4;
/** The player moves to the next Bar a little before it is heard; a fraction this late means it has already moved. */
const EARLY_EDGE = 0.9;

export interface LiveDanceCardProps extends DanceCardProps {
  /** The playhead in beats of the session tempo. */
  beatPosition: () => number;
}

/** Bars played in the Section, with the part of the current Bar. Pure. */
export function fineBar(barInSection: number, beats: number): number {
  if (!Number.isFinite(beats) || beats < 0) return barInSection;
  const f = (beats / BEATS_PER_BAR) % 1;
  return Math.max(0, barInSection + f - (f > EARLY_EDGE && barInSection > 0 ? 1 : 0));
}

export function LiveDanceCard(props: LiveDanceCardProps) {
  const { beatPosition, playerState, ...rest } = props;
  const playing = playerState.playing;
  const [beats, setBeats] = useState(0);

  useEffect(() => {
    if (!playing || typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    const tick = (): void => {
      setBeats(beatPosition());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, beatPosition]);

  const shown = playing ? { ...playerState, barInSection: fineBar(playerState.barInSection, beats) } : playerState;
  return <DanceCard {...rest} playerState={shown} />;
}
