import { describe, expect, it } from "vitest";
import { emptyPadStepRow, MAX_TAKES, type PadStepRow } from "../../../src/app/audio/padStepRow.js";
import { createRecorder } from "../../../src/app/engine/recorder.js";

function fakeTable(playing = true) {
  const table = {
    playing,
    beat: 0,
    row: emptyPadStepRow() as PadStepRow,
    said: [] as string[],
  };
  const recorder = createRecorder({
    getState: () => ({ playing: table.playing }),
    beatPosition: () => table.beat,
    getRow: () => table.row,
    setRow: (r) => {
      table.row = r;
    },
    announce: (t) => table.said.push(t),
  });
  return { table, recorder };
}

/** Hit pad 1 on a step (as a beat position: step / 4). */
const hitAt = (t: ReturnType<typeof fakeTable>, step: number, pad = 0) => {
  t.table.beat = step / 4;
  // the-program R5.4: a hit writes the Pad_Ref of the Current_Bank (here "b1") and the Pad.
  t.recorder.hit({ bank: "b1", pad });
};

describe("the pad recorder", () => {
  it("writes a hit at 15.7 steps onto Step 0", () => {
    const t = fakeTable();
    t.recorder.arm();
    hitAt(t, 15.7, 2);
    expect(t.table.row[0]).toEqual({ bank: "b1", pad: 2 });
    expect(t.table.row[15]).toBeNull();
  });

  it("rounds a tie up to the later Step", () => {
    const t = fakeTable();
    t.recorder.arm();
    hitAt(t, 2.5, 0);
    expect(t.table.row[3]).toEqual({ bank: "b1", pad: 0 });
    expect(t.table.row[2]).toBeNull();
  });

  it("replaces a Pad already on that Step", () => {
    const t = fakeTable();
    t.recorder.arm();
    hitAt(t, 4, 0);
    hitAt(t, 4, 5);
    expect(t.table.row[4]).toEqual({ bank: "b1", pad: 5 });
    expect(t.table.row.filter((c) => c !== null)).toHaveLength(1);
  });

  it("says to press play first when armed while stopped, and does not arm", () => {
    const t = fakeTable(false);
    expect(t.recorder.arm()).toBe("not-playing");
    expect(t.table.said).toContain("Press play first to record");
    expect(t.recorder.armed()).toBe(false);
    hitAt(t, 1);
    expect(t.table.row).toEqual(emptyPadStepRow());
  });

  it("closes the Take on stop, and Undo take restores the earlier row", () => {
    const t = fakeTable();
    t.recorder.arm();
    hitAt(t, 1);
    hitAt(t, 9, 3);
    t.recorder.onStop();
    expect(t.recorder.armed()).toBe(false);
    expect(t.recorder.takes()).toBe(1);
    t.recorder.undoTake();
    expect(t.table.row).toEqual(emptyPadStepRow());
    expect(t.recorder.takes()).toBe(0);
    expect(t.table.said).toContain("Take undone");
  });

  it("records no Take when nothing was hit", () => {
    const t = fakeTable();
    t.recorder.arm();
    t.recorder.disarm();
    expect(t.recorder.takes()).toBe(0);
  });

  it("ignores hits while not armed or for an invalid pad", () => {
    const t = fakeTable();
    hitAt(t, 1);
    t.recorder.arm();
    hitAt(t, 1, 16);
    hitAt(t, 1, -1);
    expect(t.table.row).toEqual(emptyPadStepRow());
  });

  it("drops the oldest Take when a 21st is closed", () => {
    const t = fakeTable();
    for (let i = 0; i < MAX_TAKES + 1; i++) {
      t.recorder.arm();
      hitAt(t, i % 16, 0);
      t.recorder.disarm();
    }
    expect(t.recorder.takes()).toBe(MAX_TAKES);
    for (let i = 0; i < MAX_TAKES; i++) t.recorder.undoTake();
    expect(t.recorder.takes()).toBe(0);
    // The oldest Take (the empty row before the first hit) is gone: the row keeps the first hit.
    expect(t.table.row.some((c) => c !== null)).toBe(true);
  });
});
