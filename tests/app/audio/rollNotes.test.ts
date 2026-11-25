import { describe, expect, it } from "vitest";
import type { RecordKey } from "../../../src/app/audio/recordKey";
import {
  DEFAULT_LENGTH,
  DEFAULT_VELOCITY,
  cutAtEnd,
  placeNote,
  removeNote,
  resizeRoll,
  type SynthPart,
} from "../../../src/app/audio/rollNotes";

const cMajor: RecordKey = { tonic: 0, mode: "major", cents: 0 };

function part(over: Partial<SynthPart> = {}): SynthPart {
  return { patchId: "p", volume: 80, mute: false, snapMode: "chromatic", bars: 2, notes: [], ...over };
}

describe("placeNote", () => {
  it("uses the default length and velocity", () => {
    const p = placeNote(part(), { pitch: 61, step: 3 }, cMajor);
    expect(p.notes).toEqual([{ pitch: 61, step: 3, length: DEFAULT_LENGTH, velocity: DEFAULT_VELOCITY }]);
    expect(DEFAULT_LENGTH).toBe(1);
    expect(DEFAULT_VELOCITY).toBe(96);
  });

  it("snaps to the scale in scale mode", () => {
    const p = placeNote(part({ snapMode: "scale" }), { pitch: 61, step: 0 }, cMajor);
    expect(p.notes[0]?.pitch).toBe(60);
  });

  it("does not snap in chromatic mode or with no key", () => {
    expect(placeNote(part(), { pitch: 61, step: 0 }, cMajor).notes[0]?.pitch).toBe(61);
    expect(placeNote(part({ snapMode: "scale" }), { pitch: 61, step: 0 }, null).notes[0]?.pitch).toBe(61);
  });

  it("replaces a note on the same step and pitch", () => {
    const a = placeNote(part(), { pitch: 60, step: 2, velocity: 50 }, null);
    const b = placeNote(a, { pitch: 60, step: 2, velocity: 100 }, null);
    expect(b.notes).toHaveLength(1);
    expect(b.notes[0]?.velocity).toBe(100);
  });

  it("keeps pitch, step, length and velocity in range", () => {
    const p = placeNote(part(), { pitch: 500, step: 99, length: 40, velocity: 999 }, null);
    expect(p.notes[0]).toEqual({ pitch: 108, step: 31, length: 1, velocity: 127 });
    const q = placeNote(part(), { pitch: -5, step: -4, length: 0, velocity: 0 }, null);
    expect(q.notes[0]).toEqual({ pitch: 24, step: 0, length: 1, velocity: 1 });
  });

  it("does not mutate the part it is given", () => {
    const base = part();
    placeNote(base, { pitch: 60, step: 0 }, null);
    expect(base.notes).toHaveLength(0);
  });
});

describe("removeNote", () => {
  it("removes only the matching note", () => {
    let p = placeNote(part(), { pitch: 60, step: 0 }, null);
    p = placeNote(p, { pitch: 62, step: 0 }, null);
    p = removeNote(p, 0, 60);
    expect(p.notes.map((n) => n.pitch)).toEqual([62]);
  });

  it("does nothing when no note matches", () => {
    const p = placeNote(part(), { pitch: 60, step: 0 }, null);
    expect(removeNote(p, 5, 60).notes).toHaveLength(1);
  });
});

describe("resizeRoll and cutAtEnd", () => {
  it("drops notes that start past the new end and cuts a crossing note", () => {
    let p = part({ bars: 2 });
    p = placeNote(p, { pitch: 60, step: 2, length: 4 }, null);
    p = placeNote(p, { pitch: 62, step: 14, length: 6 }, null); // crosses step 16
    p = placeNote(p, { pitch: 64, step: 16 }, null); // starts at the new end
    p = placeNote(p, { pitch: 65, step: 30 }, null);
    const r = resizeRoll(p, 1);
    expect(r.bars).toBe(1);
    expect(r.notes).toEqual([
      { pitch: 60, step: 2, length: 4, velocity: 96 },
      { pitch: 62, step: 14, length: 2, velocity: 96 },
    ]);
  });

  it("keeps every note when the roll grows", () => {
    const p = placeNote(part({ bars: 1 }), { pitch: 60, step: 15, length: 1 }, null);
    expect(resizeRoll(p, 4).notes).toEqual(p.notes);
  });

  it("cutAtEnd returns the same note when it fits, a shorter one when it crosses, null when it starts at the end", () => {
    const n = { pitch: 60, step: 10, length: 4, velocity: 96 };
    expect(cutAtEnd(n, 16)).toBe(n);
    expect(cutAtEnd(n, 12)).toEqual({ ...n, length: 2 });
    expect(cutAtEnd(n, 10)).toBeNull();
  });
});
