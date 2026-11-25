// The Dance_Card: the Song's ordered Sections (Requirements 10.1 to 10.7, 10.12, 10.13, 10.17, 14.5, 14.7).
// Presentational: the Song and the Scenes live with the caller. Names are user text, never markup.

import { useState } from "react";
import type { DragEvent, KeyboardEvent, ReactNode } from "react";
import { isEmptyScene, SCENE_LETTERS, sceneLengthBars } from "../../audio/sceneModel.js";
import type { SceneSlot } from "../../audio/sceneModel.js";
import {
  addSection,
  MAX_SECTION_BARS,
  MAX_SECTIONS,
  MAX_TOTAL_BARS,
  MIN_SECTION_BARS,
  moveSection,
  removeSection,
  resizeSection,
} from "../../audio/songTimeline.js";
import type { Song, SongRefusal } from "../../audio/songTimeline.js";
import type { SongPlayerState } from "../../engine/songPlayer.js";
import "./dancecard.css";

export interface DanceCardProps {
  song: Song;
  slots: readonly SceneSlot[];
  selectedScene: number;
  playerState: SongPlayerState;
  onSongChange: (song: Song) => void;
  onPlaySong: () => void;
  onPlayFrom: (index: number) => void;
  onStopSong: () => void;
  onLoopSection: (index: number | null) => void;
  announce: (message: string) => void;
  /** Extra controls for the transport row, such as "Bounce song". Absent when there are none. */
  bounceSlot?: ReactNode;
}

function refusalText(reason: SongRefusal): string {
  switch (reason) {
    case "too-many-sections":
      return `A song holds at most ${MAX_SECTIONS} sections.`;
    case "too-many-bars":
      return `A song holds at most ${MAX_TOTAL_BARS} bars in all. The old length stays.`;
    case "bad-length":
      return `A section is ${MIN_SECTION_BARS} to ${MAX_SECTION_BARS} whole bars. The old length stays.`;
  }
}

