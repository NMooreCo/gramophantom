// The transport bar: play and stop, session tempo (field, nudges, tap), loop, master volume and the
// offering link. Presentational: everything arrives as props and leaves through callbacks, so it
// renders statically. The engine behind the callbacks is useTable's.

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { addTap, tapTempo } from "../../audio/taptempo.js";
import { DEFAULT_SESSION_TEMPO, SESSION_MAX, SESSION_MIN, clampSessionTempo, parseSessionTempo } from "../../audio/tempo.js";
import { setOpener } from "../../lib/overlay.js";
import { exportHash } from "../../lib/route.js";

export interface TransportBarProps {
  /** The engine is ready; every control but the offering link is disabled until then. */
  ready: boolean;
  playing: boolean;
  /** Session tempo in BPM. */
  tempo?: number;
  loop: boolean;
  /** Master volume, 0 to 1. */
  volume: number;
  onPlay: () => void;
  onStop: () => void;
  onTempo: (bpm: number) => void;
  onLoop: (on: boolean) => void;
  onVolume: (volume: number) => void;
  /** Moves the playhead back to the start without starting playback. Absent: no button. */
  onRewind?: (() => void) | undefined;
  /** The record the offering link is for. Absent or not cleared: no link. */
  recordId?: string | undefined;
  cleared: boolean;
}

/** The tempo one nudge leads to, or null when the value would not change (at the range edge). */
export function nudgedTempo(tempo: number, delta: 1 | -1): number | null {
  const next = clampSessionTempo(tempo + delta);
  return next === clampSessionTempo(tempo) ? null : next;
}

export function TransportBar({
  ready,
  playing,
  tempo = DEFAULT_SESSION_TEMPO,
  loop,
  volume,
  onPlay,
  onStop,
  onTempo,
  onLoop,
  onVolume,
  onRewind,
  recordId,
  cleared,
}: TransportBarProps) {
  const inputId = useId();
  const noteId = useId();
  const panelId = useId();
  const barRef = useRef<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [note, setNote] = useState("");
  const taps = useRef<number[]>([]);

  function commit(): void {
    if (draft === null) return;
    const parsed = parseSessionTempo(draft);
    if (!parsed.ok) {
      setInvalid(true);
      setNote("That is not a tempo.");
    } else {
      setInvalid(false);
      setNote(
        parsed.clamped
          ? parsed.value === SESSION_MAX
            ? `Set to ${SESSION_MAX}, the table's top tempo`
            : `Set to ${SESSION_MIN}, the table's bottom tempo`
          : "",
      );
      onTempo(parsed.value);
    }
    setDraft(null);
  }

  function nudge(delta: 1 | -1): void {
    setDraft(null);
    setInvalid(false);
    setNote("");
    const next = nudgedTempo(tempo, delta);
    if (next !== null) onTempo(next);
  }

  function tap(): void {
    taps.current = addTap(taps.current, performance.now());
    const bpm = tapTempo(taps.current);
    if (bpm !== null) {
      setDraft(null);
      setInvalid(false);
      setNote("");
      onTempo(bpm);
    }
  }

  // The popover closes on Escape (focus returns to More) and on a press outside the bar.
  useEffect(() => {
    if (!moreOpen) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      setMoreOpen(false);
      barRef.current?.querySelector<HTMLButtonElement>(".st-more")?.focus();
    };
    const onPress = (e: PointerEvent): void => {
      if (e.target instanceof Node && barRef.current?.contains(e.target)) return;
      setMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [moreOpen]);

  const volumePercent = Math.round(Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1)) * 100);

  return (
    <div className="st-transport" role="group" aria-label="Transport" ref={barRef}>
      <button
        type="button"
        className="st-play"
        disabled={!ready}
        onClick={playing ? onStop : onPlay}
      >
        {playing ? (
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" focusable="false">
            <rect x="5" y="5" width="12" height="12" rx="1.5" fill="currentColor" />
          </svg>
        ) : (
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" focusable="false">
            <path d="M6 4v14l12-7z" fill="currentColor" />
          </svg>
        )}
        <span className="st-sr-only">{playing ? "Stop" : "Play"}</span>
      </button>

      {onRewind !== undefined ? (
        <button type="button" className="st-rewind" aria-label="Back to the start" disabled={!ready} onClick={onRewind}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" focusable="false">
            <rect x="3" y="3" width="2" height="10" fill="currentColor" />
            <path d="M13 3v10L6 8z" fill="currentColor" />
          </svg>
        </button>
      ) : null}

      <form
        className="st-tempo"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          commit();
        }}
      >
        <label className="st-tempo-label caps" htmlFor={inputId}>
          Tempo<span className="st-sr-only"> (BPM)</span>
        </label>
        <button
          type="button"
          className="st-nudge"
          aria-label="Decrease tempo by 1 BPM"
          disabled={!ready}
          onClick={() => nudge(-1)}
        >
          <span aria-hidden="true">&minus;</span>
        </button>
        <input
          id={inputId}
          className="st-tempo-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={!ready}
          value={draft ?? String(tempo)}
          aria-invalid={invalid}
          aria-describedby={noteId}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
        <button
          type="button"
          className="st-nudge"
          aria-label="Increase tempo by 1 BPM"
          disabled={!ready}
          onClick={() => nudge(1)}
        >
          <span aria-hidden="true">+</span>
        </button>
        <span id={noteId} className="st-tempo-note" aria-live="polite">
          {note}
        </span>
      </form>

      <button
        type="button"
        className="st-loop"
        aria-pressed={loop}
        disabled={!ready}
        onClick={() => onLoop(!loop)}
      >
        Loop
      </button>

      {/* One element, two layouts: on wide screens the panel dissolves into the bar; at 720 px and
          under it is the "More" popover under the bar. */}
      <button
        type="button"
        className="st-more"
        aria-expanded={moreOpen}
        aria-controls={panelId}
        onClick={() => setMoreOpen((o) => !o)}
      >
        More
      </button>
      <div id={panelId} className="st-more-panel" data-open={moreOpen}>
        <button type="button" className="st-tap" disabled={!ready} onClick={tap}>
          Tap tempo
        </button>

        <label className="st-volume">
          <span className="st-volume-label caps">Volume</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={volumePercent}
            disabled={!ready}
            aria-label="Master volume"
            aria-valuetext={`${volumePercent} percent`}
            onChange={(e) => onVolume(Number(e.target.value) / 100)}
          />
        </label>

        {cleared && recordId !== undefined ? (
          <a
            className="st-offer"
            href={exportHash(recordId)}
            onClick={(e) => {
              setOpener({ element: e.currentTarget, id: recordId });
              setMoreOpen(false);
            }}
          >
            Leave an offering
          </a>
        ) : null}
      </div>
    </div>
  );
}
