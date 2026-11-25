import { describe, expect, it } from "vitest";
import {
  MAX_TAKES,
  clearStep,
  emptyPadStepRow,
  pushTake,
  setStep,
  undoTake,
  wrapStep,
  type Take,
} from "../../../src/app/audio/padStepRow";

// the-program: cells hold Pad_Refs (bank id and pad index) instead of pad numbers.
const r = (pad: number) => ({ bank: "b1", pad });
describe("padStepRow", () => {
  it("starts with 16 empty cells", () => {
    const row = emptyPadStepRow();
    expect(row).toHaveLength(16);
    expect(row.every((c) => c === null)).toBe(true);
  });

  it("sets a Step, replacing a Pad already there, without mutating", () => {
    const a = emptyPadStepRow();
    const b = setStep(a, 5, r(2));
    const c = setStep(b, 5, r(7));
    expect(a[5]).toBeNull();
    expect(b[5]).toEqual(r(2));
    expect(c[5]).toEqual(r(7));
  });

  it("clears a Step", () => {
    const row = clearStep(setStep(emptyPadStepRow(), 3, r(1)), 3);
    expect(row[3]).toBeNull();
  });

  it("leaves the row unchanged for an invalid Step", () => {
    const row = setStep(emptyPadStepRow(), 1, r(1));
    expect(setStep(row, 16, r(4))).toBe(row);
    expect(setStep(row, -1, r(4))).toBe(row);
    expect(setStep(row, 1.5, r(4))).toBe(row);
    expect(clearStep(row, 99)).toBe(row);
  });

  it("wraps a hit in the last half Step to Step 0", () => {
    expect(wrapStep(15.5)).toBe(0);
    expect(wrapStep(15.7)).toBe(0);
    expect(wrapStep(15.49)).toBe(15);
    expect(wrapStep(16)).toBe(0);
    expect(wrapStep(17.2)).toBe(1);
    expect(wrapStep(2.5)).toBe(3);
    expect(wrapStep(-0.2)).toBe(0);
    expect(wrapStep(Number.NaN)).toBe(0);
  });

  describe("Take log", () => {
    const take = (n: number): Take => ({
      before: setStep(emptyPadStepRow(), 0, r(n)),
      after: setStep(emptyPadStepRow(), 1, r(n)),
    });

    it("undoes the latest Take and returns the row before it", () => {
      const log = pushTake(pushTake([], take(1)), take(2));
      const { log: rest, restored } = undoTake(log);
      expect(rest).toHaveLength(1);
      expect(restored).toEqual(take(2).before);
    });

    it("returns null when there is no Take", () => {
      const { log, restored } = undoTake([]);
      expect(log).toHaveLength(0);
      expect(restored).toBeNull();
    });

    it("keeps at most 20 Takes and drops the oldest", () => {
      let log: readonly Take[] = [];
      for (let i = 0; i < MAX_TAKES + 1; i++) log = pushTake(log, take(i));
      expect(MAX_TAKES).toBe(20);
      expect(log).toHaveLength(20);
      expect(log[0]).toEqual(take(1));
      expect(log[19]).toEqual(take(20));
    });
  });
});
