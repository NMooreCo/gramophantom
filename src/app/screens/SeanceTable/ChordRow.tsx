// The Chord_Row (the-program R16.2 to R16.5): one cell per Bar, aligned with each Section's column.
// Arrow keys move between the cells of the whole row, 1 to 7 set the chord of that degree, Shift and 7
// sets V7, and Enter opens the list of the 8 chords.
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { CHORDS, chordLabel, chordsOf } from "../../audio/chords";
import type { Chord } from "../../audio/chords";
import type { RecordKey } from "../../audio/recordKey";
import type { Section } from "../../audio/songTimeline";

export const NO_KEY_NOTE = "No key known for this record, chords are in C";

export interface ChordCellsProps {
  section: Section;
  index: number;
  recordKey: RecordKey | null;
  /** True for the first cell of the whole row: the one tab stop. */
  first: boolean;
  onSet(bar: number, chord: Chord): void;
}

export function chordCellName(index: number, bar: number, chord: Chord, key: RecordKey | null): string {
  return `Chord, section ${index + 1}, bar ${bar + 1}: ${chordLabel(chord, key).name}`;
}

function moveFocus(from: HTMLElement, dir: 1 | -1 | "home" | "end"): void {
  const grid = from.closest(".pg-grid") ?? from.ownerDocument;
  const all = Array.from(grid.querySelectorAll<HTMLElement>(".cr-cell"));
  const i = all.indexOf(from);
  const to = dir === "home" ? 0 : dir === "end" ? all.length - 1 : Math.min(all.length - 1, Math.max(0, i + dir));
  const el = all[to];
  if (el === undefined) return;
  for (const c of all) c.tabIndex = -1;
  el.tabIndex = 0;
  el.focus();
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

export function ChordCells({ section, index, recordKey, first, onSet }: ChordCellsProps) {
  const chords = chordsOf(section);
  const [open, setOpen] = useState<number | null>(null);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, bar: number): void => {
    const d = /^Digit([1-7])$/.exec(e.code);
    if (d !== null) {
      e.preventDefault();
      onSet(bar, e.shiftKey && d[1] === "7" ? "V7" : (d[1] as Chord));
      return;
    }
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? "home" : e.key === "End" ? "end" : null;
    if (dir !== null) {
      e.preventDefault();
      moveFocus(e.currentTarget, dir);
    }
  };
  return (
    <div className="cr">
      {chords.map((c, bar) =>
        open === bar ? (
          <select
            key={bar}
            className="cr-select"
            aria-label={chordCellName(index, bar, c, recordKey)}
            value={c}
            autoFocus
            onChange={(e) => {
              onSet(bar, e.currentTarget.value as Chord);
              setOpen(null);
            }}
            onBlur={() => setOpen(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(null);
            }}
          >
            {CHORDS.map((ch) => {
              const l = chordLabel(ch, recordKey);
              return (
                <option key={ch} value={ch}>
                  {l.name} ({l.degree})
                </option>
              );
            })}
          </select>
        ) : (
          <button
            key={bar}
            type="button"
            className="cr-cell"
            tabIndex={first && bar === 0 ? 0 : -1}
            aria-label={chordCellName(index, bar, c, recordKey)}
            aria-haspopup="listbox"
            onClick={() => setOpen(bar)}
            onKeyDown={(e) => onKey(e, bar)}
          >
            <span className="cr-name" aria-hidden="true">
              {chordLabel(c, recordKey).name}
            </span>
            <span className="cr-degree" aria-hidden="true">
              {chordLabel(c, recordKey).degree}
            </span>
          </button>
        ),
      )}
    </div>
  );
}
