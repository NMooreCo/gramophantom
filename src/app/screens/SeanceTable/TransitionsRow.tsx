// The Transitions_Row (the-program R19.2 to R19.5, R19.10): one choice per boundary, under its Section.
import { hashSeed } from "../../audio/prng";
import { SCENE_LETTERS } from "../../audio/sceneModel";
import type { Song } from "../../audio/songTimeline";
import { TRANSITION_CHOICES, TRANSITION_TEXT, dropOffered, setTransition, transitionOf } from "../../audio/transitions";
import type { TransitionChoice } from "../../audio/transitions";

export const DROP_NEEDS = "Needs a voice spirit and a section after it";

export interface TransitionCellProps {
  song: Song;
  index: number;
  voiceLane: string | null;
  onSongChange(song: Song): void;
  announce(text: string): void;
}

export function transitionName(index: number, sceneIndex: number): string {
  return `Transition after section ${index + 1}, Scene ${SCENE_LETTERS[sceneIndex] ?? "?"}`;
}

export function TransitionCell({ song, index, voiceLane, onSongChange, announce }: TransitionCellProps) {
  const section = song[index];
  if (section === undefined) return null;
  const current = transitionOf(section);
  const canDrop = dropOffered(song, index, voiceLane);
  const hintId = `tr-hint-${index}`;
  return (
    <div className="tr">
      <select
        className="tr-select"
        aria-label={transitionName(index, section.sceneIndex)}
        aria-describedby={canDrop ? undefined : hintId}
        value={current}
        onChange={(e) => {
          const choice = e.currentTarget.value as TransitionChoice;
          if (choice === "drop" && !canDrop) return;
          onSongChange(setTransition(song, index, choice, hashSeed(index, section.sceneIndex)));
          announce(`Section ${index + 1}, Scene ${SCENE_LETTERS[section.sceneIndex] ?? "?"}: ${TRANSITION_TEXT[choice].toLowerCase()} after`);
        }}
      >
        {TRANSITION_CHOICES.map((c) => (
          <option key={c} value={c} disabled={c === "drop" && !canDrop}>
            {TRANSITION_TEXT[c]}
          </option>
        ))}
      </select>
      {current !== "none" ? (
        <span className="tr-chip" aria-hidden="true">
          {TRANSITION_TEXT[current].toLowerCase()}
        </span>
      ) : null}
      {canDrop ? null : (
        <span className="st-sr-only" id={hintId}>
          {DROP_NEEDS}
        </span>
      )}
    </div>
  );
}
