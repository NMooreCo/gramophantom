// The Section_Editor (the-program R13.2, R12.11): the selected Section's scene, length, chords and
// transition, with Play from here, Loop section, Move up, Move down and Remove.
import { useState } from "react";
import type { ReactNode } from "react";
import { SCENE_LETTERS, SCENE_SLOTS, isEmptyScene } from "../../audio/sceneModel";
import type { SceneSlot } from "../../audio/sceneModel";
import { MAX_SECTION_BARS, MAX_SECTIONS, MAX_TOTAL_BARS, MIN_SECTION_BARS, moveSection, removeSection, resizeSection } from "../../audio/songTimeline";
import type { Song, SongRefusal } from "../../audio/songTimeline";
import { keepKnownMutes } from "../../audio/trackPlan";
import type { PadBank } from "../../audio/padBank";
import { sceneLabel } from "../../lib/sceneLabel";

export function songRefusalText(reason: SongRefusal): string {
  switch (reason) {
    case "too-many-sections":
      return `A song holds at most ${MAX_SECTIONS} sections.`;
    case "too-many-bars":
      return `A song holds at most ${MAX_TOTAL_BARS} bars in all. The old length stays.`;
    case "bad-length":
      return `A section is ${MIN_SECTION_BARS} to ${MAX_SECTION_BARS} whole bars. The old length stays.`;
  }
}

export interface SectionEditorProps {
  song: Song;
  index: number;
  slots: readonly SceneSlot[];
  banks: readonly PadBank[];
  loopSection: number | null;
  onSongChange(song: Song): void;
  onSelect(index: number): void;
  onPlayFrom(index: number): void;
  onLoopSection(index: number | null): void;
  announce(text: string): void;
  /** The selected Section's chords (Requirement 16). */
  chords?: ReactNode;
  /** The selected Section's transition (Requirement 19). */
  transition?: ReactNode;
}

export function SectionEditor(props: SectionEditorProps) {
  const { song, index, slots } = props;
  const section = song[index];
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  if (section === undefined) return null;
  const letter = SCENE_LETTERS[section.sceneIndex] ?? "?";
  const who = `section ${index + 1}, Scene ${letter}`;
  const change = (next: Song, text: string): void => {
    setMessage("");
    props.onSongChange(next);
    props.announce(text);
  };
  const commit = (): void => {
    if (draft === null) return;
    const v = /^\d+$/.test(draft.trim()) ? Number(draft.trim()) : Number.NaN;
    setDraft(null);
    const r = resizeSection(song, index, v);
    if (!r.ok) {
      setMessage(songRefusalText(r.reason));
      return;
    }
    if (r.song !== song) change(r.song, `Section ${index + 1} is ${v} bars`);
  };
  const looping = props.loopSection === index;
  return (
    <section className="se" aria-labelledby="se-title">
      <h3 className="se-title" id="se-title">
        Section {index + 1} of {song.length}
      </h3>
      <div className="se-row">
        <label className="pb-field">
          <span>Scene for section {index + 1}</span>
          <select
            value={String(section.sceneIndex)}
            onChange={(e) => {
              const sceneIndex = Number(e.currentTarget.value);
              const next = keepKnownMutes(
                song.map((s, i) => (i === index ? { ...s, sceneIndex } : s)),
                index,
                props.banks,
              );
              change(next, `Section ${index + 1} plays Scene ${SCENE_LETTERS[sceneIndex] ?? "?"}`);
            }}
          >
            {Array.from({ length: SCENE_SLOTS }, (_, i) => {
              const s = slots[i] ?? null;
              const l = SCENE_LETTERS[i] ?? "?";
              const text = s === null || isEmptyScene(s) ? `Scene ${l} (empty)` : sceneLabel(s.name, l).accessibleName;
              return (
                <option key={i} value={String(i)}>
                  {text}
                </option>
              );
            })}
          </select>
        </label>
        <label className="pb-field">
          <span>Bars in section {index + 1}</span>
          <input
            type="number"
            min={MIN_SECTION_BARS}
            max={MAX_SECTION_BARS}
            step={1}
            value={draft ?? String(section.bars)}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setDraft(null);
            }}
          />
        </label>
      </div>
      {props.chords}
      {props.transition}
      <div className="se-row">
        <button type="button" className="pb-btn" onClick={() => props.onPlayFrom(index)}>
          Play from here, {who}
        </button>
        <button
          type="button"
          className="pb-chip"
          aria-pressed={looping}
          onClick={() => {
            props.onLoopSection(looping ? null : index);
            props.announce(looping ? "Loop off" : `Looping ${who}`);
          }}
        >
          Loop section, {who}
        </button>
        <button
          type="button"
          className="pb-btn"
          disabled={index === 0}
          onClick={() => {
            change(moveSection(song, index, index - 1), `Moved ${who} up`);
            props.onSelect(index - 1);
          }}
        >
          Move up, {who}
        </button>
        <button
          type="button"
          className="pb-btn"
          disabled={index === song.length - 1}
          onClick={() => {
            change(moveSection(song, index, index + 1), `Moved ${who} down`);
            props.onSelect(index + 1);
          }}
        >
          Move down, {who}
        </button>
        <button
          type="button"
          className="pb-btn"
          onClick={() => {
            const next = removeSection(song, index);
            change(next, `Removed ${who}. ${next.length} sections.`);
            props.onSelect(Math.max(0, Math.min(index, next.length - 1)));
          }}
        >
          Remove, {who}
        </button>
      </div>
      <p className="pe-note" role="status">
        {message}
      </p>
    </section>
  );
}
