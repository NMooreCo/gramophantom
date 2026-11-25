import { describe, expect, it, vi } from "vitest";
import {
  MIDI_DISCONNECTED_MESSAGE,
  MIDI_UNAVAILABLE_MESSAGE,
  connectMidi,
  midiMessageFor,
  type MidiAccessLike,
  type MidiHandlers,
  type MidiInputLike,
} from "../../../src/app/engine/midi";

function setup() {
  const input: MidiInputLike = { id: "in1", onmidimessage: null };
  const access: MidiAccessLike = {
    inputs: { forEach: (cb) => cb(input) },
    onstatechange: null,
  };
  const requestMIDIAccess = vi.fn(async (_o?: { sysex?: boolean }) => access);
  const handlers = {
    onNoteOn: vi.fn(),
    onNoteOff: vi.fn(),
    onDisconnect: vi.fn(),
  } satisfies MidiHandlers;
  const send = (...d: number[]) => input.onmidimessage?.({ data: new Uint8Array(d) });
  return { input, access, requestMIDIAccess, handlers, send };
}

describe("connectMidi", () => {
  it("makes no request until connectMidi is called, and asks without sysex", async () => {
    const { requestMIDIAccess, handlers } = setup();
    expect(requestMIDIAccess).not.toHaveBeenCalled();
    const result = await connectMidi({ requestMIDIAccess }, handlers);
    expect(result.ok).toBe(true);
    expect(requestMIDIAccess).toHaveBeenCalledTimes(1);
    expect(requestMIDIAccess).toHaveBeenCalledWith({ sysex: false });
  });

  it("reports unavailable when the browser has no MIDI", async () => {
    const { handlers } = setup();
    const result = await connectMidi({}, handlers);
    expect(result).toEqual({ ok: false, reason: "unavailable" });
    expect(midiMessageFor("unavailable")).toBe("MIDI isn't available in this browser");
  });

  it("reports refused when access is denied", async () => {
    const { handlers } = setup();
    const result = await connectMidi(
      { requestMIDIAccess: () => Promise.reject(new Error("denied")) },
      handlers,
    );
    expect(result).toEqual({ ok: false, reason: "refused" });
    expect(midiMessageFor("refused")).toBe(MIDI_UNAVAILABLE_MESSAGE);
  });

  it("handles note on and off and ignores other messages", async () => {
    const { requestMIDIAccess, handlers, send } = setup();
    await connectMidi({ requestMIDIAccess }, handlers);
    send(0x90, 60, 100);
    send(0x80, 60, 0);
    send(0x90, 62, 0); // note-on velocity 0 is a note-off
    expect(handlers.onNoteOn).toHaveBeenCalledTimes(1);
    expect(handlers.onNoteOn).toHaveBeenCalledWith(60, 100);
    expect(handlers.onNoteOff).toHaveBeenCalledWith(60);
    expect(handlers.onNoteOff).toHaveBeenCalledWith(62);

    handlers.onNoteOn.mockClear();
    handlers.onNoteOff.mockClear();
    send(0xb0, 7, 90); // control change
    send(0xe0, 0, 64); // pitch bend
    send(0xf8); // clock, too short
    send(0xc0, 5); // program change, too short
    expect(handlers.onNoteOn).not.toHaveBeenCalled();
    expect(handlers.onNoteOff).not.toHaveBeenCalled();
  });

  it("releases held notes and reports a disconnect", async () => {
    const { requestMIDIAccess, handlers, access, send } = setup();
    await connectMidi({ requestMIDIAccess }, handlers);
    send(0x90, 60, 100);
    send(0x90, 64, 80);
    send(0x80, 64, 0);
    handlers.onNoteOff.mockClear();
    access.onstatechange?.({ port: { id: "in1", type: "input", state: "disconnected" } });
    expect(handlers.onNoteOff).toHaveBeenCalledTimes(1);
    expect(handlers.onNoteOff).toHaveBeenCalledWith(60);
    expect(handlers.onDisconnect).toHaveBeenCalledTimes(1);
    expect(MIDI_DISCONNECTED_MESSAGE).toBe("MIDI device disconnected");
  });
});
