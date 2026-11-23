// Unit tests for src/app/audio/taptempo.ts.
import { describe, expect, it } from "vitest";
import { addTap, tapTempo, TAP_GAP_MS } from "../../../src/app/audio/taptempo.js";

describe("addTap", () => {
  it("appends taps within 2 s of the last", () => {
    expect(addTap(addTap([], 1000), 1500)).toEqual([1000, 1500]);
    expect(addTap([1000], 1000 + TAP_GAP_MS)).toEqual([1000, 3000]);
  });
  it("starts a new sequence when taps are more than 2 s apart", () => {
    expect(addTap([1000, 1500], 3501)).toEqual([3501]);
  });
  it("starts a new sequence when time goes backwards", () => {
    expect(addTap([1000, 1500], 900)).toEqual([900]);
  });
});

describe("tapTempo", () => {
  it("is null below 4 taps", () => {
    expect(tapTempo([])).toBeNull();
    expect(tapTempo([0, 500, 1000])).toBeNull();
  });
  it("reads 120 bpm from taps 500 ms apart", () => {
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
  });
  it("uses the latest 4 taps", () => {
    expect(tapTempo([0, 100, 5000, 5500, 6000, 6500])).toBe(120);
  });
  it("clamps to 60..180", () => {
    expect(tapTempo([0, 100, 200, 300])).toBe(180);
    expect(tapTempo([0, 1900, 3800, 5700])).toBe(60);
  });
});
