// The Scene strip: 8 tabs A to H plus Duplicate, Rename, Clear, Delete and Undo
// (Requirements 2.1, 2.2, 2.8 to 2.11, 2.13, 14.4, 14.7). Presentational: the Scenes live with the caller.
// Names are user text and render as text, never markup.

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { isEmptyScene, MAX_NAME, SCENE_LETTERS, SCENE_SLOTS } from "../../audio/sceneModel.js";
import type { RenameRefusal, SceneSlot } from "../../audio/sceneModel.js";
import { sceneLabel } from "../../lib/sceneLabel.js";
import "./scenestrip.css";

export type RenameOutcome = { ok: true } | { ok: false; reason: RenameRefusal };
/** "full" means no slot is empty: the strip then asks which Scene to replace. */
export type DuplicateOutcome = "done" | "full";

export interface SceneStripProps {
  slots: readonly SceneSlot[];
  selected: number;
  pending: number | null;
  canUndo: boolean;
  undoLabel: string;
  onSelect: (index: number) => void;
  onDuplicate: () => DuplicateOutcome;
  onDuplicateInto: (index: number) => void;
  onRename: (name: string) => RenameOutcome;
  onClear: () => void;
  onDelete: () => void;
  onUndo: () => void;
  /** Extra controls for the actions row, such as "Bounce scene". Absent when there are none. */
  bounceSlot?: ReactNode;
}

function refusalText(reason: RenameRefusal, length: number): string {
  return reason === "too-long"
    ? `A scene name can be at most ${MAX_NAME} characters. This one has ${length}. The old name stays.`
    : "Give the scene a name of 1 to 24 characters. The old name stays.";
}

export function SceneStrip(props: SceneStripProps) {
  const { slots, selected, pending, canUndo, undoLabel } = props;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [choosing, setChoosing] = useState(false);
  const fieldId = useId();
  const noteId = useId();

  // A different Scene selected: drop the open rename and slot choice.
  useEffect(() => {
    setRenaming(false);
    setChoosing(false);
    setMessage("");
  }, [selected]);

  const slotAt = (i: number): SceneSlot => slots[i] ?? null;
  const nameOf = (i: number): string => slotAt(i)?.name ?? "";
  const isEmpty = (i: number): boolean => {
    const s = slotAt(i);
    return s === null || isEmptyScene(s);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % SCENE_SLOTS;
    else if (e.key === "ArrowLeft") next = (i + SCENE_SLOTS - 1) % SCENE_SLOTS;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SCENE_SLOTS - 1;
    if (next < 0) return;
    e.preventDefault();
    props.onSelect(next);
    tabRefs.current[next]?.focus();
  };

  const startRename = (): void => {
    setDraft(nameOf(selected));
    setMessage("");
    setChoosing(false);
    setRenaming(true);
  };

  const commitRename = (): void => {
    const length = Array.from(draft.trim()).length;
    if (length > MAX_NAME) {
      setMessage(refusalText("too-long", length));
      return;
    }
    const result = props.onRename(draft);
    if (result.ok) {
      setRenaming(false);
      setMessage("");
    } else {
      setMessage(refusalText(result.reason, length));
    }
  };

  const onDuplicate = (): void => {
    setRenaming(false);
    if (props.onDuplicate() === "full") {
      setChoosing(true);
    }
  };

  const pickTarget = (i: number): void => {
    setChoosing(false);
    props.onDuplicateInto(i);
  };

  const tabs = [];
  for (let i = 0; i < SCENE_SLOTS; i++) {
    const letter = SCENE_LETTERS[i] as string;
    const empty = isEmpty(i);
    const waiting = pending === i;
    const label = sceneLabel(nameOf(i) === "" ? letter : nameOf(i), letter);
    tabs.push(
      <button
        key={letter}
        ref={(el) => {
          tabRefs.current[i] = el;
        }}
        type="button"
        role="tab"
        id={`ss-tab-${letter}`}
        aria-label={label.accessibleName}
        className="ss-tab"
        aria-selected={i === selected}
        tabIndex={i === selected ? 0 : -1}
        data-empty={empty}
        data-pending={waiting}
        onClick={() => props.onSelect(i)}
        onKeyDown={(e) => onKeyDown(e, i)}
      >
        <span className="ss-letter">{label.text}</span>
        {empty ? <span className="ss-mark">empty</span> : null}
        {waiting ? <span className="ss-wait">waiting for the bar</span> : null}
      </button>,
    );
  }

  return (
    <div className="ss">
      <div className="ss-tabs" role="tablist" aria-label="Scenes">
        {tabs}
      </div>

      <div className="ss-row" role="group" aria-label="Scene actions">
        <button type="button" className="ss-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button type="button" className="ss-btn" onClick={startRename} aria-expanded={renaming}>
          Rename
        </button>
        <button type="button" className="ss-btn" onClick={props.onClear}>
          Clear
        </button>
        <button type="button" className="ss-btn" onClick={props.onDelete}>
          Delete
        </button>
        <button type="button" className="ss-btn" onClick={props.onUndo} disabled={!canUndo}>
          {canUndo && undoLabel !== "" ? `Undo ${undoLabel}` : "Undo"}
        </button>
        {props.bounceSlot ?? null}
      </div>

      {renaming ? (
        <form
          className="ss-row"
          onSubmit={(e) => {
            e.preventDefault();
            commitRename();
          }}
        >
          <label className="ss-field" htmlFor={fieldId}>
            <span className="ss-label">Scene name</span>
            <input
              id={fieldId}
              className="ss-input"
              type="text"
              value={draft}
              aria-invalid={message !== ""}
              aria-describedby={message !== "" ? noteId : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                setMessage("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setRenaming(false);
                  setMessage("");
                }
              }}
            />
          </label>
          <button type="submit" className="ss-btn">
            Save name
          </button>
          <button
            type="button"
            className="ss-btn"
            onClick={() => {
              setRenaming(false);
              setMessage("");
            }}
          >
            Cancel
          </button>
        </form>
      ) : null}

      {message !== "" ? (
        <p className="ss-note ss-warn" id={noteId} role="alert">
          {message}
        </p>
      ) : null}

      {choosing ? (
        <div className="ss-ask" role="group" aria-label="Duplicate over which scene?">
          <p className="ss-note">Duplicate over which scene?</p>
          <div className="ss-row">
            {SCENE_LETTERS.map((letter, i) => (
              <button
                key={letter}
                type="button"
                className="ss-btn"
                onClick={() => pickTarget(i)}
                aria-label={"Duplicate over " + sceneLabel(nameOf(i) === "" ? letter : nameOf(i), letter).accessibleName}
              >
                {letter}
              </button>
            ))}
            <button type="button" className="ss-btn" onClick={() => setChoosing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
