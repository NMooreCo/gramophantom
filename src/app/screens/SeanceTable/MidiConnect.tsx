// "Connect MIDI" button (Requirements 8.7, 8.8, 8.9, 8.10, 14.6).
// Web MIDI is requested only from the click handler, never on mount. Notes are snapped by
// snapToScale in scale mode; the snapped note is remembered per incoming note so a
// note-off releases the note that note-on started.

import { useEffect, useId, useRef, useState } from "react";

import type { RecordKey } from "../../audio/recordKey.js";
import { snapToScale } from "../../audio/scale.js";
import {
  MIDI_DISCONNECTED_MESSAGE,
  MIDI_UNAVAILABLE_MESSAGE,
  connectMidi,
  midiMessageFor,
} from "../../engine/midi.js";
import type { MidiConnection, MidiNavigatorLike } from "../../engine/midi.js";
import "./midiconnect.css";

export interface MidiConnectProps {
  /** velocity is 1 to 127; note is already snapped in scale mode. */
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  recordKey: RecordKey | null;
  scaleMode: boolean;
  announce: (text: string) => void;
  /** For tests. Defaults to the browser's navigator. */
  navigator?: MidiNavigatorLike;
}

function defaultNavigator(): MidiNavigatorLike {
  return typeof navigator === "undefined" ? {} : (navigator as unknown as MidiNavigatorLike);
}

export function MidiConnect(props: MidiConnectProps) {
  const nav = props.navigator ?? defaultNavigator();
  const [unavailable, setUnavailable] = useState(typeof nav.requestMIDIAccess !== "function");
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    typeof nav.requestMIDIAccess !== "function" ? MIDI_UNAVAILABLE_MESSAGE : "",
  );
  const statusId = useId();

  const latest = useRef(props);
  latest.current = props;
  const connection = useRef<MidiConnection | null>(null);
  const alive = useRef(true);
  // incoming note -> the note that was actually sounded
  const sounding = useRef(new Map<number, number>());

  const releaseOne = (incoming: number): void => {
    const snapped = sounding.current.get(incoming);
    if (snapped === undefined) return;
    sounding.current.delete(incoming);
    latest.current.onNoteOff(snapped);
  };

  useEffect(() => {
    alive.current = true;
    const map = sounding.current;
    return () => {
      alive.current = false;
      connection.current?.close();
      connection.current = null;
      map.clear();
    };
  }, []);

  const connect = async (): Promise<void> => {
    if (unavailable || connected || busy) return;
    setBusy(true);
    const result = await connectMidi(nav, {
      onNoteOn(note, velocity) {
        const { recordKey, scaleMode } = latest.current;
        const out = scaleMode && recordKey ? snapToScale(note, recordKey) : note;
        releaseOne(note);
        sounding.current.set(note, out);
        latest.current.onNoteOn(out, velocity);
      },
      onNoteOff: releaseOne,
      onDisconnect() {
        sounding.current.clear();
        if (!alive.current) return;
        setConnected(false);
        connection.current = null;
        setMessage(MIDI_DISCONNECTED_MESSAGE);
        latest.current.announce(MIDI_DISCONNECTED_MESSAGE);
      },
    });
    if (!alive.current) {
      if (result.ok) result.connection.close();
      return;
    }
    setBusy(false);
    if (result.ok) {
      connection.current = result.connection;
      setConnected(true);
      setMessage("");
      latest.current.announce("MIDI connected");
    } else {
      const text = midiMessageFor(result.reason);
      setUnavailable(true);
      setMessage(text);
      latest.current.announce(text);
    }
  };

  return (
    <div className="midi">
      <button
        type="button"
        className="midi-connect"
        disabled={unavailable || busy}
        aria-pressed={connected}
        aria-describedby={statusId}
        onClick={() => void connect()}
      >
        {connected ? "MIDI connected" : "Connect MIDI"}
      </button>
      <p className="midi-status" id={statusId} role="status">
        {message}
      </p>
    </div>
  );
}
