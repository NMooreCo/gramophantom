// Feature: song-builder, Property 41: Song timeline stays ordered and within limits
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  addSection,
  removeSection,
  moveSection,
  resizeSection,
  timelineOf,
  totalBars,
  MAX_SECTIONS,
  MAX_TOTAL_BARS,
  type Song,
} from "../../src/app/audio/songTimeline.js";
import { song } from "./generators.js";

type Op =
  | { kind: "add"; sceneIndex: number; bars: number }
  | { kind: "remove"; index: number }
  | { kind: "move"; from: number; to: number }
  | { kind: "resize"; index: number; bars: number };

// Indices and lengths deliberately include out-of-range, negative and fractional values.
const anyIndex = fc.oneof(fc.integer({ min: -3, max: 70 }), fc.double({ noNaN: true, min: -3, max: 10 }));
const anyBars = fc.oneof(
  fc.integer({ min: 1, max: 64 }),
  fc.integer({ min: -5, max: 100 }),
  fc.double({ noNaN: true, min: -2, max: 70 }),
);

const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("add" as const), sceneIndex: fc.integer({ min: 0, max: 7 }), bars: anyBars }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("remove" as const), index: anyIndex }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("move" as const), from: anyIndex, to: anyIndex }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("resize" as const), index: anyIndex, bars: anyBars }) },
);

function apply(s: Song, o: Op): Song {
  switch (o.kind) {
    case "add": {
      const r = addSection(s, o.sceneIndex, o.bars);
      return r.ok ? r.song : s;
    }
    case "remove":
      return removeSection(s, o.index);
    case "move":
      return moveSection(s, o.from, o.to);
    case "resize": {
      const r = resizeSection(s, o.index, o.bars);
      return r.ok ? r.song : s;
    }
  }
}

function checkInvariants(s: Song): void {
  const t = timelineOf(s);
  expect(t.sections.length).toBe(s.length);
  let prevEnd = 0;
  t.sections.forEach((sec, i) => {
    expect(sec.start).toBe(prevEnd);
    expect(sec.end - sec.start).toBe(s[i]!.bars);
    prevEnd = sec.end;
  });
  const sum = s.reduce((a, x) => a + x.bars, 0);
  expect(t.totalBars).toBe(sum);
  expect(totalBars(s)).toBe(sum);
  expect(s.length).toBeLessThanOrEqual(MAX_SECTIONS);
  expect(sum).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  for (const x of s) expect(Number.isInteger(x.bars) && x.bars >= 1 && x.bars <= 64).toBe(true);
}

describe("P41: Song timeline stays ordered and within limits", () => {
  it("holds after any sequence of add, remove, move and resize operations", () => {
    // **Validates: Requirements 10.8**
    fc.assert(
      fc.property(song(), fc.array(op, { maxLength: 120 }), (start, ops) => {
        let s: Song = start;
        checkInvariants(s);
        for (const o of ops) {
          const before = s;
          s = apply(s, o);
          checkInvariants(s);
          if (o.kind === "move") {
            // A move reorders but never changes the multiset of Sections.
            const key = (x: Song) => x.map((y) => `${y.sceneIndex}:${y.bars}`).sort();
            expect(key(s)).toEqual(key(before));
          }
          if (o.kind === "remove" || o.kind === "add" || o.kind === "resize") {
            expect(s.length).toBe(before.length + (o.kind === "add" && s !== before ? 1 : 0) - (o.kind === "remove" && s !== before ? 1 : 0));
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
