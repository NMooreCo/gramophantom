// P57: Chord shifts keep notes on the scale (the-program R17).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { CHORDS, chordOffset, shiftNote, shiftSteps } from "../../src/app/audio/chords.js";
import { scaleRows, snapToScale } from "../../src/app/audio/scale.js";
import { recordKey } from "./generators.js";

describe("P57 chord shift", () => {
  it("P57: in scale mode the shifted note is a scale note in 0..127; chord 1 is the identity; the inverse returns the degree", () => {
    // **Validates: Requirements 17.2, 17.3, 17.6, 17.9**
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 127 }), recordKey(), fc.constantFrom(...CHORDS), (note, key, chord) => {
        const rows = scaleRows(key);
        const out = shiftNote(note, chord, key, "scale");
        expect(out).toBeGreaterThanOrEqual(0);
        expect(out).toBeLessThanOrEqual(127);
        expect(shiftNote(note, "1", key, "scale")).toBe(note);
        if (chord === "1") return;
        expect(rows).toContain(out);
        // Shifting back by the same number of scale steps lands on the note's own scale degree.
        const back = shiftSteps(out, -chordOffset(chord, key).steps, key);
        const snapped = snapToScale(note, key);
        expect(((back - snapped) % 12 + 12) % 12).toBe(0);
        // Same octave unless the range rule moved it.
        const moved = rows.indexOf(rows.find((r) => r === snapped) ?? -1) + chordOffset(chord, key).steps >= rows.length;
        if (!moved) expect(back).toBe(snapped);
      }),
      { numRuns: 500 },
    );
  });

  it("P57: in chromatic mode the note moves by the root's semitones, staying in 0..127", () => {
    // **Validates: Requirements 17.4, 17.6**
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 127 }), fc.option(recordKey(), { nil: null }), fc.constantFrom(...CHORDS), (note, key, chord) => {
        const out = shiftNote(note, chord, key, "chromatic");
        expect(out).toBeGreaterThanOrEqual(0);
        expect(out).toBeLessThanOrEqual(127);
        expect((((out - note - chordOffset(chord, key).semitones) % 12) + 12) % 12).toBe(0);
      }),
      { numRuns: 300 },
    );
  });
});
