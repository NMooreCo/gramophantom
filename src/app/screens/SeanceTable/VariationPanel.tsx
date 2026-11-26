// The Variation_Panel: tick what may change, pick a Strength, "Write a variation of <Scene>", "Another" and its Undo.
// Presentational: the page state and every action live in useVariations. A disabled button keeps focus and uses
// aria-disabled so its reason stays readable; presses are ignored while it is disabled.

import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ASPECTS } from "../../audio/variation.js";
import type { Aspect, Strength } from "../../audio/variation.js";
import type { UseVariations } from "./useVariations.js";
import "./variationpanel.css";

export const ASPECT_LABEL: Readonly<Record<Aspect, string>> = {
  melody: "Melody",
  bass: "Bass",
  drums: "Drums",
  pads: "Pads",
  sound: "Sound",
};

export const STRENGTHS: readonly { id: Strength; label: string }[] = [
  { id: "subtle", label: "Subtle" },
  { id: "clear", label: "Clear" },
  { id: "bold", label: "Bold" },
];

export function undoButtonLabel(undoLabel: string): string {
  return undoLabel === "" ? "Undo variation" : `Undo variation (${undoLabel})`;
}

export function VariationPanel({ variations: v }: { variations: UseVariations }) {
  const ids = useId();
  const writeReasonId = `${ids}-write-reason`;
  const anotherReasonId = `${ids}-another-reason`;
  const choicesId = `${ids}-choices`;
  const [open, setOpen] = useState(false);
  const radios = useRef<Array<HTMLButtonElement | null>>([]);

  const toggle = (a: Aspect): void => {
    const next = new Set(v.aspects);
    if (next.has(a)) next.delete(a);
    else next.add(a);
    v.setAspects(next);
  };

  const pick = (i: number): void => {
    const s = STRENGTHS[(i + STRENGTHS.length) % STRENGTHS.length];
    if (s === undefined) return;
    v.setStrength(s.id);
    radios.current[STRENGTHS.indexOf(s)]?.focus();
  };
  const onRadioKey = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? i + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? STRENGTHS.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    pick(to);
  };

  const writeReason = v.notice !== "" ? v.notice : v.writeDisabledReason;
  const writeBlocked = v.writeDisabledReason !== "";
  const anotherBlocked = !v.canAnother;
  const undoBlocked = !v.canUndo;

  return (
    <section className="vp" aria-label="Variations">
      <div className="vp-actions">
        <div className="vp-action">
          <button
            type="button"
            className="vp-btn vp-primary"
            aria-disabled={writeBlocked}
            aria-describedby={writeReasonId}
            onClick={() => {
              if (writeBlocked) return;
              v.onWrite();
            }}
          >
            Write a variation of {v.sourceLabel}
          </button>
          <p className="vp-reason" id={writeReasonId} data-warn={writeReason !== ""}>
            {writeReason}
          </p>
        </div>
        <div className="vp-action">
          <div className="vp-row">
            <button
              type="button"
              className="vp-btn"
              aria-disabled={anotherBlocked}
              aria-describedby={anotherReasonId}
              onClick={() => {
                if (anotherBlocked) return;
                v.onAnother();
              }}
            >
              Another
            </button>
            <button
              type="button"
              className="vp-btn"
              aria-expanded={open}
              aria-controls={choicesId}
              onClick={() => setOpen(!open)}
            >
              Choices
            </button>
            <button
              type="button"
              className="vp-btn"
              aria-disabled={undoBlocked}
              onClick={() => {
                if (undoBlocked) return;
                v.onUndo();
              }}
            >
              {undoButtonLabel(v.undoLabel)}
            </button>
          </div>
          <p className="vp-reason" id={anotherReasonId} data-warn={v.anotherDisabledReason !== ""}>
            {v.anotherDisabledReason}
          </p>
        </div>
      </div>
      <div className="vp-choices" id={choicesId} hidden={!open}>
      <fieldset className="vp-group">
        <legend className="vp-legend">What may change</legend>
        <div className="vp-row">
          {ASPECTS.map((a) => (
            <label key={a} className="vp-check">
              <input type="checkbox" checked={v.aspects.has(a)} onChange={() => toggle(a)} />
              <span>{ASPECT_LABEL[a]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="vp-group">
        <span className="vp-legend" id={`${ids}-strength`}>
          Strength
        </span>
        <div className="vp-row" role="radiogroup" aria-labelledby={`${ids}-strength`}>
          {STRENGTHS.map((s, i) => (
            <button
              key={s.id}
              ref={(el) => {
                radios.current[i] = el;
              }}
              type="button"
              role="radio"
              className="vp-radio"
              aria-checked={v.strength === s.id}
              tabIndex={v.strength === s.id ? 0 : -1}
              onClick={() => v.setStrength(s.id)}
              onKeyDown={(e) => onRadioKey(e, i)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      </div>
    </section>
  );
}
