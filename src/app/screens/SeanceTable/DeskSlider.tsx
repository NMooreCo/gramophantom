import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { stepValue } from "../../audio/deskKeys.js";
import type { DeskControl } from "../../audio/deskKeys.js";
import { LEVEL_FLOOR, LEVEL_STEP, LEVEL_STOPS, PAN_MAX, PAN_MIN, SEND_MAX, SEND_MIN, snapWhole } from "../../audio/deskModel.js";
import "./mixpanel.css";

// The Mixing_Desk's slider (Requirements 2, 13, 14): a role="slider" element that takes a Tab stop, steps with
// the pure `stepValue` keys and drags with the pointer. The Level fader is vertical; Pan and Room_Send are
// horizontal. The component keeps no value of its own: the caller holds the draft and passes it back in.
//
// Gestures, reported through three callbacks:
//   onPreview(v)  every step of a drag or key run (apply to the engine, save nothing, announce nothing)
//   onCommit(v)   one completed gesture: pointer release, a key run that ends (blur or 600 ms with no key),
//                 or Home (always its own gesture)
//   onCancel()    Escape, or a pointer cancel, or a drag that ended where it began: restore, save nothing

/** A key run ends this long after its last key (R13.8). */
export const KEY_RUN_MS = 600;

const FINITE_STOPS = LEVEL_STOPS - 1;

/** Fader position 0 (bottom, minus infinity) to 1 (top, +6 dB) of a Level. */
export function levelFraction(db: number): number {
  if (db === Number.NEGATIVE_INFINITY || Number.isNaN(db)) return 0;
  const index = Math.round((Math.max(LEVEL_FLOOR, db) - LEVEL_FLOOR) / LEVEL_STEP) + 1;
  return Math.min(1, index / FINITE_STOPS);
}

/** The Level stop nearest a fader position: 0 is minus infinity, 1 is +6 dB. */
export function levelAtFraction(fraction: number): number {
  const f = Number.isNaN(fraction) ? 0 : Math.min(1, Math.max(0, fraction));
  const index = Math.round(f * FINITE_STOPS);
  return index === 0 ? Number.NEGATIVE_INFINITY : LEVEL_FLOOR + (index - 1) * LEVEL_STEP;
}

function range(control: DeskControl): { min: number; max: number } {
  return control === "pan" ? { min: PAN_MIN, max: PAN_MAX } : { min: SEND_MIN, max: SEND_MAX };
}

