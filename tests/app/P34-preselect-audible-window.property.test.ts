// Feature: shop-redesign, Property 34: P34 - Preselection picks an audible 8-beat window on the beats
// **Validates: Requirements 5.5, 5.6, 5.7, 5.9, 11.5**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { preselectAcross } from "../../src/app/audio/phrase";
import type { AcrossLane } from "../../src/app/audio/phrase";
import { sliceSelection, MIN_PHRASE_SECONDS } from "../../src/app/audio/chop";

const AUDIBLE = 0.001;

/** A lane whose level is constant between beat markers; the peak over a span is the largest level it touches. */
function makeLane(kind: string, beats: number[], levels: number[]): AcrossLane {
  const duration = beats[beats.length - 1]! + 0.5;
  const peak = (start: number, end: number): number => {
    let p = 0;
    for (let k = 0; k < beats.length - 1; k += 1) {
      if (beats[k]! < end && beats[k + 1]! > start) p = Math.max(p, levels[k]!);
    }
    return p;
  };
  return { kind, status: "ready", duration, beats, peak };
}

const beatsArb = fc
  .tuple(fc.double({ min: 0, max: 2, noNaN: true }), fc.array(fc.double({ min: 0.1, max: 0.8, noNaN: true }), { minLength: 10, maxLength: 40 }))
  .map(([first, gaps]) => gaps.reduce<number[]>((acc, g) => [...acc, acc[acc.length - 1]! + g], [first]));

const mixedLevels = fc.constantFrom(0.0001, 0.0005, 0.001, 0.02, 0.4);
const quietLevels = fc.constantFrom(0.0001, 0.0003, 0.0006, 0.001);

const laneArb = (levelArb: fc.Arbitrary<number>) =>
  beatsArb.chain((beats) =>
    fc.array(levelArb, { minLength: beats.length, maxLength: beats.length }).map((levels) => ({ beats, levels })),
  );

const slicePeaks = (lane: AcrossLane, start: number, end: number): number[] =>
  sliceSelection({ start, end }).map((s) => lane.peak(s.start, s.end));

function windows(lane: AcrossLane): { start: number; end: number }[] {
  const b = lane.beats!;
  const out: { start: number; end: number }[] = [];
  for (let i = 0; i + 8 < b.length; i += 1) {
    if (b[i + 8]! - b[i]! >= MIN_PHRASE_SECONDS) out.push({ start: b[i]!, end: b[i + 8]! });
  }
  return out;
}

describe("P34 preselection picks an audible 8-beat window", () => {
  it("when a window with 8 audible slices exists on the lane, the pick has every slice audible, on beats, inside the track, and is deterministic", () => {
    fc.assert(
      fc.property(laneArb(mixedLevels), ({ beats, levels }) => {
        const lane = makeLane("voice", beats, levels);
        if (!windows(lane).some((w) => slicePeaks(lane, w.start, w.end).every((p) => p > AUDIBLE))) return;
        const r = preselectAcross([lane]);
        expect(r).not.toBeNull();
        expect(r).not.toBe("wait");
        if (r === null || r === "wait") return;
        expect(r.source).toBe("audible-window");
        const { start, end } = r.selection;
        expect(beats).toContain(start);
        expect(beats).toContain(end);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeLessThanOrEqual(lane.duration);
        expect(beats.indexOf(end) - beats.indexOf(start)).toBe(8);
        expect(slicePeaks(lane, start, end).every((p) => p > AUDIBLE)).toBe(true);
        // It is the first such window.
        const first = windows(lane).find((w) => slicePeaks(lane, w.start, w.end).every((p) => p > AUDIBLE))!;
        expect(r.selection).toEqual(first);
        expect(preselectAcross([lane])).toEqual(r);
      }),
      { numRuns: 200 },
    );
  });

  it("uses a later lane only when the earlier lane has no audible window", () => {
    fc.assert(
      fc.property(laneArb(mixedLevels), laneArb(mixedLevels), (a, b) => {
        const first = makeLane("voice", a.beats, a.levels);
        const second = makeLane("instrument-piano", b.beats, b.levels);
        const ok = (l: AcrossLane): boolean =>
          windows(l).some((w) => slicePeaks(l, w.start, w.end).every((p) => p > AUDIBLE));
        const r = preselectAcross([first, second]);
        if (r === null || r === "wait") return;
        if (ok(first)) expect(r.lane).toBe("voice");
        else if (ok(second)) expect(r.lane).toBe("instrument-piano");
        else expect(r.lane).toBe("voice");
      }),
      { numRuns: 100 },
    );
  });

  it("when no window qualifies, the pick is the loudest window of the first lane (min slice peak, then sum, then earliest)", () => {
    fc.assert(
      fc.property(laneArb(quietLevels), ({ beats, levels }) => {
        const lane = makeLane("voice", beats, levels);
        const ws = windows(lane);
        fc.pre(ws.length > 0 && !ws.some((w) => slicePeaks(lane, w.start, w.end).every((p) => p > AUDIBLE)));
        const score = (w: { start: number; end: number }): [number, number] => {
          const p = slicePeaks(lane, w.start, w.end);
          return [Math.min(...p), p.reduce((x, y) => x + y, 0)];
        };
        let best = ws[0]!;
        for (const w of ws) {
          const [m, s] = score(w);
          const [bm, bs] = score(best);
          if (m > bm || (m === bm && s > bs)) best = w;
        }
        const r = preselectAcross([lane]);
        expect(r).toMatchObject({ lane: "voice", source: "loudest-window", selection: best });
        expect(preselectAcross([lane])).toEqual(r);
      }),
      { numRuns: 100 },
    );
  });
});
