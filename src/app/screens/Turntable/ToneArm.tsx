import { useRef, useState } from "react";
import type { PointerEvent, RefObject } from "react";
import { armAngleToward, dropsNeedle, PIVOT, playingAngle, REST_ANGLE } from "../../lib/tonearm.js";
import { STAGE_HEIGHT, STAGE_WIDTH } from "./Platter.js";

// The tone arm is one real button. Click it, or press Space or Enter, to drop the needle or lift
// it. Dragging it onto the record and letting go also drops the needle; letting go short of the
// record lifts it. A screen reader hears "Tone arm", whether the needle is down (pressed), and
// the hint; the live region beside the deck announces each change.

const BOX_W = 44;
const BOX_H = 270;
const ARM_PIVOT_Y = 10;

export interface ToneArmProps {
  /** The turntable stage the arm hangs in; pointer positions are read against it. */
  stage: RefObject<HTMLDivElement | null>;
  down: boolean;
  progress: number;
  hintId: string;
  /** `at` is the DOM event time (`event.timeStamp`) of the click, key press or drag release. */
  onDrop: (at: number) => void;
  onLift: () => void;
}

export function ToneArm({ stage, down, progress, hintId, onDrop, onLift }: ToneArmProps) {
  const [dragAngle, setDragAngle] = useState<number | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const swallowClick = useRef(false);

  function angleAt(e: PointerEvent<HTMLButtonElement>): number {
    const box = stage.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return REST_ANGLE;
    return armAngleToward({
      x: ((e.clientX - box.left) * STAGE_WIDTH) / box.width,
      y: ((e.clientY - box.top) * STAGE_HEIGHT) / box.height,
    });
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    swallowClick.current = false;
    press.current = { x: e.clientX, y: e.clientY };
    moved.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const from = press.current;
    if (from === null) return;
    if (!moved.current && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
    moved.current = true;
    setDragAngle(angleAt(e));
  }

  function onPointerUp(e: PointerEvent<HTMLButtonElement>) {
    if (press.current === null) return;
    press.current = null;
    if (!moved.current) return; // A plain click: onClick handles it.
    swallowClick.current = true;
    setDragAngle(null);
    if (dropsNeedle(angleAt(e))) onDrop(e.timeStamp);
    else onLift();
  }

  function onPointerCancel() {
    press.current = null;
    setDragAngle(null);
  }

  const angle = dragAngle ?? (down ? playingAngle(progress) : REST_ANGLE);

  return (
    <button
      type="button"
      className={`tone-arm${dragAngle !== null ? " tone-arm-dragging" : ""}`}
      aria-label="Tone arm"
      aria-pressed={down}
      aria-describedby={hintId}
      style={{
        left: `${((PIVOT.x - BOX_W / 2) / STAGE_WIDTH) * 100}%`,
        top: `${((PIVOT.y - ARM_PIVOT_Y) / STAGE_HEIGHT) * 100}%`,
        width: `${(BOX_W / STAGE_WIDTH) * 100}%`,
        height: `${(BOX_H / STAGE_HEIGHT) * 100}%`,
        transformOrigin: `50% ${(ARM_PIVOT_Y / BOX_H) * 100}%`,
        transform: `rotate(${angle}deg)`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={(e) => {
        if (swallowClick.current) {
          swallowClick.current = false;
          return;
        }
        if (down) onLift();
        else onDrop(e.timeStamp);
      }}
    >
      <svg viewBox={`0 0 ${BOX_W} ${BOX_H}`} aria-hidden="true" focusable="false" className="arm-art">
        <rect x="18" y="0" width="8" height="30" rx="3" className="arm-weight" />
        <rect x="20.5" y="8" width="3" height="212" rx="1.5" className="arm-tube" />
        <path d="M22,218 L12,236 L12,250 L32,250 L32,236 Z" className="arm-head" />
        <path d="M22,250 v10" className="arm-needle" />
      </svg>
    </button>
  );
}
