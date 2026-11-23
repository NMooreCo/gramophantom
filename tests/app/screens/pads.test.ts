import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { slicePeaks } from "../../../src/app/audio/padwave.js";
import { Pads } from "../../../src/app/screens/SeanceTable/Pads.js";
import {
  PhraseReadout,
  STARTING_SELECTION_NOTE,
  TRACK_TOO_SHORT_NOTE,
} from "../../../src/app/screens/SeanceTable/PhraseReadout.js";
import { startLane } from "../../../src/app/screens/SeanceTable/usePhrase.js";

const render = (props: { mapped: boolean; busy?: boolean; waveforms?: number[][]; glow?: string; sourceLabel?: string }) =>
  renderToStaticMarkup(createElement(Pads, { ...props, onPlay: () => {} }));

describe("the chop pads", () => {
  it("renders 8 pads with the keys A S D F J K L ; as text", () => {
    const html = render({ mapped: true });
    const keys = [...html.matchAll(/class="pad-key"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(keys).toEqual(["A", "S", "D", "F", "J", "K", "L", ";"]);
  });

  it("names each pad with its key, slice and source lane", () => {
    const html = render({ mapped: true, sourceLabel: "voice" });
    expect(html).toContain('aria-label="Pad A, slice 1 of 8, voice"');
    expect(html).toContain('aria-label="Pad ;, slice 8 of 8, voice"');
  });

  it("never disables a pad, mapped or not", () => {
    expect(render({ mapped: true })).not.toContain("disabled");
    expect(render({ mapped: false })).not.toContain("disabled");
  });

  it("shows loading while pads render and ready otherwise", () => {
    expect(render({ mapped: true, busy: true }).match(/data-state="loading"/g)).toHaveLength(8);
    expect(render({ mapped: true }).match(/data-state="ready"/g)).toHaveLength(8);
  });

  it("draws a polyline per pad from its peaks, in the lane's glow token", () => {
    const peaks = Array.from({ length: 8 }, () => Array.from({ length: 32 }, () => 0.5));
    const html = render({ mapped: true, waveforms: peaks, glow: "glow-voice" });
    expect(html.match(/<polyline/g)).toHaveLength(8);
    expect(html).toContain("--pad-glow:var(--glow-voice)");
  });

  it("has a status line for not-ready messages", () => {
    expect(render({ mapped: true })).toContain('role="status"');
  });
});

describe("slicePeaks", () => {
  it("returns 8 slices of 32 peaks, each from its own part of the phrase", () => {
    const sr = 100;
    const samples = new Float32Array(800);
    samples.fill(0.25, 100, 200); // inside slice 1 only when the phrase is 0..8 s
    const out = slicePeaks(samples, sr, { start: 0, end: 8 });
    expect(out).toHaveLength(8);
    for (const p of out) expect(p).toHaveLength(32);
    expect(Math.max(...out[1]!)).toBeCloseTo(0.25);
    expect(Math.max(...out[0]!)).toBe(0);
    expect(Math.max(...out[2]!)).toBe(0);
  });

  it("gives zeros for slices past the end of the samples", () => {
    const out = slicePeaks(new Float32Array(10), 100, { start: 5, end: 6 });
    expect(out.flat().every((v) => v === 0)).toBe(true);
  });
});

describe("the phrase readout", () => {
  const html = (props: Parameters<typeof PhraseReadout>[0]) => renderToStaticMarkup(createElement(PhraseReadout, props));

  it("shows start, end and length to 3 decimals", () => {
    const out = html({ selection: { start: 1.1, end: 3.0541 } });
    expect(out).toContain("1.100 s");
    expect(out).toContain("3.054 s");
    expect(out).toContain("1.954 s");
  });

  it("shows the starting-selection and too-short notes", () => {
    expect(html({ selection: { start: 0, end: 2 }, note: "starting-selection" })).toContain(STARTING_SELECTION_NOTE);
    expect(html({ selection: null, note: "track-too-short" })).toContain(TRACK_TOO_SHORT_NOTE);
    expect(html({ selection: { start: 0, end: 2 }, note: "too-short" })).toContain("at least 80 ms");
  });
});

describe("startLane lane order", () => {
  const lanes = [
    { kind: "voice", beats: [0, 1] },
    { kind: "instrument-piano", beats: [0, 1] },
    { kind: "original", beats: [0, 1] },
  ];
  it("waits for the first marked lane even when a later one is ready", () => {
    expect(startLane(lanes, (k) => (k === "voice" ? "loading" : "ready"))).toBe("wait");
  });
  it("takes the first marked lane when both are ready", () => {
    expect(startLane(lanes, () => "ready")).toMatchObject({ kind: "voice" });
  });
  it("moves to the next marked lane only when the first is unavailable", () => {
    expect(startLane(lanes, (k) => (k === "voice" ? "unavailable" : "ready"))).toMatchObject({
      kind: "instrument-piano",
    });
  });
  it("does not count the reference lane as a marked lane", () => {
    const l = [{ kind: "original", beats: [0, 1] }, { kind: "voice", beats: [0, 1] }];
    expect(startLane(l, (k) => (k === "voice" ? "loading" : "ready"))).toBe("wait");
  });
});

describe("startLane", () => {
  const lanes = [{ kind: "voice" }, { kind: "band", beats: [0, 1] }];
  it("prefers the first ready lane with marks, waits for a loading one, else the first ready lane", () => {
    expect(startLane(lanes, () => "ready")).toMatchObject({ kind: "band" });
    expect(startLane(lanes, (k) => (k === "band" ? "loading" : "ready"))).toBe("wait");
    expect(startLane(lanes, (k) => (k === "band" ? "unavailable" : "ready"))).toMatchObject({ kind: "voice" });
    expect(startLane(lanes, () => "loading")).toBe("wait");
    expect(startLane([{ kind: "voice" }], () => "loading")).toBeNull();
  });
});
