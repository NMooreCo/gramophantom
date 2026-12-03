// The Song_Shelf panel (song-shelf R1, R3, R11): the record's songs as one list with a roving
// tab stop, the actions on the Active_Song, inline rename and the Shelf_Status line with Undo.
// It holds no shelf state of its own; the caller passes rows and handlers (see useShelf).

import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { SHELF_CAP, SONG_NAME_MAX } from "../../audio/shelf";
import type { ShelfForm, ShelfRow } from "../../audio/shelf";
import type { ShelfOutcome } from "./useShelf";
import "./songshelf.css";

/** Rows the list shows before it scrolls inside itself (matches --shelf-list-h). */
const SHELF_VISIBLE_ROWS = 6;

/** What a handler may return: the outcome of a shelf action, or nothing. */
type Handled = ShelfOutcome | void;

export interface SongShelfProps {
  rows: readonly ShelfRow[];
  activeId: string | null;
  isFull: boolean;
  /** The Shelf_Status text; empty when there is nothing to say. */
  status: string;
  canUndo: boolean;
  undoName: string | null;
  /** Name of the Draft row, shown when no song is stored yet. */
  draftName?: string;
  onNew: () => Handled;
  onTake: () => Handled;
  onDuplicate: () => Handled;
  onRename: (raw: string) => Handled;
  onDelete: () => Handled;
  onUndo: () => Handled;
  onSwitch: (id: string) => Handled;
}

export const SHELF_FULL_TEXT = `The shelf is full (${SHELF_CAP} songs). Delete one to make room.`;

const DRAFT = "\u0000draft";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const FORM_TEXT: Record<Exclude<ShelfForm, null>, string> = {
  blues: "12-bar blues",
  aaba: "AABA",
  "verse-chorus": "Verse and chorus",
  starter: "Starter",
};

export function formLabel(form: ShelfForm): string {
  return form === null ? "No form set" : FORM_TEXT[form];
}

