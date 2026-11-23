// The 5 x 16 drum step grid, in four beat groups of four steps. Controlled: the pattern comes in as a
// prop. While the session plays, one animation-frame loop reads the engine position, takes off the
// output latency, and marks exactly one column through the DOM (no React render per frame). While
// it is stopped no column is marked. `playingStep` draws one column statically, for tests and
// server rendering.

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { DRUM_VOICES, STEPS, moveCursor } from "../../audio/grid.js";
import type { Cursor, Pattern } from "../../audio/grid.js";
import { stepColumn } from "../../audio/playhead.js";
import "./stepgrid.css";

export interface StepGridProps {
  pattern: Pattern;
  onToggle: (voice: number, step: number) => void;
  /** Disables every cell, for when the table did not light. */
  disabled?: boolean;
  /** A fixed column (0 to 15) to mark, or null/absent for none. The live loop below overrides it. */
  playingStep?: number | null;
  /** True while the session plays: starts the animation-frame loop. */
  playing?: boolean;
  /** Seconds into the session, read once per frame. */
  getPosition?: () => number;
  /** Output latency in seconds, taken off the position. Pass 0 if getPosition already allows for it. */
  getLatency?: () => number;
  /** Session tempo in BPM. */
  tempo?: number;
}

const VOICE_NAMES: Record<(typeof DRUM_VOICES)[number], string> = {
  kick: "Kick",
  snare: "Snare",
  "closed-hat": "Closed hat",
  "open-hat": "Open hat",
  clap: "Clap",
};

const NAV_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
const BEATS = STEPS / 4;
/** Two row blocks of 8 steps below 1024 px; one flat row at desktop width (see stepgrid.css). */
const HALVES = 2;

export function StepGrid({
  pattern,
  onToggle,
  disabled = false,
  playingStep = null,
  playing = false,
  getPosition,
  getLatency,
  tempo = 120,
}: StepGridProps) {
  const [cursor, setCursor] = useState<Cursor>({ voice: 0, step: 0 });
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const live = useRef({ getPosition, getLatency, tempo });
  live.current = { getPosition, getLatency, tempo };

  const mark = (column: number | null): void => {
    for (const [key, el] of cells.current) {
      const on = column !== null && Number(key.split(":")[1]) === column;
      if (on) el.dataset.playing = "true";
      else delete el.dataset.playing;
      if (on) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    }
  };

  useEffect(() => {
    if (!playing) {
      mark(playingStep);
      return undefined;
    }
    let frame = 0;
    let last = -1;
    const tick = (): void => {
      const { getPosition: pos, getLatency: lat, tempo: bpm } = live.current;
      if (pos !== undefined) {
        const heard = pos() - (lat?.() ?? 0);
        const column = stepColumn(heard, bpm);
        if (column !== last) {
          last = column;
          mark(column);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      mark(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, playingStep]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, voice: number, step: number) => {
    if (!NAV_KEYS.has(event.key)) return;
    event.preventDefault();
    const next = moveCursor({ voice, step }, event.key);
    setCursor(next);
    cells.current.get(`${next.voice}:${next.step}`)?.focus();
  };

  return (
    <div className="sg-scroll">
      <div className="sg" role="group" aria-label="Drum step grid">
        {Array.from({ length: HALVES }, (_, half) => (
          <div className="sg-half" key={half}>
            {Array.from({ length: BEATS / HALVES }, (_, k) => {
              const beat = half * (BEATS / HALVES) + k;
              return (
                <div className={beat % 2 === 0 ? "sg-beat sg-beat-a" : "sg-beat sg-beat-b"} role="group" aria-label={`Beat ${beat + 1}`} key={beat}>
                  {/* Row headers. CSS shows them once per row block, so the page never repeats them needlessly. */}
                  <div className="sg-labels" aria-hidden="true">
                    <span className="sg-corner" />
                    {DRUM_VOICES.map((voice) => (
                      <span className="sg-label" key={voice}>
                        {VOICE_NAMES[voice]}
                      </span>
                    ))}
                  </div>
                  <div className="sg-body">
                    <span className="sg-beat-number">{beat + 1}</span>
                    <div className="sg-beat-cells">
              {DRUM_VOICES.map((voice, v) =>
                Array.from({ length: 4 }, (_, i) => {
                  const s = beat * 4 + i;
                  const on = pattern[v]?.[s] === true;
                  const name = `${VOICE_NAMES[voice]}, step ${s + 1}, ${on ? "on" : "off"}`;
                  return (
                    <button
                      key={`${v}:${s}`}
                      type="button"
                      role="checkbox"
                      className="sg-cell"
                      aria-checked={on}
                      aria-label={name}
                      data-on={on ? "true" : undefined}
                      data-playing={!playing && playingStep === s ? "true" : undefined}
                      aria-current={!playing && playingStep === s ? "step" : undefined}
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
                    >
                      <span aria-hidden="true">{on ? "\u2713" : ""}</span>
                    </button>
                  );
                }),
              )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