/** Position 0 to 1 of a value on its control. */
export function fractionOf(control: DeskControl, value: number): number {
  if (control === "level") return levelFraction(value);
  const { min, max } = range(control);
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** The value nearest a position 0 to 1 on a control. */
export function valueAtFraction(control: DeskControl, fraction: number): number {
  if (control === "level") return levelAtFraction(fraction);
  const { min, max } = range(control);
  return snapWhole(min + Math.min(1, Math.max(0, fraction)) * (max - min), min, max);
}

export interface DeskSliderProps {
  control: DeskControl;
  /** The value to show: the stored value, or the draft while a gesture is open. */
  value: number;
  /** The accessible name, for example "Voice level". */
  label: string;
  /** The spoken value for `aria-valuetext`, for example "Voice level, minus 3.5 decibels". */
  valueText: string;
  /** Shown as `aria-disabled`; the slider stays in the Tab order and ignores every key and pointer. */
  disabled?: boolean;
  /** The id of the element that states why the slider is disabled. */
  describedBy?: string;
  onPreview(value: number): void;
  onCommit(value: number): void;
  onCancel(): void;
}

export function DeskSlider({ control, value, label, valueText, disabled = false, describedBy, onPreview, onCommit, onCancel }: DeskSliderProps) {
  const vertical = control === "level";
  const rootRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLSpanElement | null>(null);
  const live = useRef(value);
  const start = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const calls = useRef({ onPreview, onCommit, onCancel });
  calls.current = { onPreview, onCommit, onCancel };
  if (start.current === null) live.current = value;

  const clearTimer = (): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  /** Ends an open key run as one completed gesture. */
  const endRun = (): void => {
    clearTimer();
    if (start.current === null || drag.current !== null) return;
    const from = start.current;
    start.current = null;
    if (live.current === from) calls.current.onCancel();
    else calls.current.onCommit(live.current);
  };

  useEffect(
    () => () => {
      // Unmount ends the run the way losing focus does.
      endRun();
    },
    [],
  );

  const preview = (next: number): void => {
    if (next === live.current) return;
    live.current = next;
    calls.current.onPreview(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape") {
      if (start.current === null) return;
      e.preventDefault();
      clearTimer();
      start.current = null;
      drag.current = null;
      setDragging(false);
      calls.current.onCancel();
      return;
    }
    const next = stepValue(control, live.current, e.key);
    if (next === null) return;
    e.preventDefault();
    if (e.key === "Home") {
      endRun();
      live.current = next;
      calls.current.onCommit(next);
      return;
    }
    if (start.current === null) start.current = live.current;
    preview(next);
    clearTimer();
    timer.current = setTimeout(endRun, KEY_RUN_MS);
  };

  const fromPointer = (e: PointerEvent<HTMLDivElement>): number | null => {
    const root = rootRef.current;
    if (root === null) return null;
    const r = root.getBoundingClientRect();
    const cap = capRef.current?.getBoundingClientRect();
    const size = vertical ? r.height : r.width;
    const capSize = cap === undefined ? 0 : vertical ? cap.height : cap.width;
    const travel = size - capSize;
    if (!(travel > 0)) return null;
    const along = vertical ? r.bottom - e.clientY - capSize / 2 : e.clientX - r.left - capSize / 2;
    return valueAtFraction(control, along / travel);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    endRun();
    const next = fromPointer(e);
    if (next === null) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = e.pointerId;
    start.current = live.current;
    setDragging(true);
    preview(next);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag.current !== e.pointerId) return;
    const next = fromPointer(e);
    if (next !== null) preview(next);
  };
  const finish = (cancelled: boolean): void => {
    const from = start.current;
    drag.current = null;
    start.current = null;
    setDragging(false);
    if (from === null) return;
    if (cancelled || live.current === from) calls.current.onCancel();
    else calls.current.onCommit(live.current);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag.current === e.pointerId) finish(false);
  };
  const onPointerCancel = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag.current === e.pointerId) finish(true);
  };

  const range_ = range(control);
  const now = control === "level" ? (value === Number.NEGATIVE_INFINITY ? LEVEL_FLOOR - LEVEL_STEP : value) : value;
  return (
    <div
      ref={rootRef}
      className={vertical ? "mx-slider mx-slider-v" : "mx-slider mx-slider-h"}
      data-control={control}
      data-dragging={dragging ? "true" : undefined}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={control === "level" ? LEVEL_FLOOR - LEVEL_STEP : range_.min}
      aria-valuemax={control === "level" ? 6 : range_.max}
      aria-valuenow={now}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      aria-describedby={disabled ? describedBy : undefined}
      style={{ "--mx-pos": fractionOf(control, value) } as CSSProperties}
      onKeyDown={onKeyDown}
      onBlur={endRun}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <span className="mx-slider-groove" aria-hidden="true" />
      <span ref={capRef} className="mx-slider-cap" aria-hidden="true" />
    </div>
  );
}

export interface DeskNumberFieldProps {
  /** The accessible name, for example "Voice level, type a value". */
  label: string;
  /** The idle display form, for example "-3.5 dB". */
  text: string;
  /** What the field holds while it is edited, for example "-3.5": a bare number or "-inf". */
  editText: string;
  /** The typed text to a snapped value, or null when refused (the stored value stays). */
  parse(text: string): number | null;
  onCommit(value: number): void;
  disabled?: boolean;
  describedBy?: string;
}

/** The typed entry beside a slider: Enter commits as one gesture, Escape and blur restore with no save. */
export function DeskNumberField({ label, text, editText, parse, onCommit, disabled = false, describedBy }: DeskNumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="mx-field"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-disabled={disabled || undefined}
      aria-describedby={disabled ? describedBy : undefined}
      readOnly={disabled}
      value={draft ?? text}
      onFocus={(e) => {
        if (disabled) return;
        setDraft(editText);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        if (!disabled) setDraft(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (disabled || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key === "Enter") {
          e.preventDefault();
          const v = parse(draft ?? text);
          if (v === null) {
            setDraft(editText);
            e.currentTarget.select();
            return;
          }
          setDraft(null);
          onCommit(v);
        } else if (e.key === "Escape") {
          e.preventDefault();
          setDraft(null);
        }
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
