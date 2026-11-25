// The Mode_Bar (the-program R11): a tablist named "Mode" with Listen, Play and Arrange.
import { useRef } from "react";
import type { KeyboardEvent } from "react";
import "./program.css";

export type Mode = "listen" | "play" | "arrange";
export const MODES: readonly { id: Mode; label: string }[] = [
  { id: "listen", label: "Listen" },
  { id: "play", label: "Play" },
  { id: "arrange", label: "Arrange" },
];

export function ModeBar({ mode, onMode }: { mode: Mode; onMode(m: Mode): void }) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number): void => {
    const m = MODES[(i + MODES.length) % MODES.length] as (typeof MODES)[number];
    onMode(m.id);
    tabs.current[MODES.indexOf(m)]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const to =
      e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? MODES.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    go(to);
  };
  return (
    <div className="mb" role="tablist" aria-label="Mode">
      {MODES.map((m, i) => (
        <button
          key={m.id}
          type="button"
          role="tab"
          className="mb-tab"
          aria-selected={mode === m.id}
          tabIndex={mode === m.id ? 0 : -1}
          ref={(el) => {
            tabs.current[i] = el;
          }}
          onClick={(e) => {
            onMode(m.id);
            e.currentTarget.focus();
          }}
          onKeyDown={(e) => onKey(e, i)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
