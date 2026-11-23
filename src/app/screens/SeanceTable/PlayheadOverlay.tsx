// One Playhead line over the lanes' shared waveform column.
// A requestAnimationFrame loop reads the engine position and writes the transform directly:
// no React re-render and never a CSS transition on the transform, so reduced motion needs no extra rule.

import { useEffect, useRef } from "react";
import { playheadFraction } from "../../audio/playhead";
import "./surface.css";

export interface PlayheadOverlayProps {
  /** Seconds into the anchor lane: live while running, else where it stopped (0 at the start). */
  position: () => number;
  /** Anchor lane duration in seconds. */
  duration: number;
  /** True while the transport is playing. */
  running: boolean;
}

export function playheadTransform(positionSeconds: number, durationSeconds: number): string {
  return `translateX(${playheadFraction(positionSeconds, durationSeconds) * 100}%)`;
}

export function PlayheadOverlay({ position, duration, running }: PlayheadOverlayProps) {
  const ref = useRef<HTMLDivElement>(null);
  const positionRef = useRef(position);
  positionRef.current = position;

  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const draw = (): void => {
      el.style.transform = playheadTransform(positionRef.current(), duration);
    };
    draw(); // stopped: the start of the track, or the stop position
    if (!running) return undefined;
    let frame = 0;
    const tick = (): void => {
      draw();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      draw(); // where it stopped
    };
  }, [running, duration]);

  return <div ref={ref} className="playhead-overlay" data-testid="playhead" aria-hidden="true" />;
}
