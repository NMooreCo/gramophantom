import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordDetail, StemInfo } from "../../../src/app/api/index.js";
import { DeckView } from "../../../src/app/screens/Turntable/Turntable.js";
import type { DeckViewProps } from "../../../src/app/screens/Turntable/Turntable.js";
import { initialPlayback } from "../../../src/app/lib/playback.js";
import { scanMarkup } from "../a11y/scan.js";

// Static rendering runs no effects, so the screen is tested as a pure function of its props.

const stem = (kind: string): StemInfo => ({ kind, format: "mp3", bytes: 10, url: `/audio/r-1/${kind}.mp3` });

const cleared: RecordDetail = {
  id: "r-1",
  artist: "Test Artist",
  title: "Cleared Title",
  year: 1925,
  style: "Hot Jazz",
  status: "cleared",
  sleeve: {
    title: "Cleared Title",
    performers: "Test Artist and His Orchestra",
    personnel: ["A. Player"],
    year: 1925,
    label: "Test Label",
    catalogNumber: "1234",
    recorded: "1925-03-02",
    crate: "hot-jazz",
  },
  credit: "Test Artist, Cleared Title (1925)",
  archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/" },
};

const withStems: RecordDetail = {
  ...cleared,
  stems: [stem("band"), stem("instrument-piano"), stem("voice"), stem("instrument-cornet")],
};
const sealed: RecordDetail = { ...cleared, id: "r-2", year: 1926, status: "arriving", freeOn: "2027-01-01" };

const noRef = { current: null };

function deck(record: RecordDetail): string {
  const p: DeckViewProps = {
    record,
    state: initialPlayback(record.status !== "arriving", ["original"]),
    stage: noRef,
    wave: noRef,
    onDrop: () => {},
    onLift: () => {},
    onVersion: () => {},
  };
  return renderToStaticMarkup(createElement(DeckView, p));
}

describe("the turntable actions", () => {
  it("shows both buttons for a cleared record with stems", () => {
    const out = deck(withStems);
    expect(out).toMatch(/<a class="summon btn btn-brass" href="#\/record\/r-1\/seance">.*Summon the spirits<\/a>/);
    expect(out).toContain('<a class="offering btn btn-ghost" href="#/record/r-1/export">Leave an offering</a>');
    expect(out).not.toContain("disabled");
  });

  it("disables Summon and describes why when no stem is published", () => {
    const out = deck(cleared);
    const id = /<button type="button" class="summon btn btn-brass" disabled="" aria-describedby="([^"]+)">Summon the spirits<\/button>/.exec(out)?.[1];
    expect(id).toBeDefined();
    expect(out).toContain(`id="${id}">This record’s spirits haven’t been separated yet.`);
    expect(out).toContain("Leave an offering");
  });

  it("shows neither button for an arriving record", () => {
    const out = deck(sealed);
    expect(out).not.toContain("Summon the spirits");
    expect(out).not.toContain("Leave an offering");
  });
});

describe("the turntable title block", () => {
  it("keeps the content note outside the details card", () => {
    const out = deck({ ...withStems, contentNote: "A dated joke at 1:10." });
    expect(out.split("A dated joke at 1:10.").length - 1).toBe(1);
    expect(out.indexOf("A dated joke")).toBeLessThan(out.indexOf("About this record"));
  });

  it("lists badges as voice, band, then instruments", () => {
    const out = deck(withStems);
    const kinds = [...out.matchAll(/data-kind="([^"]+)"/g)].map((m) => m[1]);
    expect(kinds).toEqual(["voice", "band", "instrument-piano", "instrument-cornet"]);
  });
});

describe("the turntable accessibility scan", () => {
  it.each([
    ["with stems", withStems],
    ["without stems", cleared],
    ["arriving", sealed],
  ])("finds no violations for a record %s", (_name, record) => {
    expect(scanMarkup(deck(record))).toEqual([]);
  });
});
