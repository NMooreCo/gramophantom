// Transparent pointer and keyboard layer over one lane's waveform. It owns the drag state only;
// the model lives in phraseReducer and the host dispatches the events this component sends.

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { PhraseEvent } from "../../audio/phrase";
import { dragSelection, isClick } from "../../audio/phrase";
import type { PhraseSelection } from "../../audio/chop";
import { keyToPhraseEvent, pointerToRawTime, pointerToTime, seconds3 } from "../../audio/surface";
import { edgeScroll, leftLane, padIndexOf, pressedInside } from "./padPointerDrag";
import "./surface.css";

export interface LaneSurfaceProps {
  /** Lane id, also the stem kind key. */
  lane: string;
  kind: string;
  /** Human name of the lane, for the accessible name. */
  label: string;
  /** Lane duration in seconds. */
  duration: number;
  /** Glow token name, for example "glow-voice". */
  glow: string;
  selection: PhraseSelection | null;
  /** The lane that holds the selection. */
  selectionLane: string | null;
  /** The Playhead position in seconds, read when `[` or `]` is pressed. */
  position: () => number;
  /** Sends a phraseReducer event. */
  dispatch: (e: PhraseEvent) => void;
  /** Moves the Playhead without starting playback (engine.seek). */
  onSeek: (seconds: number) => void;
  /** first-visit R5: the pointer is carrying the held selection toward the pads (true) or stopped (false). */
  onCarry?: (carrying: boolean) => void;
  /** first-visit R5: the held selection was released over pad `index`. */
  onDropOnPad?: (index: number) => void;
}

interface Drag {
  from: number;
  to: number;
}

function pct(t: number, duration: number): string {
  return `${duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%`;
}

export function LaneSurface(p: LaneSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // A press inside the held selection may become a carry to a pad; `carrying` is set once the pointer leaves the lane.
  const armed = useRef(false);
  const carrying = useRef(false);
  const lastY = useRef(0);
  const frame = useRef(0);
  // While carrying, the page scrolls when the pointer is near its top or bottom edge, so a pad below the fold can be reached.
  const scrollLoop = (): void => {
    const dy = edgeScroll(lastY.current, window.innerHeight);
    if (dy !== 0) window.scrollBy({ top: dy, behavior: "instant" });
    frame.current = requestAnimationFrame(scrollLoop);
  };
  const setCarrying = (on: boolean): void => {
    if (carrying.current === on) return;
    carrying.current = on;
    p.onCarry?.(on);
    if (on) frame.current = requestAnimationFrame(scrollLoop);
    else cancelAnimationFrame(frame.current);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const holds = p.selection !== null && p.selectionLane === p.lane;

  const end = (): void => {
    dragRef.current = null;
    armed.current = false;
    setCarrying(false);
    setDrag(null);
  };

  // Escape ends a drag wherever focus is.
  useEffect(() => {
    if (drag === null) return undefined;
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === "Escape") end();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drag === null]);

  const rawTime = (e: PointerEvent): number => {
    const r = ref.current?.getBoundingClientRect();
    return r ? pointerToRawTime(e.clientX, r.left, r.width, p.duration) : 0;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const t = rawTime(e);
    armed.current = holds && p.onDropOnPad !== undefined && pressedInside(t, p.selection);
    dragRef.current = { from: t, to: t };
    setDrag({ from: t, to: t });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.currentTarget.focus();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current;
    if (d === null) return;
    lastY.current = e.clientY;
    if (armed.current) {
      const box = ref.current?.getBoundingClientRect();
      setCarrying(box !== undefined && leftLane(e.clientX, e.clientY, box));
    }
    const next = { from: d.from, to: rawTime(e) };
    dragRef.current = next;
    setDrag(next);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current;
    if (d === null) return;
    const to = rawTime(e);
    const wasCarrying = carrying.current;
    end();
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (wasCarrying) {
      // Released away from the lane: over a pad it fills that pad, anywhere else it changes nothing.
      const pad = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-pad-index]");
      const index = padIndexOf(pad?.dataset["padIndex"], 16);
      if (index !== null) p.onDropOnPad?.(index);
      return;
    }
    if (isClick(d.from, to)) {
      const r = ref.current?.getBoundingClientRect();
      p.onSeek(r ? pointerToTime(e.clientX, r.left, r.width, p.duration) : 0);
      return;
    }
    p.dispatch({ type: "drag", lane: p.lane, fromTime: d.from, toTime: to, duration: p.duration });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "Escape") {
      if (dragRef.current !== null) {
        end();
        p.dispatch({ type: "cancel" });
        e.preventDefault();
      }
      return;
    }
    if (e.key === "Enter") {
      // Gap G-2: Enter on a lane without the selection moves the selection onto it, clamped to this lane.
      if (p.selection !== null && !holds) {
        p.dispatch({ type: "drag", lane: p.lane, fromTime: p.selection.start, toTime: p.selection.end, duration: p.duration });
        e.preventDefault();
      }
      return;
    }
    if (!holds) return;
    const ev = keyToPhraseEvent(e, p.position(), p.duration);
    if (ev !== null) {
      p.dispatch(ev);
      e.preventDefault();
    }
  };

  const shown: PhraseSelection | null = drag !== null && !carrying.current ? dragSelection(drag.from, drag.to, p.duration) : holds ? p.selection : null;
  const name =
    holds && p.selection !== null
      ? `${p.label}, selection ${seconds3(p.selection.start)} to ${seconds3(p.selection.end)} seconds`
      : `${p.label}, no selection on this lane`;

  return (
    <div
      ref={ref}
      className="lane-surface"
      role="group"
      tabIndex={0}
      aria-label={name}
      data-lane={p.lane}
      data-kind={p.kind}
      data-phrase-start={holds && p.selection !== null ? p.selection.start : undefined}
      data-phrase-end={holds && p.selection !== null ? p.selection.end : undefined}
      data-dragging={drag !== null ? "true" : undefined}
      style={{ ["--lane-glow" as string]: `var(--${p.glow})` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => end()}
      onKeyDown={onKeyDown}
    >
      {shown !== null ? (
        <div
          className="lane-region"
          data-testid="region"
          style={{ left: pct(shown.start, p.duration), width: pct(shown.end - shown.start, p.duration) }}
        />
      ) : null}
      {drag === null && holds && shown !== null ? (
        <span className="lane-region-tag" aria-hidden="true" style={{ left: pct(shown.start, p.duration) }}>
          {`phrase · ${shown.start.toFixed(1)}\u2013${shown.end.toFixed(1)} s`}
        </span>
      ) : null}
      {drag !== null && shown !== null ? (
        <output className="lane-readout" data-testid="readout">
          {`Start ${seconds3(shown.start)} End ${seconds3(shown.end)} Length ${seconds3(shown.end - shown.start)}`}
        </output>
      ) : null}
    </div>
  );
}
