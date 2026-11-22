// The 5 x 16 drum step grid. Controlled: the pattern and the playing step come in as props,
// so it renders statically. The engine reports the playing step (through Tone.Draw); this
// component only draws a static outline on it, which is also the reduced-motion look.

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { DRUM_VOICES, STEPS, moveCursor } from "../../audio/grid.js";
import type { Cursor, Pattern } from "../../audio/grid.js";

export interface StepGridProps {
  pattern: Pattern;
  /** Index (0 to 15) of the step playing now, or null when stopped. */
  playingStep: number | null;
  onToggle: (voice: number, step: number) => void;
  /** Disables every cell, for when the table did not light. */
  disabled?: boolean;
}

const VOICE_NAMES: Record<(typeof DRUM_VOICES)[number], string> = {
  kick: "Kick",
  snare: "Snare",
  "closed-hat": "Closed hat",
  "open-hat": "Open hat",
  clap: "Clap",
};

const NAV_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

export function StepGrid({ pattern, playingStep, onToggle, disabled = false }: StepGridProps) {
  const [cursor, setCursor] = useState<Cursor>({ voice: 0, step: 0 });
  const cells = useRef(new Map<string, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, voice: number, step: number) => {
    if (!NAV_KEYS.has(event.key)) return;
    event.preventDefault();
    const next = moveCursor({ voice, step }, event.key);
    setCursor(next);
    cells.current.get(`${next.voice}:${next.step}`)?.focus();
  };

  return (
    <div className="st-grid-scroll">
      <div className="st-grid" role="group" aria-label="Drum step grid">
        {DRUM_VOICES.map((voice, v) => (
          <div className="st-grid-row" key={voice}>
            <span className="st-grid-label" aria-hidden="true">
              {VOICE_NAMES[voice]}
            </span>
            <div className="st-steps">
              {Array.from({ length: STEPS }, (_, s) => {
                const on = pattern[v]?.[s] === true;
                const classes = ["st-step"];
                if (Math.floor(s / 4) % 2 === 1) classes.push("st-step-odd");
                if (on) classes.push("st-step-on");
                if (playingStep === s) classes.push("st-step-playing");
                return (
                  <button
                    key={s}
                    type="button"
                    className={classes.join(" ")}
                    aria-pressed={on}
                    aria-label={`${VOICE_NAMES[voice]}, step ${s + 1}`}
                    aria-current={playingStep === s ? "step" : undefined}
                    tabIndex={cursor.voice === v && cursor.step === s ? 0 : -1}
                    disabled={disabled}
                    ref={(el) => {
                      const key = `${v}:${s}`;
                      if (el) cells.current.set(key, el);
                      else cells.current.delete(key);
                    }}
                    onFocus={() => {
                      if (cursor.voice !== v || cursor.step !== s) setCursor({ voice: v, step: s });
                    }}
                    onKeyDown={(e) => onKeyDown(e, v, s)}
                    onClick={() => onToggle(v, s)}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
