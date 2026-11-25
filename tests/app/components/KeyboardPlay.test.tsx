import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  KeyboardPlay,
  createKeyboardController,
} from "../../../src/app/screens/SeanceTable/KeyboardPlay.js";
import type {
  ControllerKeyEvent,
  KeyboardPlayProps,
  NoteOnResult,
} from "../../../src/app/screens/SeanceTable/KeyboardPlay.js";
import { PAD_KEY_CODES, noteForKey } from "../../../src/app/lib/keyboardNotes.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, mount } from "./hookHarness.js";

const ctx = { baseNote: 48, key: null, snapMode: "chromatic" as const };
const ev = (code: string, over: Partial<ControllerKeyEvent> = {}): ControllerKeyEvent => ({
  code,
  repeat: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  targetTag: "BODY",
  targetType: null,
  ...over,
});

function setup(result: NoteOnResult = { ok: true }) {
  const calls: string[] = [];
  const onNoteOn = vi.fn((_n: number, _v: number): NoteOnResult => {
    calls.push("on");
    return result;
  });
  const onNoteOff = vi.fn();
  const onPrime = vi.fn(() => calls.push("prime"));
  const announce = vi.fn();
  const onMessage = vi.fn();
  const onHeldChange = vi.fn();
  const c = createKeyboardController({
    getContext: () => ctx,
    onNoteOn,
    onNoteOff,
    onPrime,
    announce,
    onHeldChange,
    onMessage,
  });
  return { c, calls, onNoteOn, onNoteOff, onPrime, announce, onMessage, onHeldChange };
}

describe("createKeyboardController", () => {
  it("makes no audio call before the first key", () => {
    const s = setup();
    expect(s.onPrime).not.toHaveBeenCalled();
    expect(s.onNoteOn).not.toHaveBeenCalled();
    s.c.keydown(ev("KeyZ"));
    expect(s.calls).toEqual(["prime", "on"]);
  });

  it("ignores auto-repeat, text fields, Ctrl and Pad_Keys", () => {
    const s = setup();
    s.c.keydown(ev("KeyZ", { repeat: true }));
    s.c.keydown(ev("KeyZ", { targetTag: "INPUT", targetType: "text" }));
    s.c.keydown(ev("KeyZ", { targetTag: "TEXTAREA" }));
    s.c.keydown(ev("KeyZ", { ctrlKey: true }));
    for (const code of PAD_KEY_CODES) s.c.keydown(ev(code));
    expect(s.onPrime).not.toHaveBeenCalled();
    expect(s.onNoteOn).not.toHaveBeenCalled();
  });

  it("does not sound a held key twice", () => {
    const s = setup();
    s.c.keydown(ev("KeyZ"));
    s.c.keydown(ev("KeyZ"));
    expect(s.onNoteOn).toHaveBeenCalledTimes(1);
  });

  it("keyup releases the note its key started", () => {
    const s = setup();
    s.c.keydown(ev("KeyZ"));
    s.c.keydown(ev("KeyX"));
    s.c.keyup({ code: "KeyZ" });
    expect(s.onNoteOff).toHaveBeenCalledTimes(1);
    expect(s.onNoteOff).toHaveBeenCalledWith(noteForKey("KeyZ", ctx));
    s.c.keyup({ code: "KeyZ" });
    s.c.keyup({ code: "KeyQ" });
    expect(s.onNoteOff).toHaveBeenCalledTimes(1);
  });

  it("blur and stop release every held note", () => {
    for (const how of ["blur", "stop"] as const) {
      const s = setup();
      s.c.keydown(ev("KeyZ"));
      s.c.keydown(ev("KeyQ"));
      s.c[how]();
      expect(s.onNoteOff).toHaveBeenCalledTimes(2);
      expect(s.onHeldChange).toHaveBeenLastCalledWith(new Set());
      s.c[how]();
      expect(s.onNoteOff).toHaveBeenCalledTimes(2);
    }
  });

  it("shows and announces the no-phrase message and holds nothing", () => {
    const s = setup({ ok: false, reason: "no-phrase" });
    s.c.keydown(ev("KeyZ"));
    expect(s.onMessage).toHaveBeenCalledWith("Pick a phrase first");
    expect(s.announce).toHaveBeenCalledWith("Pick a phrase first");
    s.c.keyup({ code: "KeyZ" });
    expect(s.onNoteOff).not.toHaveBeenCalled();
  });
});

describe("KeyboardPlay markup", () => {
  const props: KeyboardPlayProps = {
    partLabel: "Part 1",
    baseNote: 48,
    recordKey: null,
    snapMode: "chromatic",
    playing: false,
    onNoteOn: () => ({ ok: true }),
    onNoteOff: () => {},
    onPrime: () => {},
    announce: () => {},
  };

  it("is off at first and passes the scan on and off", () => {
    const m = mount(KeyboardPlay, props);
    const off = renderToStaticMarkup(m.tree());
    expect(off).toContain('aria-pressed="false"');
    expect(off).not.toContain("kp-keys");
    expect(scanMarkup(off)).toEqual([]);

    click(button(m.tree(), "Play with keyboard"));
    const onHtml = renderToStaticMarkup(m.tree());
    expect(onHtml).toContain('aria-pressed="true"');
    expect(onHtml).toContain("kp-keys");
    expect(scanMarkup(onHtml)).toEqual([]);
  });
});
