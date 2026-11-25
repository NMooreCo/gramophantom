// Web MIDI input. Impure: the only place that touches navigator.requestMIDIAccess.
// connectMidi must be called from the "Connect MIDI" click handler, never on mount.

/** Minimal shape of the Web MIDI pieces this module uses. */
export interface MidiMessageLike {
  readonly data: Uint8Array | null;
}

export interface MidiInputLike {
  readonly id: string;
  onmidimessage: ((event: MidiMessageLike) => void) | null;
}

export interface MidiPortEventLike {
  readonly port: { readonly id: string; readonly type: string; readonly state: string } | null;
}

export interface MidiAccessLike {
  readonly inputs: { forEach(cb: (input: MidiInputLike) => void): void };
  onstatechange: ((event: MidiPortEventLike) => void) | null;
}

export interface MidiNavigatorLike {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MidiAccessLike>;
}

export interface MidiHandlers {
  /** velocity is 1 to 127 */
  onNoteOn(note: number, velocity: number): void;
  onNoteOff(note: number): void;
  /** Called after the device's held notes have been released with onNoteOff. */
  onDisconnect(): void;
}

export interface MidiConnection {
  close(): void;
}

export type MidiConnectResult =
  | { ok: true; connection: MidiConnection }
  | { ok: false; reason: "unavailable" | "refused" };

export async function connectMidi(
  nav: MidiNavigatorLike,
  handlers: MidiHandlers,
): Promise<MidiConnectResult> {
  if (typeof nav.requestMIDIAccess !== "function") return { ok: false, reason: "unavailable" };
  let access: MidiAccessLike;
  try {
    access = await nav.requestMIDIAccess({ sysex: false });
  } catch {
    return { ok: false, reason: "refused" };
  }

  const held = new Map<string, Set<number>>();
  const attached = new Map<string, MidiInputLike>();

  const heldFor = (id: string): Set<number> => {
    let set = held.get(id);
    if (!set) {
      set = new Set();
      held.set(id, set);
    }
    return set;
  };

  const release = (id: string): void => {
    const set = held.get(id);
    held.delete(id);
    if (set) for (const n of set) handlers.onNoteOff(n);
  };

  const attach = (input: MidiInputLike): void => {
    if (attached.has(input.id)) return;
    attached.set(input.id, input);
    input.onmidimessage = (event) => {
      const d = event.data;
      if (!d || d.length < 3) return;
      const status = d[0]! & 0xf0;
      const note = d[1]!;
      const velocity = d[2]!;
      if (note > 127) return;
      if (status === 0x90 && velocity >= 1 && velocity <= 127) {
        heldFor(input.id).add(note);
        handlers.onNoteOn(note, velocity);
      } else if (status === 0x80 || status === 0x90) {
        // note-on with velocity 0 is a note-off
        held.get(input.id)?.delete(note);
        handlers.onNoteOff(note);
      }
    };
  };

  const detach = (id: string): void => {
    const input = attached.get(id);
    if (input) input.onmidimessage = null;
    attached.delete(id);
  };

  access.inputs.forEach(attach);

  access.onstatechange = (event) => {
    const port = event.port;
    if (!port || port.type !== "input") return;
    if (port.state === "disconnected") {
      if (!attached.has(port.id)) return;
      detach(port.id);
      release(port.id);
      handlers.onDisconnect();
    } else if (port.state === "connected") {
      access.inputs.forEach((input) => {
        if (input.id === port.id) attach(input);
      });
    }
  };

  return {
    ok: true,
    connection: {
      close() {
        access.onstatechange = null;
        for (const id of [...attached.keys()]) {
          detach(id);
          release(id);
        }
      },
    },
  };
}

export const MIDI_UNAVAILABLE_MESSAGE = "MIDI isn't available in this browser";
export const MIDI_DISCONNECTED_MESSAGE = "MIDI device disconnected";

/** The user-facing message for a failed connectMidi. */
export function midiMessageFor(reason: "unavailable" | "refused"): string {
  return MIDI_UNAVAILABLE_MESSAGE;
}
