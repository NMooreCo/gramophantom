import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MidiConnect } from "../../../src/app/screens/SeanceTable/MidiConnect.js";
import type { MidiConnectProps } from "../../../src/app/screens/SeanceTable/MidiConnect.js";
import { snapToScale } from "../../../src/app/audio/scale.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";
import {
  MIDI_DISCONNECTED_MESSAGE,
  MIDI_UNAVAILABLE_MESSAGE,
} from "../../../src/app/engine/midi.js";
import type {
  MidiAccessLike,
  MidiInputLike,
  MidiNavigatorLike,
  MidiPortEventLike,
} from "../../../src/app/engine/midi.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const cMajor: RecordKey = { tonic: 0, mode: "major", cents: 0 };

function fakeMidi() {
  const input: MidiInputLike = { id: "in1", onmidimessage: null };
  const access: MidiAccessLike = {
    inputs: { forEach: (cb) => cb(input) },
    onstatechange: null,
  };
  const requestMIDIAccess = vi.fn(async () => access);
  const nav: MidiNavigatorLike = { requestMIDIAccess };
  const send = (...bytes: number[]): void =>
    input.onmidimessage?.({ data: Uint8Array.from(bytes) });
  const unplug = (): void =>
    access.onstatechange?.({
      port: { id: "in1", type: "input", state: "disconnected" },
    } as MidiPortEventLike);
  return { nav, requestMIDIAccess, send, unplug };
}

function setup(over: Partial<MidiConnectProps> = {}) {
  const onNoteOn = vi.fn();
  const onNoteOff = vi.fn();
  const announce = vi.fn();
  const props: MidiConnectProps = {
    onNoteOn,
    onNoteOff,
    announce,
    recordKey: cMajor,
    scaleMode: false,
    ...over,
  };
  const m = mount(MidiConnect, props);
  const status = (): string =>
    textOf(findAll(m.tree(), (_t, p) => p["className"] === "midi-status")[0]);
  return { m, onNoteOn, onNoteOff, announce, status };
}

describe("MidiConnect", () => {
  it("is disabled with the message when Web MIDI is unavailable", () => {
    const s = setup({ navigator: {} });
    const tree = s.m.tree();
    expect(button(tree, "Connect MIDI").props["disabled"]).toBe(true);
    expect(s.status()).toBe(MIDI_UNAVAILABLE_MESSAGE);
  });

  it("does not request MIDI access on mount, only on click", async () => {
    const f = fakeMidi();
    const s = setup({ navigator: f.nav });
    s.m.tree();
    expect(f.requestMIDIAccess).not.toHaveBeenCalled();
    click(button(s.m.tree(), "Connect MIDI"));
    await vi.waitFor(() => expect(s.announce).toHaveBeenCalledWith("MIDI connected"));
    expect(f.requestMIDIAccess).toHaveBeenCalledTimes(1);
    expect(button(s.m.tree(), "MIDI connected").props["aria-pressed"]).toBe(true);
  });

  it("passes notes through unchanged outside scale mode", async () => {
    const f = fakeMidi();
    const s = setup({ navigator: f.nav, scaleMode: false });
    click(button(s.m.tree(), "Connect MIDI"));
    await vi.waitFor(() => expect(s.announce).toHaveBeenCalled());
    f.send(0x90, 61, 100);
    expect(s.onNoteOn).toHaveBeenCalledWith(61, 100);
    f.send(0x80, 61, 0);
    expect(s.onNoteOff).toHaveBeenCalledWith(61);
  });

  it("snaps notes in scale mode and releases the snapped note", async () => {
    const f = fakeMidi();
    const s = setup({ navigator: f.nav, scaleMode: true });
    click(button(s.m.tree(), "Connect MIDI"));
    await vi.waitFor(() => expect(s.announce).toHaveBeenCalled());
    const snapped = snapToScale(61, cMajor); // C# is off the C major scale
    expect(snapped).not.toBe(61);
    f.send(0x90, 61, 90);
    expect(s.onNoteOn).toHaveBeenCalledWith(snapped, 90);
    f.send(0x90, 61, 0); // note-on with velocity 0 is a note-off
    expect(s.onNoteOff).toHaveBeenCalledWith(snapped);
    expect(s.onNoteOff).toHaveBeenCalledTimes(1);
  });

  it("disables and announces when access is refused after the click", async () => {
    const requestMIDIAccess = vi.fn(async () => {
      throw new Error("denied");
    });
    const s = setup({ navigator: { requestMIDIAccess } });
    expect(button(s.m.tree(), "Connect MIDI").props["disabled"]).toBe(false);
    click(button(s.m.tree(), "Connect MIDI"));
    await vi.waitFor(() => expect(s.announce).toHaveBeenCalledWith(MIDI_UNAVAILABLE_MESSAGE));
    expect(button(s.m.tree(), "Connect MIDI").props["disabled"]).toBe(true);
    expect(s.status()).toBe(MIDI_UNAVAILABLE_MESSAGE);
  });

  it("announces when the device disconnects and releases held notes", async () => {
    const f = fakeMidi();
    const s = setup({ navigator: f.nav });
    click(button(s.m.tree(), "Connect MIDI"));
    await vi.waitFor(() => expect(s.announce).toHaveBeenCalledWith("MIDI connected"));
    f.send(0x90, 60, 80);
    f.unplug();
    expect(s.announce).toHaveBeenCalledWith(MIDI_DISCONNECTED_MESSAGE);
    expect(s.onNoteOff).toHaveBeenCalledWith(60);
    expect(s.status()).toBe(MIDI_DISCONNECTED_MESSAGE);
    expect(button(s.m.tree(), "Connect MIDI").props["aria-pressed"]).toBe(false);
  });

  it("passes the accessibility scan, available or not", () => {
    const base = { onNoteOn() {}, onNoteOff() {}, announce() {}, recordKey: null, scaleMode: false };
    for (const nav of [{}, fakeMidi().nav]) {
      const tree = mount(MidiConnect, { ...base, navigator: nav }).tree();
      expect(scanMarkup(renderToStaticMarkup(tree))).toEqual([]);
    }
  });
});
