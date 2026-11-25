import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  DEFAULT_MIX,
  DEFAULT_STRIP,
  LEVEL_STOPS,
  isDefaultMix,
  normalizeMix,
  parseLevelText,
  parseWholeText,
  snapLevel,
  snapWhole,
  stripOf,
  withStrip,
  type DeskMix,
} from "../../../src/app/audio/deskModel.js";
import { deskMix, level } from "../desk-generators.js";

describe("snapLevel: the 134 stops", () => {
  it("has 133 finite stops from -60 to 6 plus minus infinity", () => {
    const stops = new Set<number>([Number.NEGATIVE_INFINITY]);
    for (let k = -120; k <= 12; k++) stops.add(k / 2);
    expect(stops.size).toBe(LEVEL_STOPS);
    for (const s of stops) expect(snapLevel(s)).toBe(s);
  });

  it("keeps minus infinity and turns NaN into 0", () => {
    expect(snapLevel(Number.NEGATIVE_INFINITY)).toBe(Number.NEGATIVE_INFINITY);
    expect(snapLevel(Number.NaN)).toBe(0);
  });

  it("clamps finite values below -60 to -60 and above 6 to 6", () => {
    expect(snapLevel(-60.1)).toBe(-60);
    expect(snapLevel(-1e9)).toBe(-60);
    expect(snapLevel(6.4)).toBe(6);
    expect(snapLevel(Number.POSITIVE_INFINITY)).toBe(6);
  });

  it("rounds a tie away from zero", () => {
    expect(snapLevel(0.25)).toBe(0.5);
    expect(snapLevel(-0.25)).toBe(-0.5);
    expect(snapLevel(0.75)).toBe(1);
    expect(snapLevel(-0.75)).toBe(-1);
    expect(snapLevel(-0.2)).toBe(0);
    expect(Object.is(snapLevel(-0.2), -0)).toBe(false);
  });
});

describe("snapWhole", () => {
  it("clamps then rounds a tie away from zero", () => {
    expect(snapWhole(150, -100, 100)).toBe(100);
    expect(snapWhole(-150, -100, 100)).toBe(-100);
    expect(snapWhole(0.5, -100, 100)).toBe(1);
    expect(snapWhole(-0.5, -100, 100)).toBe(-1);
    expect(snapWhole(2.5, 0, 100)).toBe(3);
    expect(snapWhole(-3, 0, 100)).toBe(0);
    expect(snapWhole(Number.NaN, -100, 100)).toBe(0);
  });
});

describe("parseLevelText", () => {
  it("accepts -inf and -infinity in any case", () => {
    for (const t of ["-inf", "-INF", "-Inf", "-infinity", "-Infinity", " -inf "]) {
      expect(parseLevelText(t)).toBe(Number.NEGATIVE_INFINITY);
    }
  });

  it("clamps and rounds typed numerals", () => {
    expect(parseLevelText("-3.5")).toBe(-3.5);
    expect(parseLevelText("-3.3")).toBe(-3.5);
    expect(parseLevelText("0.25")).toBe(0.5);
    expect(parseLevelText("+2")).toBe(2);
    expect(parseLevelText("99")).toBe(6);
    expect(parseLevelText("-99")).toBe(-60);
  });

  it("refuses NaN, empty, plain infinity and non-numerals", () => {
    for (const t of ["", "  ", "NaN", "nan", "inf", "Infinity", "+Infinity", "+inf", "abc", "1e2", "--1", "1,5", "0x10"]) {
      expect(parseLevelText(t)).toBeNull();
    }
  });
});

describe("parseWholeText", () => {
  it("clamps and rounds typed numerals", () => {
    expect(parseWholeText("40", -100, 100)).toBe(40);
    expect(parseWholeText("-40.5", -100, 100)).toBe(-41);
    expect(parseWholeText("250", -100, 100)).toBe(100);
    expect(parseWholeText("-5", 0, 100)).toBe(0);
  });

  it("refuses NaN, empty, infinity and -inf", () => {
    for (const t of ["", "NaN", "Infinity", "-Infinity", "-inf", "x"]) {
      expect(parseWholeText(t, -100, 100)).toBeNull();
    }
  });
});

describe("withStrip", () => {
  it("adds a changed strip and reads it back with stripOf", () => {
    const m = withStrip(DEFAULT_MIX, "drums", { level: -3 });
    expect(m.strips).toEqual([{ id: "drums", ...DEFAULT_STRIP, level: -3 }]);
    expect(stripOf(m, "drums").level).toBe(-3);
    expect(stripOf(m, "original")).toEqual(DEFAULT_STRIP);
  });

  it("drops a strip that returns to the default values", () => {
    const m = withStrip(withStrip(DEFAULT_MIX, "drums", { mute: true }), "drums", { mute: false });
    expect(m.strips).toEqual([]);
    expect(isDefaultMix(m)).toBe(true);
  });

  it("keeps strips sorted by id and leaves master and room alone", () => {
    let m: DeskMix = { strips: [], master: -2, room: "parlour" };
    m = withStrip(m, "original", { solo: true });
    m = withStrip(m, "drums", { pan: 10 });
    m = withStrip(m, "bank:b1", { send: 5 });
    expect(m.strips.map((s) => s.id)).toEqual(["bank:b1", "drums", "original"]);
    expect(m.master).toBe(-2);
    expect(m.room).toBe("parlour");
  });

  it("does not change the mix it was given", () => {
    const before: DeskMix = { strips: [{ id: "drums", ...DEFAULT_STRIP, pan: 4 }], master: 0, room: "off" };
    const copy = structuredClone(before);
    withStrip(before, "drums", { pan: 0 });
    expect(before).toEqual(copy);
  });
});

describe("normalizeMix", () => {
  it("snaps values, drops defaults, keeps the last of a repeated id and sorts", () => {
    const messy = {
      strips: [
        { id: "drums", ...DEFAULT_STRIP, level: -70, pan: 120 },
        { id: "bank:a", ...DEFAULT_STRIP },
        { id: "drums", ...DEFAULT_STRIP, send: 33.4 },
      ],
      master: 9,
      room: "cellar" as unknown as "off",
    } satisfies DeskMix;
    expect(normalizeMix(messy)).toEqual({
      strips: [{ id: "drums", ...DEFAULT_STRIP, send: 33 }],
      master: 6,
      room: "off",
    });
  });

  it("is the identity on a generated canonical mix and idempotent", () => {
    fc.assert(
      fc.property(deskMix(), (m) => {
        expect(normalizeMix(m)).toEqual(m);
      }),
      { numRuns: 100 },
    );
  });

  it("keeps generated Levels on a stop", () => {
    fc.assert(
      fc.property(level(), (l) => {
        expect(snapLevel(l)).toBe(l);
      }),
      { numRuns: 100 },
    );
  });
});
