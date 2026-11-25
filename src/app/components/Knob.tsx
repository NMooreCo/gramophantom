// A bakelite Knob (the-program R25): role="slider" with arrows, Page Up, Page Down, Home and End,
// a vertical pointer drag (Shift for fine moves), and a value field for typed entry.
import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { KNOB_KEYS, angleOf, clampValue, formatValue, keyStep, parseTyped, positionOf, valueAt } from "../audio/knobScale";
import type { KnobKey, KnobSpec } from "../audio/knobScale";
import "./knob.css";

export interface KnobProps {
  /** The visible and accessible name, for example "Pitch" or "Pad 9 pitch". */
  label: string;
  /** A shorter caption under the Knob; defaults to the label. */
  caption?: string;
  spec: KnobSpec;
  value: number;
  onChange(value: number): void;
  disabled?: boolean;
}

const DRAG_PX = 200;

export function Knob({ label, caption, spec, value, onChange, disabled = false }: KnobProps) {
  const v = clampValue(spec, value);
  const pos = positionOf(spec, v);
  const text = formatValue(spec, v);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const drag = useRef<{ y: number; pos: number; id: number } | null>(null);
  const id = useRef(`knob-${Math.random().toString(36).slice(2, 9)}`).current;

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || !(KNOB_KEYS as readonly string[]).includes(e.key)) return;
    e.preventDefault();
    const next = keyStep(spec, v, e.key as KnobKey);
    if (next !== v) onChange(next);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { y: e.clientY, pos, id: e.pointerId };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (d === null || d.id !== e.pointerId) return;
    const dy = d.y - e.clientY;
    const next = valueAt(spec, d.pos + (dy / DRAG_PX) * (e.shiftKey ? 0.1 : 1));
    if (next !== v) onChange(next);
  };
  const onUp = (): void => {
    drag.current = null;
  };
  const commit = (): void => {
    if (draft === null) return;
    const n = parseTyped(spec, draft);
    if (n === null) {
      setError(`${label}: type a number from ${formatValue(spec, spec.min)} to ${formatValue(spec, spec.max)}.`);
      return;
    }
    setError("");
    setDraft(null);
    onChange(n);
  };

  return (
    <div className="knob" data-disabled={disabled ? "true" : undefined}>
      <div
        className="knob-disc"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={Number(v.toFixed(4))}
        aria-valuetext={text}
        aria-disabled={disabled || undefined}
        onKeyDown={onKey}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <span className="knob-pointer" aria-hidden="true" style={{ transform: `rotate(${angleOf(pos).toFixed(1)}deg)` }} />
      </div>
      <span className="knob-caption" aria-hidden="true">
        {caption ?? label}
      </span>
      <input
        className="knob-value"
        type="text"
        inputMode="decimal"
        aria-label={`${label}, type a value`}
        aria-describedby={error ? `${id}-err` : undefined}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        value={draft ?? text}
        onFocus={(e) => {
          setDraft(text);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setDraft(text);
            setError("");
          }
        }}
        onBlur={() => {
          setDraft(null);
          setError("");
        }}
      />
      {error ? (
        <span className="knob-error" id={`${id}-err`} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** A group of Knobs under a label, four to a row on a phone. */
export function KnobGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="knob-group">
      <legend className="knob-group-title">{title}</legend>
      <div className="knob-row">{children}</div>
    </fieldset>
  );
}
