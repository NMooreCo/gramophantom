// Feature: better-songs, Property 144: Pad steps live only in the Break, on Bar boundaries, in order
// **Validates: Requirements 6.1, 6.2, 6.3, 6.6**
// The current starter uses no Break pads, so the Break checks hold the invariant in general:
// they run on whatever pad steps a Break carries (none today).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildStarter } from "../../src/app/audio/starter";
import type { Starter } from "../../src/app/audio/starter";
import { STEPS } from "../../src/app/audio/grid";
import { starterInputFull, starterInputWithBeatMap } from "./generators";

const inputs = fc.oneof(starterInputFull(), starterInputWithBeatMap());
const EPS = 1e-6;

function checkBreak(st: Starter): void {
  const brk = st.scenes[3]!;
  expect(brk.padSteps).toHaveLength(STEPS);
  let lastStart = -Infinity;
  brk.padSteps.forEach((cell, step) => {
    if (cell === null) return;
    expect(step % 16).toBe(0);
    const bank = st.banks.find((b) => b.id === cell.bank);
    const pad = bank?.pads[cell.pad] ?? null;
    expect(pad).not.toBeNull();
    const slice = pad!.slice;
    expect(brk.phrase).not.toBeNull();
    expect(slice.lane).toBe(brk.phrase!.kind);
    expect(slice.start).toBeGreaterThanOrEqual(brk.phrase!.start - EPS);
    expect(slice.end).toBeLessThanOrEqual(brk.phrase!.end + EPS);
    expect(slice.start).toBeGreaterThanOrEqual(lastStart);
    lastStart = slice.start;
  });
}

describe("P144 pad steps through buildStarter", () => {
  it("leaves Intro, Verse and Chorus pad steps entirely empty", () => {
    fc.assert(
      fc.property(inputs, (input) => {
        const st = buildStarter(input);
        for (const i of [0, 1, 2]) {
          expect(st.scenes[i]!.padSteps).toHaveLength(STEPS);
          expect(st.scenes[i]!.padSteps.every((c) => c === null)).toBe(true);
        }
      }),
      { numRuns: 150 },
    );
  });

  it("keeps any Break pad step on a Bar boundary, on its own passage's slices, in order", () => {
    fc.assert(
      fc.property(inputs, (input) => {
        checkBreak(buildStarter(input));
      }),
      { numRuns: 150 },
    );
  });

  it("holds when the beat map is usable", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), (input) => {
        const st = buildStarter(input);
        expect(st.fallback).toBe(false);
        checkBreak(st);
      }),
      { numRuns: 100 },
    );
  });
});
