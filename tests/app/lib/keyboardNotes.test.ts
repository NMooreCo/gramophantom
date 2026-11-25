// Task 8.2: keyboard map tests. Validates: Requirements 8.3, 8.4
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  LOWER_ROW_CODES,
  PAD_KEY_CODES,
  UPPER_ROW_CODES,
  letterForCode,
  noteForKey,
  shouldIgnore,
} from "../../../src/app/lib/keyboardNotes.js";
import { scaleRows } from "../../../src/app/audio/scale.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";

const cMajor: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const aMinor: RecordKey = { tonic: 9, mode: "minor", cents: 0 };

describe("noteForKey", () => {
  it("never maps a Pad_Key to a note, in either mode", () => {
    for (const code of PAD_KEY_CODES) {
      expect(noteForKey(code, { baseNote: 48, key: cMajor, snapMode: "scale" })).toBeNull();
      expect(noteForKey(code, { baseNote: 48, key: null, snapMode: "chromatic" })).toBeNull();
    }
    expect(noteForKey("Space", { baseNote: 48, key: null, snapMode: "chromatic" })).toBeNull();
  });

  it("chromatic mode steps by semitones, upper row an octave above", () => {
    const opts = { baseNote: 48, key: null, snapMode: "chromatic" as const };
    LOWER_ROW_CODES.forEach((c, i) => expect(noteForKey(c, opts)).toBe(48 + i));
    UPPER_ROW_CODES.forEach((c, i) => expect(noteForKey(c, opts)).toBe(60 + i));
  });

  it("scale mode follows the key's degrees, upper row an octave above", () => {
    const opts = { baseNote: 60, key: cMajor, snapMode: "scale" as const };
    const lower = LOWER_ROW_CODES.map((c) => noteForKey(c, opts));
    expect(lower).toEqual([60, 62, 64, 65, 67, 69, 71, 72, 74, 76]);
    const upper = UPPER_ROW_CODES.map((c) => noteForKey(c, opts));
    expect(upper).toEqual([72, 74, 76, 77, 79, 81, 83, 84, 86, 88]);
  });

  it("scale mode starts at the first scale note at or above the base", () => {
    const n = noteForKey("KeyZ", { baseNote: 61, key: cMajor, snapMode: "scale" });
    expect(n).toBe(62);
    expect(noteForKey("KeyZ", { baseNote: 57, key: aMinor, snapMode: "scale" })).toBe(57);
  });

  it("falls back to chromatic when scale mode has no key", () => {
    expect(noteForKey("KeyX", { baseNote: 48, key: null, snapMode: "scale" })).toBe(49);
  });

  it("clamps to MIDI 24..108", () => {
    expect(noteForKey("KeyZ", { baseNote: 0, key: null, snapMode: "chromatic" })).toBe(24);
    expect(noteForKey("KeyP", { baseNote: 120, key: null, snapMode: "chromatic" })).toBe(108);
  });

  it("property: scale notes are on the scale and in range; upper is 12 above lower when unclamped", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 11 }),
        fc.constantFrom("major" as const, "minor" as const),
        fc.integer({ min: 24, max: 80 }),
        fc.integer({ min: 0, max: 9 }),
        (tonic, mode, baseNote, i) => {
          const key = { tonic, mode, cents: 0 } as RecordKey;
          const opts = { baseNote, key, snapMode: "scale" as const };
          const lo = noteForKey(LOWER_ROW_CODES[i] as string, opts) as number;
          const up = noteForKey(UPPER_ROW_CODES[i] as string, opts) as number;
          const rows = scaleRows(key);
          expect(rows).toContain(lo);
          expect(rows).toContain(up);
          expect(lo).toBeGreaterThanOrEqual(24);
          expect(up).toBeLessThanOrEqual(108);
          // Unclamped, the upper key is exactly 12 above the lower. Near the top of the range the
          // code stays on the scale: it stops at the highest scale note at or below 108, which
          // may be below 108 itself (for example 106), so "up < 108" does not mean unclamped.
          const top = Math.max(...rows.filter((n) => n <= 108));
          if (up - lo !== 12) expect(up).toBe(top);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("letterForCode and shouldIgnore", () => {
  it("gives letters for piano keys only", () => {
    expect(letterForCode("KeyZ")).toBe("Z");
    expect(letterForCode("Slash")).toBe("/");
    expect(letterForCode("KeyA")).toBeNull();
  });

  const base = { repeat: false, ctrlKey: false, altKey: false, metaKey: false };
  it("ignores repeats, modifiers and text fields", () => {
    expect(shouldIgnore(base)).toBe(false);
    expect(shouldIgnore({ ...base, repeat: true })).toBe(true);
    expect(shouldIgnore({ ...base, ctrlKey: true })).toBe(true);
    expect(shouldIgnore({ ...base, targetTag: "input", targetType: "text" })).toBe(true);
    expect(shouldIgnore({ ...base, targetTag: "TEXTAREA" })).toBe(true);
    expect(shouldIgnore({ ...base, targetTag: "SELECT" })).toBe(true);
    expect(shouldIgnore({ ...base, targetTag: "INPUT", targetType: "checkbox" })).toBe(false);
  });
});
