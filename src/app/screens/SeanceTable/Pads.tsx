// Eight chop pads. Pointer down, Enter, Space or the pad's key plays its slice.
// The component holds no audio: it calls onPlay(index) and the engine does the rest.

import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { PAD_KEYS, isTextEntry, padKeyAction } from "../../audio/chop";

export interface PadsProps {
  /** True while slices exist and the pads are mapped. Unmapped pads are disabled and the key listener is off. */
  mapped: boolean;
  /** True while a pre-render is running. */
  busy?: boolean;
  onPlay: (index: number) => void;
  onRelease?: (index: number) => void;
}

export function Pads({ mapped, busy = false, onPlay, onRelease }: PadsProps) {
  const held = useRef<Set<number>>(new Set());
  const playRef = useRef(onPlay);
  const releaseRef = useRef(onRelease);
  playRef.current = onPlay;
  releaseRef.current = onRelease;

  useEffect(() => {
    const down = new Set<number>();
    held.current = down;
    if (!mapped) return undefined;

    const release = (pad: number): void => {
      if (down.delete(pad)) releaseRef.current?.(pad);
    };
    const clearAll = (): void => {
      for (const pad of [...down]) release(pad);
    };

    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      const typing = t !== null && typeof t.tagName === "string" && isTextEntry(t);
      const action = padKeyAction({
        key: e.key,
        repeat: e.repeat,
        typing,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
      });
      if (action.type !== "play" || down.has(action.pad)) return;
      down.add(action.pad);
      playRef.current(action.pad);
    };
    const onKeyUp = (e: globalThis.KeyboardEvent): void => {
      const pad = (PAD_KEYS as readonly string[]).indexOf(e.key.toUpperCase());
      if (pad >= 0) release(pad);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearAll);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearAll);
      clearAll();
    };
  }, [mapped]);

  // Enter and Space on a focused pad play it once; the click they would raise is suppressed.
  const padKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (e.repeat || held.current.has(index)) return;
    held.current.add(index);
    onPlay(index);
  };
  const padKeyUp = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (held.current.delete(index)) onRelease?.(index);
  };

  return (
    <div className="st-pads" role="group" aria-label="Chop pads" aria-busy={busy}>
      {PAD_KEYS.map((key, index) => (
        <button
          key={key}
          type="button"
          className="st-pad"
          disabled={!mapped}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === "mouse") return;
            onPlay(index);
          }}
          onPointerUp={() => onRelease?.(index)}
          onKeyDown={(e) => padKeyDown(e, index)}
          onKeyUp={(e) => padKeyUp(e, index)}
          onClick={(e) => e.preventDefault()}
        >
          {key}
        </button>
      ))}
    </div>
  );
}
