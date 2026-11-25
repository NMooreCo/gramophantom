// Feature: mixing-desk, Property 110: Keyboard stepping matches the pure step function
// **Validates: Requirements 13.15**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { stepValue, type DeskControl } from "../../src/app/audio/deskKeys.js";
import { level, pan, roomSend } from "./desk-generators.js";

// ---- Independent model (does not call stepValue or deskModel) ----------------------------

const STOPS = 134; // index 0 = minus infinity, index k = -60 + (k - 1) * 0.5 dB, k = 1..133
const MAX_INDEX = STOPS - 1; // 133 = +6 dB
const ZERO_DB_INDEX = 1 + 120; // -60 + 120 * 0.5 = 0 dB

const dbOfIndex = (k: number): number => (k === 0 ? Number.NEGATIVE_INFINITY : -60 + (k - 1) * 0.5);
const indexOfDb = (db: number): number => (db === Number.NEGATIVE_INFINITY ? 0 : Math.round((db + 60) / 0.5) + 1);

const MOVES: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 12,
  PageDown: -12,
};
const WHOLE_MOVES: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 10,
  PageDown: -10,
};

function modelLevel(value: number, key: string): number | null {
  if (key === "Home") return dbOfIndex(ZERO_DB_INDEX);
  if (key === "End") return dbOfIndex(0);
  const move = MOVES[key];
  if (move === undefined) return null;
  const raw = indexOfDb(value) + move;
  const idx = raw > MAX_INDEX ? MAX_INDEX : raw < 1 ? 0 : raw; // below index 1 lands on minus infinity
  return dbOfIndex(idx);
}

function modelWhole(min: number, max: number, value: number, key: string): number | null {
  if (key === "Home") return 0;
  const move = WHOLE_MOVES[key];
  if (move === undefined) return null; // End and every non-step key
  return Math.max(min, Math.min(max, value + move));
}

function model(control: DeskControl, value: number, key: string): number | null {
  if (control === "level") return modelLevel(value, key);
  return control === "pan" ? modelWhole(-100, 100, value, key) : modelWhole(0, 100, value, key);
}

// ---- Generators ----------------------------------------------------------------------------

const STEP_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"] as const;
const stepKey = fc.constantFrom(...STEP_KEYS);
const otherKey = fc.oneof(
  fc.constantFrom("Enter", " ", "Tab", "Escape", "a", "0", "Shift", "Delete", "Backspace", "arrowup", "PageUP", ""),
  fc.string({ maxLength: 6 }).filter((s) => !(STEP_KEYS as readonly string[]).includes(s)),
);

const controlWithStart: fc.Arbitrary<[DeskControl, number]> = fc.oneof(
  level().map((v): [DeskControl, number] => ["level", v]),
  pan().map((v): [DeskControl, number] => ["pan", v]),
  roomSend().map((v): [DeskControl, number] => ["send", v]),
);

const RUNS = { numRuns: 200 };

/** Fold a key sequence; a null result leaves the value unchanged. */
function fold(step: (c: DeskControl, v: number, k: string) => number | null, c: DeskControl, start: number, keys: readonly string[]): number[] {
  const out: number[] = [];
  let v = start;
  for (const k of keys) {
    const n = step(c, v, k);
    if (n !== null) v = n;
    out.push(v);
  }
  return out;
}

describe("P110: keyboard stepping matches an independent model", () => {
  it("folds of generated key sequences equal the model's fold, step by step", () => {
    fc.assert(
      fc.property(controlWithStart, fc.array(stepKey, { maxLength: 60 }), ([control, start], keys) => {
        const actual = fold(stepValue, control, start, keys);
        const expected = fold(model, control, start, keys);
        expect(actual).toEqual(expected);
        for (const v of actual) expect(Object.is(v, -0)).toBe(false);
      }),
      RUNS,
    );
  });

  it("each single key agrees with the model, including the null results", () => {
    fc.assert(
      fc.property(controlWithStart, fc.oneof(stepKey, otherKey), ([control, start], key) => {
        const a = stepValue(control, start, key);
        const m = model(control, start, key);
        expect(a).toEqual(m);
        if (a !== null) expect(Object.is(a, -0)).toBe(false);
      }),
      RUNS,
    );
  });

  it("non-step keys return null for every control and value", () => {
    fc.assert(
      fc.property(controlWithStart, otherKey, ([control, start], key) => {
        expect(stepValue(control, start, key)).toBeNull();
      }),
      RUNS,
    );
  });

  it("End returns null for pan and send, and minus infinity for level", () => {
    fc.assert(
      fc.property(pan(), roomSend(), level(), (p, s, l) => {
        expect(stepValue("pan", p, "End")).toBeNull();
        expect(stepValue("send", s, "End")).toBeNull();
        expect(stepValue("level", l, "End")).toBe(Number.NEGATIVE_INFINITY);
      }),
      RUNS,
    );
  });

  it("Home returns the control's default (0 dB, centre, no send) from any value", () => {
    fc.assert(
      fc.property(controlWithStart, ([control, start]) => {
        const v = stepValue(control, start, "Home");
        expect(v).toBe(0);
        expect(Object.is(v, -0)).toBe(false);
      }),
      RUNS,
    );
  });

  it("repeated Arrow Up from minus infinity visits all 134 stops, then clamps at 6", () => {
    const seen: number[] = [Number.NEGATIVE_INFINITY];
    let v = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < STOPS - 1; i++) {
      const n = stepValue("level", v, "ArrowUp");
      expect(n).not.toBeNull();
      v = n as number;
      seen.push(v);
    }
    expect(seen).toHaveLength(134);
    expect(seen).toEqual(Array.from({ length: STOPS }, (_, k) => dbOfIndex(k)));
    expect(new Set(seen).size).toBe(134);
    expect(v).toBe(6);
    expect(stepValue("level", 6, "ArrowUp")).toBe(6);
    expect(stepValue("level", 6, "PageUp")).toBe(6);
    expect(stepValue("level", 5.5, "PageUp")).toBe(6);
  });

  it("the minus infinity round trips and Page Down from -55 land as specified", () => {
    expect(stepValue("level", Number.NEGATIVE_INFINITY, "ArrowUp")).toBe(-60);
    expect(stepValue("level", -60, "ArrowDown")).toBe(Number.NEGATIVE_INFINITY);
    expect(stepValue("level", Number.NEGATIVE_INFINITY, "ArrowDown")).toBe(Number.NEGATIVE_INFINITY);
    expect(stepValue("level", -55, "PageDown")).toBe(Number.NEGATIVE_INFINITY);
    expect(stepValue("level", 0, "Home")).toBe(0);
  });

  it("Arrow Up then Arrow Down returns to the start for every stop below the top", () => {
    fc.assert(
      fc.property(level().filter((v) => v < 6), (start) => {
        const up = stepValue("level", start, "ArrowUp") as number;
        expect(stepValue("level", up, "ArrowDown")).toBe(start);
      }),
      RUNS,
    );
  });
});
