// the-program R2.1 to R2.7: the 16 Pad_Keys and the bank keys.
import { describe, expect, it } from "vitest";
import { PAD_KEY_LABELS, padKeyAction16 } from "../../../src/app/audio/padKeys.js";

const ev = (over: Partial<Parameters<typeof padKeyAction16>[0]>) =>
  padKeyAction16({ key: "", code: "", shiftKey: false, repeat: false, typing: false, ctrl: false, alt: false, meta: false, inStepRow: false, ...over });

describe("padKeyAction16", () => {
  it("1 to 8 play pads 1 to 8 and A S D F J K L ; play pads 9 to 16", () => {
    expect(PAD_KEY_LABELS).toHaveLength(16);
    for (let d = 1; d <= 8; d++) expect(ev({ key: String(d), code: `Digit${d}` })).toEqual({ type: "play", pad: d - 1 });
    ["a", "s", "d", "f", "j", "k", "l", ";"].forEach((k, i) => expect(ev({ key: k, code: "x" })).toEqual({ type: "play", pad: 8 + i }));
  });
  it("Shift and a digit selects a bank by key code, on any layout, and plays nothing", () => {
    expect(ev({ key: "!", code: "Digit1", shiftKey: true })).toEqual({ type: "bank", position: 0 });
    expect(ev({ key: "&", code: "Digit8", shiftKey: true })).toEqual({ type: "bank", position: 7 });
    expect(ev({ key: "A", code: "KeyA", shiftKey: true })).toEqual({ type: "ignore" });
  });
  it("ignores repeat, typing, Ctrl, Alt, Meta, and digits inside the Pad_Step_Row", () => {
    for (const over of [{ repeat: true }, { typing: true }, { ctrl: true }, { alt: true }, { meta: true }]) {
      expect(ev({ key: "1", code: "Digit1", ...over })).toEqual({ type: "ignore" });
    }
    expect(ev({ key: "3", code: "Digit3", inStepRow: true })).toEqual({ type: "ignore" });
    expect(ev({ key: "a", code: "KeyA", inStepRow: true })).toEqual({ type: "play", pad: 8 });
    expect(ev({ key: "9", code: "Digit9" })).toEqual({ type: "ignore" });
    expect(ev({ key: "q", code: "KeyQ" })).toEqual({ type: "ignore" });
  });
});