export function barsLabel(bars: number): string {
  return `${bars} ${bars === 1 ? "bar" : "bars"}`;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** A fixed-width local date and time such as "12 May, 14:05", with its machine-readable value. */
export function formatEdited(at: number): { text: string; iso: string } {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return { text: "unknown time", iso: "" };
  return {
    text: `${two(d.getDate())} ${MONTHS[d.getMonth()]}, ${two(d.getHours())}:${two(d.getMinutes())}`,
    iso: d.toISOString(),
  };
}

/** The Active_Song's name as text beside the Mode_Bar in Listen and Play (R1.9). */
export function ActiveSongName({ name }: { name: string }) {
  return (
    <span className="sh-now" title={name}>
      Song: {name}
    </span>
  );
}

export function SongShelf(props: SongShelfProps) {
  const { rows, activeId, isFull, status, canUndo, undoName, draftName = "Song 1" } = props;
  const headingId = useId();
  const fullId = useId();
  const nameId = useId();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");

  const isDraft = rows.length === 0;
  const ids = isDraft ? [DRAFT] : rows.map((r) => r.id);
  const current = isDraft ? DRAFT : activeId !== null && ids.includes(activeId) ? activeId : (ids[0] as string);
  const tabStop = focusId !== null && ids.includes(focusId) ? focusId : current;
  const active = rows.find((r) => r.id === current) ?? null;
  const activeName = active?.name ?? draftName;

  // A switch, add, delete or restore moves focus to the Active_Song's row (R11.6).
  useEffect(() => {
    if (pending === null) return;
    refs.current.get(pending)?.focus();
    setPending(null);
  }, [pending, rows, activeId]);

  useEffect(() => {
    if (renaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [renaming]);

  // Leaving the song being renamed (a switch, a delete) closes the field.
  useEffect(() => {
    setRenaming(false);
  }, [activeId]);

  const focusRowOf = (out: Handled, fallback: string | null): void => {
    const o = out as ShelfOutcome | undefined;
    if (o && !o.ok) return;
    const id = o ? o.id : fallback;
    setPending(id === null ? DRAFT : id);
  };

  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const to =
      e.key === "ArrowDown" ? Math.min(ids.length - 1, i + 1) : e.key === "ArrowUp" ? Math.max(0, i - 1) : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const id = ids[to] as string;
    setFocusId(id);
    refs.current.get(id)?.focus();
  };

  const startRename = (): void => {
    setDraft(activeName);
    setRenaming(true);
  };

  const commitRename = (): void => {
    const out = props.onRename(draft) as ShelfOutcome | undefined;
    if (out && !out.ok) return;
    setRenaming(false);
    setPending(current);
  };

  const cancelRename = (): void => {
    setRenaming(false);
    setPending(current);
  };

  const shown = status !== "" ? status : isFull ? SHELF_FULL_TEXT : "";
  const full = isFull ? { "aria-describedby": fullId } : {};
  const act = (label: string): string => `${label}, ${activeName}`;

  return (
    <section className="sh" aria-labelledby={headingId}>
      <div className="sh-head">
        <h3 id={headingId} className="sh-heading">
          Songs on this record
        </h3>
        <span className="sh-count">
          {rows.length} of {SHELF_CAP} songs
        </span>
      </div>

      <ul
        className="sh-list"
        role="list"
        aria-labelledby={headingId}
        style={{ "--sh-rows": Math.min(isDraft ? 1 : rows.length, SHELF_VISIBLE_ROWS) } as CSSProperties}
      >
        {(isDraft ? [null] : rows).map((row, i) => {
          const id = row === null ? DRAFT : row.id;
          const name = row === null ? draftName : row.name;
          const isActive = id === current;
          const edited = row === null ? null : formatEdited(row.editedAt);
          const meta =
            row === null
              ? "not saved yet"
              : `${formLabel(row.form)}, ${barsLabel(row.bars)}, edited ${edited?.text ?? ""}`;
          if (isActive && renaming && row !== null) {
            return (
              <li key={id} className="sh-row" data-active="true">
                <form
                  className="sh-rename"
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitRename();
                  }}
                >
                  <label className="sh-sr" htmlFor={nameId}>
                    New name for {name}
                  </label>
                  <input
                    id={nameId}
                    ref={inputRef}
                    className="sh-input"
                    type="text"
                    value={draft}
                    autoComplete="off"
                    aria-describedby={`${nameId}-hint`}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                  />
                  <span id={`${nameId}-hint`} className="sh-sr">
                    1 to {SONG_NAME_MAX} characters
                  </span>
                  <button type="submit" className="sh-btn">
                    Save
                  </button>
                  <button type="button" className="sh-btn" onClick={cancelRename}>
                    Cancel
                  </button>
                </form>
              </li>
            );
          }
          return (
            <li key={id} className="sh-row" data-active={isActive ? "true" : undefined}>
              <button
                type="button"
                className="sh-pick"
                ref={(el) => {
                  if (el) refs.current.set(id, el);
                  else refs.current.delete(id);
                }}
                tabIndex={id === tabStop ? 0 : -1}
                aria-current={isActive ? "true" : undefined}
                aria-label={`${name}, ${meta}`}
                onFocus={() => setFocusId(id)}
                onKeyDown={(e) => move(e, i)}
                onClick={() => {
                  if (isActive || row === null) return;
                  focusRowOf(props.onSwitch(row.id), row.id);
                }}
              >
                <span className="sh-name">{name}</span>
                <span className="sh-meta">
                  {row === null ? (
                    "not saved yet"
                  ) : (
                    <>
                      <span className="sh-meta-info">
                        {formLabel(row.form)} · {barsLabel(row.bars)}
                      </span>
                      <span className="sh-meta-time">
                        {" · "}
                        <time dateTime={edited?.iso}>{edited?.text}</time>
                      </span>
                    </>
                  )}
                </span>
              </button>
              {isActive ? (
                <span className="sh-open" aria-hidden="true">
                  Open
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="sh-actions" role="group" aria-label={`Actions for ${activeName}`}>
        <button type="button" className="sh-btn" disabled={isFull} {...full} aria-label={act("New song")} onClick={() => focusRowOf(props.onNew(), null)}>
          New song
        </button>
        <button
          type="button"
          className="sh-btn sh-btn-primary"
          data-sh-take
          disabled={isFull}
          {...full}
          aria-label={act("Write another take")}
          onClick={() => focusRowOf(props.onTake(), null)}
        >
          Write another take
        </button>
        <button
          type="button"
          className="sh-btn"
          disabled={isFull || isDraft}
          {...full}
          aria-label={act("Duplicate")}
          onClick={() => focusRowOf(props.onDuplicate(), null)}
        >
          Duplicate
        </button>
        <button type="button" className="sh-btn" disabled={isDraft || renaming} aria-label={act("Rename")} onClick={startRename}>
          Rename
        </button>
        <button type="button" className="sh-btn" disabled={isDraft} aria-label={act("Delete")} onClick={() => focusRowOf(props.onDelete(), null)}>
          Delete
        </button>
      </div>

      <div className="sh-status">
        <p className="sh-status-text">{shown}</p>
        {canUndo ? (
          <button
            type="button"
            className="sh-btn"
            aria-label={`Undo, bring back ${undoName ?? "the last deleted song"}`}
            onClick={() => focusRowOf(props.onUndo(), null)}
          >
            Undo
          </button>
        ) : null}
      </div>
      {isFull ? (
        <span id={fullId} className="sh-sr">
          {SHELF_FULL_TEXT}
        </span>
      ) : null}
    </section>
  );
}
