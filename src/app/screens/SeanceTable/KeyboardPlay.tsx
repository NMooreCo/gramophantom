// Live_Play from the computer keyboard (Requirements 8.1, 8.2, 8.5, 8.6, 8.11, 8.12).
// A toggle, off by default. Window key listeners exist only while it is on. Keys are
// matched on KeyboardEvent.code, so Pad_Keys (never in the piano rows) stay with the Pads.
// Nothing here writes to any roll: a held key only sounds the synth.

import { useEffect, useId, useRef, useState } from "react";

import type { RecordKey } from "../../audio/recordKey.js";
import {
  LOWER_ROW_CODES,
  LOWER_ROW_LETTERS,
  UPPER_ROW_CODES,
  UPPER_ROW_LETTERS,
  noteForKey,
  shouldIgnore,
} from "../../lib/keyboardNotes.js";
import type { KeyboardSnapMode } from "../../lib/keyboardNotes.js";
import { noteName } from "./MelodicRoll.js";
import "./keyboardplay.css";

const LIVE_VELOCITY = 100;

export type NoteOnResult = { ok: true } | { ok: false; reason: "no-phrase" | "engine-unavailable" };

export interface KeyboardPlayProps {
  partLabel: string;
  baseNote: number;
  recordKey: RecordKey | null;
  snapMode: KeyboardSnapMode;
  /** True while the table is playing. A fall to false releases every held note. */
  playing: boolean;
  onNoteOn: (note: number, velocity: number) => NoteOnResult;
  onNoteOff: (note: number) => void;
  /** Called before the first note so the audio context is made inside the key gesture. */
  onPrime: () => void;
  announce: (message: string) => void;
}

const MESSAGES = {
  "no-phrase": "Pick a phrase first",
  "engine-unavailable": "This synth is not ready",
} as const;

/** What the controller reads from a key event. A DOM KeyboardEvent is adapted to this. */
export interface ControllerKeyEvent {
  code: string;
  repeat: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  targetTag: string | null;
  targetType: string | null;
  preventDefault?: () => void;
}

export interface KeyboardControllerOptions {
  /** Read at every key press, so the controller always sees the current part and key. */
  getContext: () => { baseNote: number; key: RecordKey | null; snapMode: KeyboardSnapMode };
  onNoteOn: (note: number, velocity: number) => NoteOnResult;
  onNoteOff: (note: number) => void;
  onPrime: () => void;
  announce: (message: string) => void;
  /** Called with the codes now held. */
  onHeldChange: (codes: ReadonlySet<string>) => void;
  /** Called with the status text ("" clears it). */
  onMessage: (text: string) => void;
}

export interface KeyboardController {
  keydown(e: ControllerKeyEvent): void;
  keyup(e: { code: string }): void;
  blur(): void;
  /** Releases every held note (toggle off, table stop, unmount). */
  stop(): void;
}

export function createKeyboardController(opts: KeyboardControllerOptions): KeyboardController {
  const map = new Map<string, number>();
  const publish = (): void => opts.onHeldChange(new Set(map.keys()));
  const releaseAll = (): void => {
    if (map.size === 0) return;
    const notes = Array.from(map.values());
    map.clear();
    publish();
    for (const n of notes) opts.onNoteOff(n);
  };
  return {
    keydown(e) {
      if (shouldIgnore(e)) return;
      const note = noteForKey(e.code, opts.getContext());
      if (note === null || map.has(e.code)) return;
      e.preventDefault?.();
      opts.onPrime();
      const result = opts.onNoteOn(note, LIVE_VELOCITY);
      if (!result.ok) {
        const text = MESSAGES[result.reason];
        opts.onMessage(text);
        opts.announce(text);
        return;
      }
      opts.onMessage("");
      map.set(e.code, note);
      publish();
    },
    keyup(e) {
      const note = map.get(e.code);
      if (note === undefined) return;
      map.delete(e.code);
      publish();
      opts.onNoteOff(note);
    },
    blur: releaseAll,
    stop: releaseAll,
  };
}

export function KeyboardPlay(props: KeyboardPlayProps) {
  const { partLabel, baseNote, recordKey, snapMode, playing } = props;
  const [on, setOn] = useState(false);
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState("");
  const latest = useRef(props);
  latest.current = props;
  const noteId = useId();

  const controller = useRef<KeyboardController | null>(null);
  if (controller.current === null) {
    controller.current = createKeyboardController({
      getContext: () => ({
        baseNote: latest.current.baseNote,
        key: latest.current.recordKey,
        snapMode: latest.current.snapMode,
      }),
      onNoteOn: (n, v) => latest.current.onNoteOn(n, v),
      onNoteOff: (n) => latest.current.onNoteOff(n),
      onPrime: () => latest.current.onPrime(),
      announce: (m) => latest.current.announce(m),
      onHeldChange: setHeld,
      onMessage: setMessage,
    });
  }
  const releaseAll = (): void => controller.current?.stop();

  useEffect(() => {
    if (!on) return undefined;
    const c = controller.current as KeyboardController;
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      c.keydown({
        code: e.code,
        repeat: e.repeat,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        targetTag: target && typeof target.tagName === "string" ? target.tagName : null,
        targetType: target instanceof HTMLInputElement ? target.type : null,
        preventDefault: () => e.preventDefault(),
      });
    };
    const onKeyUp = (e: KeyboardEvent): void => c.keyup({ code: e.code });
    const onBlur = (): void => c.blur();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      c.stop();
    };
  }, [on]);

  // The table stopped: let go of everything.
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (wasPlaying.current && !playing) releaseAll();
    wasPlaying.current = playing;
  }, [playing]);

  // Unmount.
  useEffect(() => () => controller.current?.stop(), []);

  const toggle = (): void => {
    if (on) {
      releaseAll();
      setMessage("");
    }
    const next = !on;
    setOn(next);
    props.announce(next ? "Keyboard play on" : "Keyboard play off");
  };

  const row = (codes: readonly string[], letters: readonly string[], label: string) => (
    <div className="kp-row" role="group" aria-label={label}>
      {codes.map((code, i) => {
        const note = noteForKey(code, { baseNote, key: recordKey, snapMode });
        const lit = held.has(code);
        return (
          <span className="kp-key" key={code} data-lit={lit} data-testid={`kp-${code}`}>
            <span className="kp-letter">{letters[i]}</span>
            <span className="kp-note">{note === null ? "" : noteName(note)}</span>
            {lit ? <span className="kp-state">held</span> : null}
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="kp" role="group" aria-label={`Keyboard play, ${partLabel}`}>
      <button
        type="button"
        className="kp-toggle"
        aria-pressed={on}
        aria-describedby={noteId}
        onClick={toggle}
      >
        Play with keyboard
      </button>
      {on ? (
        <div className="kp-keys">
          {row(UPPER_ROW_CODES, UPPER_ROW_LETTERS, "Upper row, one octave higher")}
          {row(LOWER_ROW_CODES, LOWER_ROW_LETTERS, "Lower row")}
        </div>
      ) : null}
      <p className="kp-status" id={noteId} role="status">
        {message}
      </p>
    </div>
  );
}
