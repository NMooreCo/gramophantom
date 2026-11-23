// Unit tests for src/app/audio/phrase.ts.
// Validates: Requirements 5.4, 5.5, 5.6, 5.7, 5.9, 5.11

import { describe, expect, it } from "vitest";
import {
  dragSelection,
  isClick,
  phraseReducer,
  preselectAcross,
  preselectPhrase,
} from "../../../src/app/audio/phrase.js";
import type { AcrossLane, PhraseModel } from "../../../src/app/audio/phrase.js";

const beatsEvery = (step: number, n: number): number[] => Array.from({ length: n }, (_, i) => i * step);

describe("preselectPhrase", () => {
  it("uses the first loop point snapped to beats", () => {
    const r = preselectPhrase(
      { beats: beatsEvery(0.5, 40), loopPoints: [{ startSec: 1.1, endSec: 3.9 }] },
      20,
    );
    expect(r).toEqual({ selection: { start: 1, end: 4 }, source: "loop-point" });
  });

  it("snaps a tie to the earlier beat", () => {
    const r = preselectPhrase(
      { beats: beatsEvery(0.5, 40), loopPoints: [{ startSec: 0.25, endSec: 2.25 }] },
      20,
    );
    expect(r).toEqual({ selection: { start: 0, end: 2 }, source: "loop-point" });
  });

  it("falls through to the 8-beat span when the snapped loop point is under 80 ms", () => {
    const r = preselectPhrase(
      { beats: beatsEvery(0.5, 40), loopPoints: [{ startSec: 0.1, endSec: 0.2 }] },
      20,
    );
    expect(r).toEqual({ selection: { start: 0, end: 4 }, source: "beats" });
  });

  it("takes the 8 beats after the first", () => {
    const r = preselectPhrase({ beats: beatsEvery(0.5, 40) }, 20);
    expect(r).toEqual({ selection: { start: 0, end: 4 }, source: "beats" });
  });

  it("ends at the last beat when fewer than 8 beats follow the first", () => {
    const r = preselectPhrase({ beats: beatsEvery(0.5, 5) }, 20);
    expect(r).toEqual({ selection: { start: 0, end: 2 }, source: "beats" });
  });

  it("ignores beats past a stem shorter than its beat map", () => {
    const r = preselectPhrase({ beats: beatsEvery(0.5, 40) }, 3);
    expect(r).toEqual({ selection: { start: 0, end: 3 }, source: "beats" });
  });

  it("falls back to the start of the lane with no marks", () => {
    expect(preselectPhrase({}, 10)).toEqual({ selection: { start: 0, end: 2 }, source: "start-of-lane" });
    expect(preselectPhrase({ beats: [1] }, 1)).toEqual({ selection: { start: 0, end: 1 }, source: "start-of-lane" });
  });

  it("gives too-short for a 50 ms track", () => {
    expect(preselectPhrase({}, 0.05)).toEqual({ selection: null, reason: "too-short" });
    expect(preselectPhrase({ beats: [0, 0.01] }, 0.05)).toEqual({ selection: null, reason: "too-short" });
  });
});

describe("preselectAcross", () => {
  const lane = (
    kind: string,
    status: "ready" | "pending" | "skip",
    loudFrom: number,
    extra: { loopPoints?: { startSec: number; endSec: number }[] } = {},
  ): AcrossLane => ({
    kind,
    status,
    duration: 40,
    beats: beatsEvery(0.5, 80),
    ...extra,
    peak: (s) => (s >= loudFrom ? 0.5 : 0.0001),
  });

  it("takes the first 8-beat window whose slices are all audible, ignoring loop points", () => {
    const r = preselectAcross([lane("voice", "ready", 3, { loopPoints: [{ startSec: 1, endSec: 3 }] })]);
    expect(r).toEqual({ lane: "voice", selection: { start: 3, end: 7 }, source: "audible-window" });
  });

  it("moves to the next lane when the first has no audible window", () => {
    const r = preselectAcross([lane("voice", "ready", 1000), lane("instrument-piano", "ready", 0)]);
    expect(r).toMatchObject({ lane: "instrument-piano", selection: { start: 0, end: 4 } });
  });

  it("waits while an earlier lane is pending, and skips a failed one", () => {
    expect(preselectAcross([lane("voice", "pending", 0), lane("band", "ready", 0)])).toBe("wait");
    expect(preselectAcross([lane("voice", "skip", 0), lane("band", "ready", 0)])).toMatchObject({ lane: "band" });
  });

  it("does not consult a pending later lane once an earlier lane qualifies", () => {
    expect(preselectAcross([lane("voice", "ready", 0), lane("band", "pending", 0)])).toMatchObject({ lane: "voice" });
  });

  it("falls back to the loudest window of the first lane when none qualifies", () => {
    const l: AcrossLane = { ...lane("voice", "ready", 0), peak: (s) => (s >= 10 && s < 14 ? 0.0005 : 0.0001) };
    const r = preselectAcross([l, lane("band", "ready", 1000)]);
    expect(r).toMatchObject({ lane: "voice", source: "loudest-window" });
    expect(r).not.toBe("wait");
    if (r !== null && r !== "wait") expect(r.selection.start).toBe(10);
  });

  it("returns null when no lane is ready or usable", () => {
    expect(preselectAcross([])).toBeNull();
    expect(preselectAcross([lane("voice", "skip", 0)])).toBeNull();
  });
});

describe("phraseReducer", () => {
  const held: PhraseModel = { selection: { start: 1, end: 2 }, lane: "voice" };

  it("never replaces a user selection with preselect", () => {
    const out = phraseReducer(held, { type: "preselect", lane: "band", selection: { start: 5, end: 6 } });
    expect(out.model).toBe(held);
    expect(out.note).toBeNull();
  });

  it("applies preselect when nothing is selected", () => {
    const out = phraseReducer(
      { selection: null, lane: null },
      { type: "preselect", lane: "band", selection: { start: 5, end: 6 } },
    );
    expect(out.model).toEqual({ selection: { start: 5, end: 6 }, lane: "band" });
  });

  it("does not change the selection on a click", () => {
    const out = phraseReducer(held, { type: "drag", lane: "band", fromTime: 4, toTime: 4.05, duration: 10 });
    expect(out.model).toBe(held);
    expect(out.note).toBeNull();
    expect(isClick(4, 4.05)).toBe(true);
    expect(isClick(4, 4.2)).toBe(false);
  });

  it("replaces the selection on a long enough drag", () => {
    const out = phraseReducer(held, { type: "drag", lane: "band", fromTime: 6, toTime: 3, duration: 10 });
    expect(out.model).toEqual({ selection: { start: 3, end: 6 }, lane: "band" });
  });

  it("keeps the old selection with too-short when a drag from near an edge runs off the track", () => {
    const out = phraseReducer(held, { type: "drag", lane: "band", fromTime: 9.98, toTime: 15, duration: 10 });
    expect(out.model).toBe(held);
    expect(out.note).toBe("too-short");
  });

  it("clamps a drag to the track", () => {
    expect(dragSelection(-3, 99, 10)).toEqual({ start: 0, end: 10 });
    expect(dragSelection(8, 2, 10)).toEqual({ start: 2, end: 8 });
  });
});
