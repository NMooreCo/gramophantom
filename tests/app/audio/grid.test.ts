import { describe, expect, it } from "vitest";
import { barSeconds } from "../../../src/app/audio/bars";
import {
  DRUM_VOICES,
  STEPS,
  emptyPattern,
  moveCursor,
  passSeconds,
  stepSeconds,
  togglePattern,
  voicesAt,
} from "../../../src/app/audio/grid";

describe("emptyPattern", () => {
  it("is 5 voices by 16 steps, all off", () => {
    const p = emptyPattern();
    expect(p).toHaveLength(5);
    expect(DRUM_VOICES).toHaveLength(5);
    expect(STEPS).toBe(16);
    expect(p.every((row) => row.length === 16)).toBe(true);
    expect(p.flat()).toHaveLength(80);
    expect(p.flat().every((c) => c === false)).toBe(true);
  });
});

describe("togglePattern", () => {
  it("returns a new pattern and leaves the original unchanged", () => {
    const p = emptyPattern();
    const q = togglePattern(p, 1, 4);
    expect(q).not.toBe(p);
    expect(q[1]![4]).toBe(true);
    expect(p[1]![4]).toBe(false);
    expect(q.flat().filter(Boolean)).toHaveLength(1);
  });

  it("restores the pattern when toggled twice", () => {
    const p = emptyPattern();
    expect(togglePattern(togglePattern(p, 3, 15), 3, 15)).toEqual(p);
  });

  it("ignores out-of-range cells", () => {
    const p = emptyPattern();
    expect(togglePattern(p, 5, 0)).toBe(p);
    expect(togglePattern(p, 0, 16)).toBe(p);
    expect(togglePattern(p, -1, 0)).toBe(p);
    expect(togglePattern(p, 0, 1.5)).toBe(p);
  });
});

describe("voicesAt", () => {
  it("lists active voices in DRUM_VOICES order", () => {
    let p = emptyPattern();
    p = togglePattern(p, 4, 0);
    p = togglePattern(p, 0, 0);
    p = togglePattern(p, 1, 4);
    p = togglePattern(p, 2, 4);
    expect(voicesAt(p, 0)).toEqual(["kick", "clap"]);
    expect(voicesAt(p, 4)).toEqual(["snare", "closed-hat"]);
    expect(voicesAt(p, 7)).toEqual([]);
  });

  it("returns nothing for an out-of-range step", () => {
    const p = togglePattern(emptyPattern(), 0, 0);
    expect(voicesAt(p, -1)).toEqual([]);
    expect(voicesAt(p, 16)).toEqual([]);
  });
});

describe("timing", () => {
  it("a tempo change leaves the pattern value unchanged", () => {
    const p = togglePattern(emptyPattern(), 0, 0);
    const before = JSON.stringify(p);
    stepSeconds(80);
    passSeconds(80);
    stepSeconds(140);
    passSeconds(140);
    expect(JSON.stringify(p)).toBe(before);
  });

  it("passSeconds equals barSeconds", () => {
    for (const t of [60, 80, 92.5, 120, 174]) {
      expect(passSeconds(t)).toBeCloseTo(barSeconds(t), 12);
    }
  });

  it("stepSeconds is a sixteenth of a pass", () => {
    expect(stepSeconds(120)).toBeCloseTo(0.125, 12);
    expect(stepSeconds(100) * STEPS).toBeCloseTo(passSeconds(100), 12);
  });
});

describe("moveCursor", () => {
  const mid = { voice: 2, step: 8 };

  it("moves with the arrows", () => {
    expect(moveCursor(mid, "ArrowLeft")).toEqual({ voice: 2, step: 7 });
    expect(moveCursor(mid, "ArrowRight")).toEqual({ voice: 2, step: 9 });
    expect(moveCursor(mid, "ArrowUp")).toEqual({ voice: 1, step: 8 });
    expect(moveCursor(mid, "ArrowDown")).toEqual({ voice: 3, step: 8 });
  });

  it("Home and End go to the first and last step of the row", () => {
    expect(moveCursor(mid, "Home")).toEqual({ voice: 2, step: 0 });
    expect(moveCursor(mid, "End")).toEqual({ voice: 2, step: 15 });
  });

  it("clamps at the edges", () => {
    expect(moveCursor({ voice: 0, step: 0 }, "ArrowLeft")).toEqual({ voice: 0, step: 0 });
    expect(moveCursor({ voice: 0, step: 0 }, "ArrowUp")).toEqual({ voice: 0, step: 0 });
    expect(moveCursor({ voice: 4, step: 15 }, "ArrowRight")).toEqual({ voice: 4, step: 15 });
    expect(moveCursor({ voice: 4, step: 15 }, "ArrowDown")).toEqual({ voice: 4, step: 15 });
    expect(moveCursor({ voice: 4, step: 15 }, "End")).toEqual({ voice: 4, step: 15 });
    expect(moveCursor({ voice: 0, step: 0 }, "Home")).toEqual({ voice: 0, step: 0 });
  });

  it("ignores other keys", () => {
    expect(moveCursor(mid, "a")).toEqual(mid);
  });
});