export function DanceCard(props: DanceCardProps) {
  const { song, slots, selectedScene, playerState, announce } = props;
  const [message, setMessage] = useState("");
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const letterOf = (sceneIndex: number): string => SCENE_LETTERS[sceneIndex] ?? "?";
  const slotOf = (sceneIndex: number): SceneSlot => slots[sceneIndex] ?? null;
  const nameOf = (sceneIndex: number): string => slotOf(sceneIndex)?.name ?? "";
  const emptyOf = (sceneIndex: number): boolean => {
    const s = slotOf(sceneIndex);
    return s === null || isEmptyScene(s);
  };

  const clearDraft = (i: number): void => {
    setDrafts((d) => {
      const next = { ...d };
      delete next[i];
      return next;
    });
  };

  const add = (): void => {
    const slot = slotOf(selectedScene);
    const bars = slot === null || isEmptyScene(slot) ? 1 : sceneLengthBars(slot);
    const result = addSection(song, selectedScene, bars);
    if (!result.ok) {
      setMessage(refusalText(result.reason));
      return;
    }
    setMessage("");
    props.onSongChange(result.song);
    announce(`Added ${letterOf(selectedScene)}. ${result.song.length} sections.`);
  };

  const remove = (i: number): void => {
    const section = song[i];
    if (section === undefined) return;
    const next = removeSection(song, i);
    setMessage("");
    setDrafts({});
    props.onSongChange(next);
    announce(`Removed ${letterOf(section.sceneIndex)}. ${next.length} sections.`);
  };

  const move = (from: number, to: number): void => {
    const section = song[from];
    if (section === undefined || from === to) return;
    const next = moveSection(song, from, to);
    if (next === song) return;
    setMessage("");
    setDrafts({});
    props.onSongChange(next);
    announce(`Moved ${letterOf(section.sceneIndex)} to position ${to + 1} of ${song.length}`);
  };

  const commitBars = (i: number): void => {
    const draft = drafts[i];
    if (draft === undefined) return;
    const text = draft.trim();
    const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    const result = resizeSection(song, i, value);
    clearDraft(i);
    if (!result.ok) {
      setMessage(refusalText(result.reason));
      return;
    }
    setMessage("");
    if (result.song !== song) props.onSongChange(result.song);
  };

  const onDragStart = (e: DragEvent<HTMLLIElement>, i: number): void => {
    setDragFrom(i);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(i));
  };
  const onDragOver = (e: DragEvent<HTMLLIElement>, i: number): void => {
    if (dragFrom === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOver !== i) setDragOver(i);
  };
  const onDrop = (e: DragEvent<HTMLLIElement>, i: number): void => {
    e.preventDefault();
    const from = dragFrom;
    setDragFrom(null);
    setDragOver(null);
    if (from !== null) move(from, i);
  };
  const onDragEnd = (): void => {
    setDragFrom(null);
    setDragOver(null);
  };

  const rows = song.map((section, i) => {
    const letter = letterOf(section.sceneIndex);
    const name = nameOf(section.sceneIndex);
    const playing = playerState.playing && playerState.sectionIndex === i;
    const looping = playerState.loopSection === i;
    const pct = playing ? Math.min(100, Math.max(0, (playerState.barInSection / section.bars) * 100)) : 0;
    const label = `section ${i + 1}, ${letter}`;
    const draft = drafts[i];
    return (
      <li
        key={i}
        className="dc-row"
        draggable
        aria-current={playing ? "true" : undefined}
        data-playing={playing}
        data-dragover={dragOver === i && dragFrom !== i}
        onDragStart={(e) => onDragStart(e, i)}
        onDragOver={(e) => onDragOver(e, i)}
        onDrop={(e) => onDrop(e, i)}
        onDragEnd={onDragEnd}
      >
        <span className="dc-pos">{i + 1}</span>
        <span className="dc-scene">
          <span className="dc-letter">{letter}</span>
          {name !== "" ? <span className="dc-name">{name}</span> : null}
          {emptyOf(section.sceneIndex) ? <span className="dc-mark">empty scene</span> : null}
        </span>
        <label className="dc-field">
          <span className="dc-label">{`Bars, ${label}`}</span>
          <input
            className="dc-input"
            type="text"
            inputMode="numeric"
            value={draft ?? String(section.bars)}
            onChange={(e) => setDrafts((d) => ({ ...d, [i]: e.target.value }))}
            onBlur={() => commitBars(i)}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === "Enter") commitBars(i);
              else if (e.key === "Escape") clearDraft(i);
            }}
          />
        </label>
        <div className="dc-actions">
          <button
            type="button"
            className="dc-btn"
            disabled={i === 0}
            aria-label={`Move up ${label}`}
            onClick={() => move(i, i - 1)}
          >
            Move up
          </button>
          <button
            type="button"
            className="dc-btn"
            disabled={i === song.length - 1}
            aria-label={`Move down ${label}`}
            onClick={() => move(i, i + 1)}
          >
            Move down
          </button>
          <button type="button" className="dc-btn" aria-label={`Play from ${label}`} onClick={() => props.onPlayFrom(i)}>
            Play from here
          </button>
          <button
            type="button"
            className="dc-btn"
            aria-pressed={looping}
            aria-label={`Loop ${label}`}
            onClick={() => props.onLoopSection(looping ? null : i)}
          >
            Loop section
          </button>
          <button type="button" className="dc-btn" aria-label={`Remove ${label}`} onClick={() => remove(i)}>
            Remove
          </button>
        </div>
        {playing ? (
          <span className="dc-track" aria-hidden="true">
            <span className="dc-playhead" style={{ width: `${pct}%` }} />
          </span>
        ) : null}
      </li>
    );
  });

  return (
    <section className="dc" aria-label="Dance card">
      <div className="dc-bar" role="group" aria-label="Song transport">
        <button type="button" className="dc-btn" onClick={props.onPlaySong} disabled={song.length === 0}>
          Play song
        </button>
        <button type="button" className="dc-btn" onClick={props.onStopSong} disabled={!playerState.playing}>
          Stop
        </button>
        <button type="button" className="dc-btn" onClick={add}>
          Add section
        </button>
        {props.bounceSlot ?? null}
      </div>
      {message !== "" ? (
        <p className="dc-note dc-warn" role="alert">
          {message}
        </p>
      ) : null}
      {song.length === 0 ? (
        <p className="dc-note">No sections yet. Pick a scene and add it.</p>
      ) : (
        <ol className="dc-list" aria-label="Sections">
          {rows}
        </ol>
      )}
    </section>
  );
}
