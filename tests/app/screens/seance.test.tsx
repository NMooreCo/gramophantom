// Séance table: unit and a11y tests over static markup (task 10.6 of shop-redesign).
// Complements seance.test.ts, which covers the frame, solo/mute state and the plain lane cases.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PAD_KEYS } from "../../../src/app/audio/chop";
import { DRUM_VOICES, STEPS } from "../../../src/app/audio/grid";
import { INITIAL_MIX, lanesOf } from "../../../src/app/lib/seance";
import { GreyedLane } from "../../../src/app/screens/SeanceTable/GreyedLane";
import { Pads } from "../../../src/app/screens/SeanceTable/Pads";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable";
import { StepGrid } from "../../../src/app/screens/SeanceTable/StepGrid";
import { scanMarkup } from "../a11y/scan";

const stemsOf = (kinds: string[]) => kinds.map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/r1/${kind}` }));
const record = {
  id: "r1",
  status: "cleared" as const,
  title: "T",
  artist: "A",
  year: 1925,
  stems: stemsOf(["voice", "instrument-piano"]),
  withheld: [{ kind: "band" }],
};
const html = renderToStaticMarkup(createElement(Table, { record }));
const laneKinds = (h: string) => [...h.matchAll(/<div class="lane(?: [^"]*)?" data-lane="([^"]+)"/g)].map((m) => m[1]);

describe("lanes with a greyed lane", () => {
  it("run voice, band (greyed), piano, then the original", () => {
    expect(laneKinds(html)).toEqual(["voice", "band", "instrument-piano", "original"]);
    expect(html).toMatch(/class="lane lane-greyed" data-lane="band"/);
    expect(lanesOf(record).map((l) => l.type)).toEqual(["stem", "withheld", "stem", "reference"]);
  });

  it("mutes the reference lane to begin with", () => {
    expect(INITIAL_MIX.mute).toContain("original");
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Mute original"/);
  });

  it("draws no waveform in the greyed lane and requests no audio for it", () => {
    const greyed = renderToStaticMarkup(createElement(GreyedLane, { kind: "band", label: "band" }));
    expect(greyed).not.toContain("lane-wave-draw");
    expect(greyed).not.toMatch(/<(svg|canvas|audio)/);
    // three waveform hosts for the four lanes
    expect(html.match(/lane-wave-draw/g)).toHaveLength(3);
    expect(html).not.toContain("/audio/r1/band");
    const band = lanesOf(record).find((l) => l.kind === "band");
    expect(band).toBeDefined();
    expect(band && "track" in band).toBe(false);
  });
});

describe("the pads", () => {
  const padHtml = (busy: boolean) =>
    renderToStaticMarkup(createElement(Pads, { mapped: true, busy, hasPhrase: false, onPlay: () => {} }));

  it("show their key letters as text and in their names", () => {
    const h = padHtml(false);
    expect(PAD_KEYS).toHaveLength(8);
    PAD_KEYS.forEach((key, i) => {
      expect(h).toContain(`aria-label="Pad ${key}, slice ${i + 1} of 8, phrase"`);
      expect(h).toContain(`<span class="pad-key" aria-hidden="true">${key}</span>`);
    });
  });

  it("are never disabled, loading or not, with no phrase or with one", () => {
    for (const busy of [false, true]) {
      const h = padHtml(busy);
      expect(h.match(/class="pad"/g)).toHaveLength(8);
      expect(h).not.toMatch(/<button[^>]*disabled/);
    }
    expect(html).not.toMatch(/<button[^>]*class="pad"[^>]*disabled/);
  });
});

describe("the step grid", () => {
  const empty = DRUM_VOICES.map(() => Array.from({ length: STEPS }, () => false));
  const grid = renderToStaticMarkup(createElement(StepGrid, { pattern: empty, onToggle: () => {} }));

  it("names every cell with its voice, step and state", () => {
    const names = [...grid.matchAll(/class="sg-cell"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(80);
    for (const n of names) expect(n).toMatch(/^(Kick|Snare|Closed hat|Open hat|Clap), step (?:[1-9]|1[0-6]), (on|off)$/);
    expect(new Set(names).size).toBe(80);
  });

  it("starts with all 80 cells off", () => {
    expect(grid.match(/aria-checked="false"/g)).toHaveLength(80);
    expect(grid).not.toContain('aria-checked="true"');
    expect(html.match(/class="sg-cell"/g)).toHaveLength(80);
    expect(html.match(/, off"/g)?.length).toBe(80);
  });
});

describe("the a11y scan", () => {
  it("passes with a greyed lane, the reference lane and the pads present", () => {
    expect(html).toContain("lane-greyed");
    expect(html).toContain('data-lane="original"');
    expect(html).toContain('aria-label="Bank A pads"');
    expect(scanMarkup(html)).toEqual([]);
  });
});
