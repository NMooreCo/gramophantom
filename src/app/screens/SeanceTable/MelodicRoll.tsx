// The melodic roll: a player-piano roll for one synth part. Cream paper, a punched hole for each
// note, beats of four steps with a stronger rule, and one amber playing column. Presentational:
// the part comes in as a prop and every edit goes out through onChange. One octave is shown at a
// time (12 chromatic rows, or the 7 scale rows when the part snaps to the record's key), highest
// note on top. The grid scrolls sideways inside its own container, so the page never does.

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { scaleRows } from "../../audio/scale.js";
import { outsideWindow } from "../../audio/rollWindow.js";
import { MAX_PITCH, MIN_PITCH, placeNote, removeNote, rollSteps, setVelocity } from "../../audio/rollNotes.js";
import type { RollNote, SynthPart } from "../../audio/rollNotes.js";
import type { RecordKey } from "../../audio/recordKey.js";
import "./melodicroll.css";

export interface MelodicRollProps {
  part: SynthPart;
  /** The record's key, or null when none is known (scale mode then shows every row). */
  recordKey?: RecordKey | null;
  /** The lowest MIDI note of the window, normally a C. */
  octaveBase: number;
  /** A step of the roll (0 to bars*16-1) to mark as playing, or null/absent for none. */
  playingStep?: number | null;
  onChange: (part: SynthPart) => void;
  /** Move the window by whole octaves: -1 or +1. */
  onOctave: (delta: number) => void;
  announce: (text: string) => void;
}

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const OCTAVE = 12;
const NAV_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
const NUDGES = [-10, -1, 1, 10] as const;

/** Sharp-only note name, octave numbering with C4 = 60. */
export function noteName(pitch: number): string {
  return `${NAMES[((pitch % OCTAVE) + OCTAVE) % OCTAVE]}${Math.floor(pitch / OCTAVE) - 1}`;
}

/** The rows of the window, highest first. */
export function windowRows(part: SynthPart, key: RecordKey | null, base: number): number[] {
  const lo = Math.max(MIN_PITCH, base);
  const hi = Math.min(MAX_PITCH, base + OCTAVE - 1);
  const all: number[] =
    part.snapMode === "scale" && key !== null ? scaleRows(key) : Array.from({ length: OCTAVE }, (_, i) => base + i);
  return all.filter((p) => p >= lo && p <= hi).reverse();
}

const canGoUp = (base: number): boolean => base + OCTAVE + OCTAVE - 1 <= MAX_PITCH;
const canGoDown = (base: number): boolean => base - OCTAVE >= MIN_PITCH;

function rangeText(base: number): string {
  const lo = Math.max(MIN_PITCH, base);
  const hi = Math.min(MAX_PITCH, base + OCTAVE - 1);
  return `${noteName(lo)} to ${noteName(hi)}`;
}

