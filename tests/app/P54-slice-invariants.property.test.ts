// P54: Equal, beat, by-hand and zero-crossing slices keep their invariants (the-program R8, R9.5, R9.6).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { ChopSlice } from "../../src/app/audio/onsets.js";
import { MIN_SLICE_S, addMarker, beatSlices, equalSlices, moveMarker, removeMarker, snapToZeroCrossings } from "../../src/app/audio/slicing.js";

const SR = 8000;
const fin = { noNaN: true, noDefaultInfinity: true } as const;
const stretchArb = fc
  .tuple(fc.double({ min: 0, max: 20, ...fin }), fc.double({ min: 0.08, max: 10, ...fin }))
  .map(([s, l]) => ({ start: s, end: s + l }));

function valid(sl: readonly ChopSlice[], st: ChopSlice, minLen: number): void {
  expect(sl.length).toBeLessThanOrEqual(16);
  sl.forEach((s, i) => {
    expect(s.start).toBeGreaterThanOrEqual(st.start - 1e-9);
    expect(s.end).toBeLessThanOrEqual(st.end + 1e-9);
    expect(s.end - s.start).toBeGreaterThanOrEqual(minLen - 1e-9);
    if (i > 0) expect(s.start).toBeGreaterThanOrEqual((sl[i - 1] as ChopSlice).end - 1e-12);
  });
}

describe("P54 slices", () => {
  it("P54: equal slices tile the stretch exactly with shared boundaries", () => {
    // **Validates: Requirements 8.4**
    fc.assert(
      fc.property(stretchArb, fc.constantFrom(8 as const, 16 as const), (st, n) => {
        const sl = equalSlices(st, n);
        expect(sl).toHaveLength(n);
        expect(sl[0]?.start).toBe(st.start);
        expect(sl[n - 1]?.end).toBe(st.end);
        for (let i = 1; i < n; i++) expect(sl[i]?.start).toBe(sl[i - 1]?.end);
        valid(sl, st, 0);
      }),
    );
  });

  it("P54: beat slices cut only at beats inside the stretch, at most 16 slices", () => {
    // **Validates: Requirements 8.6, 9.7**
    fc.assert(
      fc.property(stretchArb, fc.array(fc.double({ min: 0, max: 40, ...fin }), { maxLength: 200 }), (st, beats) => {
        const sl = beatSlices(st, beats);
        const inside = beats.filter((b) => b > st.start && b < st.end);
        if (inside.length < 2) {
          expect(sl).toEqual([]);
          return;
        }
        valid(sl, st, MIN_SLICE_S);
        expect(sl[0]?.start).toBe(st.start);
        expect(sl[sl.length - 1]?.end).toBe(st.end);
        for (let i = 1; i < sl.length; i++) {
          expect(sl[i]?.start).toBe(sl[i - 1]?.end);
          expect(inside).toContain(sl[i]?.start);
        }
      }),
    );
  });

  it("P54: adding, moving and removing markers keeps the slices valid and their union unchanged", () => {
    // **Validates: Requirements 8.9, 8.10, 8.11**
    type Op = { op: "add"; at: number } | { op: "move"; i: number; to: number } | { op: "remove"; i: number };
    const op: fc.Arbitrary<Op> = fc.oneof(
      fc.record({ op: fc.constant("add" as const), at: fc.double({ min: 0, max: 1, ...fin }) }),
      fc.record({ op: fc.constant("move" as const), i: fc.nat(20), to: fc.double({ min: 0, max: 1, ...fin }) }),
      fc.record({ op: fc.constant("remove" as const), i: fc.nat(20) }),
    );
    fc.assert(
      fc.property(stretchArb, fc.constantFrom(8 as const, 16 as const), fc.array(op, { maxLength: 30 }), (st, n, ops) => {
        let sl = equalSlices(st, n).filter((s) => s.end - s.start >= MIN_SLICE_S);
        if (sl.length === 0) return;
        const lo = sl[0]!.start;
        const hi = sl[sl.length - 1]!.end;
        for (const o of ops) {
          const t = st.start + (o.op === "remove" ? 0 : (o.op === "add" ? o.at : o.to) * (st.end - st.start));
          if (o.op === "add") sl = addMarker(sl, t);
          else if (o.op === "move") sl = moveMarker(sl, o.i % Math.max(1, sl.length), t);
          else sl = removeMarker(sl, o.i % Math.max(1, sl.length));
          valid(sl, st, MIN_SLICE_S);
          expect(sl[0]?.start).toBe(lo);
          expect(sl[sl.length - 1]?.end).toBe(hi);
          for (let i = 1; i < sl.length; i++) expect(sl[i]?.start).toBe(sl[i - 1]?.end);
        }
      }),
    );
  });

  it("P54: the zero-crossing snap moves each boundary by at most 5 ms, keeps the slices valid, and is idempotent", () => {
    // **Validates: Requirements 9.5, 9.6**
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1, max: 1, ...fin }), { minLength: 0, maxLength: 4000 }).map((a) => Float32Array.from(a)),
        fc.constantFrom(8 as const, 16 as const),
        fc.double({ min: 0, max: 0.4, ...fin }),
        (x, n, start) => {
          const st = { start, end: start + 0.5 };
          const sl = equalSlices(st, n);
          const snapped = snapToZeroCrossings(x, SR, st, sl);
          expect(snapped).toHaveLength(sl.length);
          snapped.forEach((s, i) => {
            expect(Math.abs(s.start - (sl[i] as ChopSlice).start)).toBeLessThanOrEqual(0.005 + 1e-9);
            expect(Math.abs(s.end - (sl[i] as ChopSlice).end)).toBeLessThanOrEqual(0.005 + 1e-9);
            if (i > 0) expect(s.start).toBe(snapped[i - 1]?.end);
          });
          valid(snapped, st, 0);
          for (let i = 0; i < snapped.length; i++) {
            const was = sl[i] as ChopSlice;
            if (was.end - was.start >= MIN_SLICE_S) expect(snapped[i]!.end - snapped[i]!.start).toBeGreaterThanOrEqual(MIN_SLICE_S - 1e-9);
          }
          expect(snapToZeroCrossings(x, SR, st, snapped)).toEqual(snapped);
        },
      ),
      { numRuns: 100 },
    );
  }, 60_000);
});
