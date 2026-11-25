// The Dance_Card: the Song's ordered Sections (Requirements 10.1 to 10.7, 10.12, 10.13, 10.17, 14.5, 14.7).
// Presentational: the Song and the Scenes live with the caller. Names are user text, never markup.

import { useEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { StarterConfirm } from "./StarterConfirm.js";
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
  setSectionOverrides,
} from "../../audio/songTimeline.js";
import type { SectionOverrides, Song, SongRefusal } from "../../audio/songTimeline.js";
import { hashSeed } from "../../audio/prng.js";
import type { SongPlayerState } from "../../engine/songPlayer.js";
import { sceneLabel } from "../../lib/sceneLabel.js";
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
  /** Builds the starter. When absent, the starter controls are not shown. A confirmation comes first if anything has content. */
  onSummonStarter?: () => void;
  /** Receives the "Play song" button, so the caller can move focus to it. */
  playSongRef?: Ref<HTMLButtonElement>;
  /** Names a Patch for the "Mute part" toggles. When absent, or when it returns null, the part reads "no patch". */
  patchName?: (patchId: string) => string | null;
}

/** The "More" menu of Dance_Card actions: a button that opens a menu of items. */
function MoreMenu({ items }: { items: readonly { label: string; onChoose: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focusAt, setFocusAt] = useState(0);

  useEffect(() => {
    if (open) itemRefs.current[focusAt]?.focus();
  }, [open, focusAt]);

  const close = (): void => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocusAt(e.key === "ArrowDown" ? 0 : items.length - 1);
      setOpen(true);
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const n = items.length;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusAt((i) => (i + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusAt((i) => (i - 1 + n) % n);
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocusAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setFocusAt(n - 1);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="dc-more">
      <button
        ref={buttonRef}
        type="button"
        className="dc-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setFocusAt(0);
          setOpen((o) => !o);
        }}
        onKeyDown={onButtonKey}
      >
        More
      </button>
      {open ? (
        <div className="dc-menu" role="menu" aria-label="More" onKeyDown={onMenuKey}>
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              className="dc-btn"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                item.onChoose();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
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
  const [confirming, setConfirming] = useState<"more" | "empty" | null>(null);
  const [optionsOpen, setOptionsOpen] = useState<number | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  const summon = props.onSummonStarter;
  const hasContent = slots.some((s) => s !== null && !isEmptyScene(s)) || song.length > 0;
  const askStarter = (from: "more" | "empty"): void => {
    if (summon === undefined) return;
    if (hasContent) setConfirming(from);
    else summon();
  };
  const cancelStarter = (): void => {
    const from = confirming;
    setConfirming(null);
    const sel = from === "more" ? "[aria-haspopup]" : "[data-dc-starter]";
    rootRef.current?.querySelector<HTMLElement>(sel)?.focus();
  };
  const replaceStarter = (): void => {
    setConfirming(null);
    summon?.();
  };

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

  // Overrides are an ordinary edit: they go through onSongChange and are not part of the Scene Undo.
  // Turning drums off keeps a stored fill Seed; sectionBarPlan lets drumsOff win, and turning drums on brings it back.
  const changeOverrides = (i: number, patch: (o: SectionOverrides) => SectionOverrides, what: string): void => {
    const section = song[i];
    if (section === undefined) return;
    const next = setSectionOverrides(song, i, patch(section.overrides ?? {}));
    if (next !== song) props.onSongChange(next);
    announce(`Section ${i + 1}, ${letterOf(section.sceneIndex)}: ${what}`);
  };

  const remove = (i: number): void => {
    const section = song[i];
    if (section === undefined) return;
    const next = removeSection(song, i);
    setMessage("");
    setDrafts({});
    setOptionsOpen(null);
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
    setOptionsOpen(null);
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
    const sceneText = sceneLabel(name === "" ? letter : name, letter).text;
    const open = optionsOpen === i;
    const ov = section.overrides;
    const drumsOn = ov?.drumsOff !== true;
    const fillOn = ov?.fill !== undefined;
    const sceneParts = slotOf(section.sceneIndex)?.parts ?? [];
    const panelId = `dc-options-${i}`;
    const hintId = `dc-fill-hint-${i}`;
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
          <span className="dc-letter">{sceneLabel(name === "" ? letter : name, letter).text}</span>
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
          <button
            type="button"
            className="dc-btn"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            aria-label={`Options for section ${i + 1}, ${sceneText}`}
            onClick={() => setOptionsOpen(open ? null : i)}
          >
            Options
          </button>
          <button type="button" className="dc-btn" aria-label={`Remove ${label}`} onClick={() => remove(i)}>
            Remove
          </button>
        </div>
        {open ? (
          <div className="dc-options" id={panelId} role="group" aria-label={`Section options, ${label}`}>
            <button
              type="button"
              className="dc-btn"
              aria-pressed={drumsOn}
              onClick={() =>
                changeOverrides(
                  i,
                  (o) => {
                    const { drumsOff: _d, ...rest } = o;
                    return drumsOn ? { ...rest, drumsOff: true } : rest;
                  },
                  drumsOn ? "drums off" : "drums on",
                )
              }
            >
              Drums
            </button>
            {sceneParts.map((part, k) => {
              const muted = ov?.mutedParts?.includes(k) === true;
              const patch = props.patchName?.(part.patchId) ?? "no patch";
              return (
                <button
                  key={k}
                  type="button"
                  className="dc-btn"
                  aria-pressed={muted}
                  onClick={() =>
                    changeOverrides(
                      i,
                      (o) => {
                        const rest = (o.mutedParts ?? []).filter((p) => p !== k);
                        return { ...o, mutedParts: muted ? rest : [...rest, k] };
                      },
                      muted ? `part ${k + 1} unmuted` : `part ${k + 1} muted`,
                    )
                  }
                >
                  {`Mute part ${k + 1}, ${patch}`}
                </button>
              );
            })}
            <button
              type="button"
              className="dc-btn"
              aria-pressed={fillOn}
              disabled={!drumsOn}
              aria-describedby={drumsOn ? undefined : hintId}
              onClick={() =>
                changeOverrides(
                  i,
                  (o) => {
                    const { fill: _f, ...rest } = o;
                    return fillOn ? rest : { ...rest, fill: hashSeed(i, section.sceneIndex) };
                  },
                  fillOn ? "fill on last bar off" : "fill on last bar on",
                )
              }
            >
              Fill on last bar
            </button>
            {drumsOn ? null : (
              <span className="dc-note" id={hintId}>
                Turn drums on to add a fill.
              </span>
            )}
          </div>
        ) : null}
        {playing ? (
          <span className="dc-track" aria-hidden="true">
            <span className="dc-playhead" style={{ width: `${pct}%` }} />
          </span>
        ) : null}
      </li>
    );
  });

  return (
    <section className="dc" aria-label="Dance card" ref={rootRef}>
      <div className="dc-bar" role="group" aria-label="Song transport">
        <button
          ref={props.playSongRef}
          type="button"
          className="dc-btn"
          onClick={props.onPlaySong}
          disabled={song.length === 0}
        >
          Play song
        </button>
        <button type="button" className="dc-btn" onClick={props.onStopSong} disabled={!playerState.playing}>
          Stop
        </button>
        <button type="button" className="dc-btn" onClick={add}>
          Add section
        </button>
        {props.bounceSlot ?? null}
        {summon !== undefined ? (
          <MoreMenu items={[{ label: "Summon a starter", onChoose: () => askStarter("more") }]} />
        ) : null}
      </div>
      {message !== "" ? (
        <p className="dc-note dc-warn" role="alert">
          {message}
        </p>
      ) : null}
      {song.length === 0 ? (
        <>
          <p className="dc-note">Add a section: pick a scene and how many bars.</p>
          {summon !== undefined ? (
            <div>
              <button type="button" className="dc-btn" data-dc-starter onClick={() => askStarter("empty")}>
                Summon a starter
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <ol className="dc-list" aria-label="Sections">
          {rows}
        </ol>
      )}
      {confirming !== null ? <StarterConfirm onReplace={replaceStarter} onCancel={cancelStarter} /> : null}
    </section>
  );
}