export function MelodicRoll({
  part,
  recordKey = null,
  octaveBase,
  playingStep = null,
  onChange,
  onOctave,
  announce,
}: MelodicRollProps) {
  const total = rollSteps(part.bars);
  const rows = windowRows(part, recordKey, octaveBase);
  const [cursor, setCursor] = useState({ row: 0, step: 0 });
  const cells = useRef(new Map<string, HTMLButtonElement>());

  const row = Math.min(cursor.row, Math.max(0, rows.length - 1));
  const step = Math.min(cursor.step, total - 1);
  const focusedPitch = rows[row];
  const column = playingStep === null ? null : ((playingStep % total) + total) % total;

  const noteAt = (s: number, pitch: number): RollNote | undefined =>
    part.notes.find((n) => n.step === s && n.pitch === pitch);
  const heldAt = (s: number, pitch: number): boolean =>
    part.notes.some((n) => n.pitch === pitch && s > n.step && s < n.step + n.length);
  const focusedNote = focusedPitch === undefined ? undefined : noteAt(step, focusedPitch);

  const toggle = (s: number, pitch: number): void => {
    const existing = noteAt(s, pitch);
    if (existing) {
      onChange(removeNote(part, s, pitch));
      announce(`${noteName(pitch)}, step ${s + 1}, off`);
    } else {
      onChange(placeNote(part, { pitch, step: s }, recordKey));
      announce(`${noteName(pitch)}, step ${s + 1}, on, velocity 96`);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, r: number, s: number): void => {
    if (!NAV_KEYS.has(event.key)) return;
    event.preventDefault();
    let nr = r;
    let ns = s;
    if (event.key === "ArrowUp") nr = Math.max(0, r - 1);
    else if (event.key === "ArrowDown") nr = Math.min(rows.length - 1, r + 1);
    else if (event.key === "ArrowLeft") ns = Math.max(0, s - 1);
    else if (event.key === "ArrowRight") ns = Math.min(total - 1, s + 1);
    else if (event.key === "Home") ns = 0;
    else ns = total - 1;
    setCursor({ row: nr, step: ns });
    cells.current.get(`${nr}:${ns}`)?.focus();
  };

  const octave = (delta: number): void => {
    const next = octaveBase + delta * OCTAVE;
    onOctave(delta);
    announce(`Octave ${delta > 0 ? "up" : "down"}, rows ${rangeText(next)}`);
  };

  // the-program R23.4: notes outside the window, and a jump to the nearest such octave.
  const outside = outsideWindow(part.notes, octaveBase);
  const jump = (base: number): void => {
    const delta = Math.round((base - octaveBase) / OCTAVE);
    if (delta === 0) return;
    onOctave(delta);
    announce(`Rows ${rangeText(octaveBase + delta * OCTAVE)}`);
  };

  const nudge = (delta: number): void => {
    if (!focusedNote || focusedPitch === undefined) return;
    onChange(setVelocity(part, focusedNote.step, focusedPitch, focusedNote.velocity + delta));
  };

  return (
    <div className="mr">
      <div className="mr-bar">
        <button type="button" className="mr-btn" onClick={() => octave(-1)} disabled={!canGoDown(octaveBase)}>
          Octave down
        </button>
        <span className="mr-range">{rangeText(octaveBase)}</span>
        <button type="button" className="mr-btn" onClick={() => octave(1)} disabled={!canGoUp(octaveBase)}>
          Octave up
        </button>
        {outside.above > 0 && outside.upTo !== null ? (
          <button type="button" className="mr-btn" onClick={() => jump(outside.upTo as number)}>
            {outside.above} {outside.above === 1 ? "note" : "notes"} above
          </button>
        ) : null}
        {outside.below > 0 && outside.downTo !== null ? (
          <button type="button" className="mr-btn" onClick={() => jump(outside.downTo as number)}>
            {outside.below} {outside.below === 1 ? "note" : "notes"} below
          </button>
        ) : null}
      </div>

      <div className="mr-scroll" role="region" aria-label="Melodic roll scroll area" tabIndex={0}>
        <div
          className="mr-grid"
          role="group"
          aria-label="Melodic roll"
          style={{ gridTemplateColumns: `var(--mr-label-w) repeat(${total}, 44px)` }}
        >
          <span className="mr-corner" aria-hidden="true" />
          {Array.from({ length: total }, (_, s) => (
            <span className="mr-num" data-beat={s % 4 === 0 ? "true" : undefined} aria-hidden="true" key={s}>
              {s + 1}
            </span>
          ))}
          {rows.map((pitch, r) => [
            <span className="mr-label" aria-hidden="true" key={`l${pitch}`}>
              {noteName(pitch)}
            </span>,
            ...Array.from({ length: total }, (_, s) => {
              const note = noteAt(s, pitch);
              const on = note !== undefined;
              const name = on
                ? `${noteName(pitch)}, step ${s + 1}, on, velocity ${note.velocity}`
                : `${noteName(pitch)}, step ${s + 1}, off`;
              const here = column === s;
              return (
                <button
                  key={`${pitch}:${s}`}
                  type="button"
                  role="checkbox"
                  className="mr-cell"
                  aria-checked={on}
                  aria-label={name}
                  data-on={on ? "true" : undefined}
                  data-held={!on && heldAt(s, pitch) ? "true" : undefined}
                  data-beat={s % 4 === 0 ? "true" : undefined}
                  data-playing={here ? "true" : undefined}
                  aria-current={here ? "step" : undefined}
                  tabIndex={row === r && step === s ? 0 : -1}
                  ref={(el) => {
                    const key = `${r}:${s}`;
                    if (el) cells.current.set(key, el);
                    else cells.current.delete(key);
                  }}
                  onFocus={() => {
                    if (cursor.row !== r || cursor.step !== s) setCursor({ row: r, step: s });
                  }}
                  onKeyDown={(e) => onKeyDown(e, r, s)}
                  onClick={() => toggle(s, pitch)}
                >
                  <span className="mr-hole" aria-hidden="true">
                    {on ? "\u25CF" : "\u25CB"}
                  </span>
                </button>
              );
            }),
          ])}
        </div>
      </div>

      <div className="mr-bar" role="group" aria-label="Note velocity">
        <label className="mr-field">
          <span>Velocity</span>
          <input
            type="number"
            className="mr-input"
            min={1}
            max={127}
            step={1}
            disabled={!focusedNote}
            value={focusedNote ? focusedNote.velocity : ""}
            onChange={(e) => {
              if (!focusedNote || focusedPitch === undefined) return;
              const v = e.currentTarget.valueAsNumber;
              if (Number.isFinite(v)) onChange(setVelocity(part, focusedNote.step, focusedPitch, v));
            }}
          />
        </label>
        {NUDGES.map((d) => (
          <button
            type="button"
            className="mr-btn"
            key={d}
            disabled={!focusedNote}
            aria-label={`Velocity ${d > 0 ? "plus" : "minus"} ${Math.abs(d)}`}
            onClick={() => nudge(d)}
          >
            {d > 0 ? `+${d}` : `${d}`}
          </button>
        ))}
      </div>
    </div>
  );
}
