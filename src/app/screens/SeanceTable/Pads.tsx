// Eight chop pads in a 4 x 2 grid. Pointer down, Enter, Space or the pad's key plays its slice.
// The component holds no audio: it calls onPlay(index) and the engine does the rest. A pad is
// never disabled: while its slice renders it shows as loading, and a hit that cannot play says why.

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { PAD_KEYS, isTextEntry, padKeyAction } from "../../audio/chop";
import { PAD_WAVE_BUCKETS } from "../../audio/padwave";
import { say } from "../../components/Announcer.js";
import { token } from "../../engine/tokens.js";
import type { PadResult } from "../../engine/tableCore.js";
import "./pads.css";

export const PAD_NOT_READY_RENDERING = "That pad is not ready: still rendering.";
export const PAD_NOT_READY_UNAVAILABLE = "That pad is not ready: the stem is unavailable.";
export const PAD_NOT_READY_NO_PHRASE = "That pad is not ready: pick a phrase first.";

const DEFAULT_FLASH_MS = 120;

/** The flash length, read from the --dur-flash token. */
function flashMs(): number {
  try {
    const ms = Number.parseFloat(token("dur-flash"));
    return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_FLASH_MS;
  } catch {
    return DEFAULT_FLASH_MS;
  }
}

/** SVG points for one slice: a mirrored envelope of its peaks, 32 across. */
export function wavePoints(peaks: readonly number[]): string {
  const mid = 8;
  const top = peaks.map((p, i) => `${i},${(mid - Math.min(1, Math.max(0, p)) * (mid - 1)).toFixed(2)}`);
  const bottom = peaks
    .map((p, i) => `${i},${(mid + Math.min(1, Math.max(0, p)) * (mid - 1)).toFixed(2)}`)
    .reverse();
  return [...top, ...bottom].join(" ");
}

export interface PadsProps {
  /** True while the table is ready: the key listener is on, phrase or not. */
  mapped: boolean;
  /** True while a pre-render is running: the pads show as loading. */
  busy?: boolean;
  /** False before any phrase exists, so a press can say why nothing played. Default true. */
  hasPhrase?: boolean;
  /** Peaks (32 each) of the 8 slices, drawn on the pads. */
  waveforms?: readonly (readonly number[])[] | undefined;
  /** Glow token name of the source lane, for example "glow-voice". */
  glow?: string | undefined;
  /** The source lane's name, used in each pad's accessible name. */
  sourceLabel?: string | undefined;
  onPlay: (index: number) => PadResult | void;
  onRelease?: (index: number) => void;
}

export function Pads({
  mapped,
  busy = false,
  hasPhrase = true,
  waveforms,
  glow,
  sourceLabel,
  onPlay,
  onRelease,
}: PadsProps) {
  const held = useRef<Set<number>>(new Set());
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const timers = useRef<(ReturnType<typeof setTimeout> | undefined)[]>([]);
  const [message, setMessage] = useState("");
  const hasPhraseRef = useRef(hasPhrase);
  hasPhraseRef.current = hasPhrase;
  const onPlayRef = useRef(onPlay);
  onPlayRef.current = onPlay;

  // Sets data-flash on the pad in this event turn, and clears it after --dur-flash.
  const flash = (index: number): void => {
    const el = buttons.current[index];
    if (!el) return;
    el.dataset.flash = "true";
    const old = timers.current[index];
    if (old !== undefined) clearTimeout(old);
    timers.current[index] = setTimeout(() => {
      delete el.dataset.flash;
      timers.current[index] = undefined;
    }, flashMs());
  };

  // Plays a pad and says at once, in the status line below, why it did not sound.
  const play = (index: number): void => {
    const result = onPlayRef.current(index);
    if (result === undefined || result.ok) {
      flash(index);
      setMessage("");
      return;
    }
    const text = !hasPhraseRef.current
      ? PAD_NOT_READY_NO_PHRASE
      : result.reason === "rendering"
        ? PAD_NOT_READY_RENDERING
        : PAD_NOT_READY_UNAVAILABLE;
    setMessage(text);
    say(text);
  };
  const playRef = useRef(play);
  const releaseRef = useRef(onRelease);
  playRef.current = play;
  releaseRef.current = onRelease;

  useEffect(
    () => () => {
      for (const t of timers.current) if (t !== undefined) clearTimeout(t);
    },
    [],
  );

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
    play(index);
  };
  const padKeyUp = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (held.current.delete(index)) onRelease?.(index);
  };

  const source = sourceLabel ?? "phrase";

  return (
    <div className="pads">
      <div
        className="pad-grid"
        role="group"
        aria-label="Chop pads"
        aria-busy={busy}
        style={glow !== undefined ? { ["--pad-glow" as string]: `var(--${glow})` } : undefined}
      >
        {PAD_KEYS.map((key, index) => {
          const peaks = waveforms?.[index];
          return (
            <button
              key={key}
              ref={(el) => {
                buttons.current[index] = el;
              }}
              type="button"
              className="pad"
              data-state={busy ? "loading" : "ready"}
              aria-label={`Pad ${key}, slice ${index + 1} of 8, ${source}`}
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === "mouse") return;
                play(index);
              }}
              onPointerUp={() => onRelease?.(index)}
              onKeyDown={(e) => padKeyDown(e, index)}
              onKeyUp={(e) => padKeyUp(e, index)}
              onClick={(e) => e.preventDefault()}
            >
              <span className="pad-key" aria-hidden="true">
                {key}
              </span>
              <svg
                className="pad-wave"
                viewBox={`0 0 ${PAD_WAVE_BUCKETS - 1} 16`}
                preserveAspectRatio="none"
                aria-hidden="true"
                focusable="false"
              >
                {peaks !== undefined && peaks.length > 0 ? <polyline points={wavePoints(peaks)} /> : null}
              </svg>
            </button>
          );
        })}
      </div>
      <p className="pad-message" role="status">
        {message}
      </p>
    </div>
  );
}
