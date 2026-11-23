import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { initialExportState } from "../../../src/app/lib/exportSheet.js";
import type { ExportState } from "../../../src/app/lib/exportSheet.js";
import { ExportSheetView } from "../../../src/app/screens/ExportSheet/ExportSheet.js";
import type { LoadedAnswer } from "../../../src/app/screens/ExportSheet/ExportSheet.js";
import { NOT_ON_TABLE } from "../../../src/app/screens/ExportSheet/runExport.js";

const base: RecordDetail = {
  id: "r-1",
  artist: "Test Artist",
  title: "Test Title",
  year: 1925,
  style: "Hot Jazz",
  status: "cleared",
  sleeve: { title: "Test Title", performers: "Test Artist", personnel: [], year: 1925, label: null, catalogNumber: null, recorded: null, crate: "hot-jazz" },
  credit: "Test Artist, \"Test Title\", 1925",
  archiveCredit: { text: "UCSB Library's Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/" },
  stems: [
    { kind: "voice", format: "wav", bytes: 10, url: "/audio/r-1/voice.wav" },
    { kind: "band", format: "wav", bytes: 10, url: "/audio/r-1/band.wav" },
  ],
  rights: { rule: { recording: "pre-1923", song: "95-years" }, freeOn: "2026-01-01", reason: "x", evaluatedOn: "2026-02-01" },
};

const render = (answer: LoadedAnswer, state: ExportState = initialExportState) =>
  renderToStaticMarkup(
    createElement(ExportSheetView, {
      answer,
      state,
      onToggle: () => {},
      onStart: () => {},
      onConfirm: () => {},
      onDecline: () => {},
      onRetry: () => {},
    }),
  );

const withStatus = (status: string, stems = base.stems): LoadedAnswer => ({
  kind: "record",
  record: { ...base, status: status as RecordDetail["status"], stems },
});

describe("the export sheet", () => {
  const closed: [string, LoadedAnswer][] = [
    ["locked", withStatus("locked")],
    ["arriving", { kind: "record", record: { ...base, status: "arriving", freeOn: "2027-01-01", stems: undefined } }],
    ["refused", { kind: "refused" }],
  ];

  it.each(closed)("a %s record renders no download controls and the same message", (_name, answer) => {
    const out = render(answer);
    expect(out).toContain(NOT_ON_TABLE);
    // The sheet is a dialog with a close control, but no row, no download control and no audio link.
    expect(out).not.toMatch(/<input|ex-offer|<a /);
    expect(out).toMatch(/^<dialog [^>]*aria-labelledby="ex-title"[^>]* open=""/);
    expect(out).not.toContain("/audio/");
  });

  it("gives locked, arriving and refused the same text", () => {
    const outs = closed.map(([, a]) => render(a));
    expect(new Set(outs).size).toBe(1);
  });

  const SEPARATED = "This record’s spirits haven’t been separated yet, so there is nothing to take home.";
  const noStems: [string, RecordDetail["stems"]][] = [
    ["undefined", undefined],
    ["an empty list", []],
    ["only mp3 stems", [{ kind: "voice", format: "mp3", bytes: 10, url: "/audio/r-1/voice.mp3" }] as unknown as RecordDetail["stems"]],
  ];

  it.each(noStems)("a cleared record with %s says it is not yet separated", (_n, stems) => {
    const out = render({ kind: "record", record: { ...base, stems } });
    expect(out).toContain(SEPARATED);
    expect(out).toContain('href="#/record/r-1"');
    expect(out).toContain("Back to the turntable");
    expect(out).not.toMatch(/<input|ex-offer/);
    expect(out).not.toContain(NOT_ON_TABLE);
  });

  it("a cleared record offers its stems and the offering control inside a labelled dialog", () => {
    const out = render({ kind: "record", record: base });
    expect(out).toContain('<dialog class="ex-sheet" aria-labelledby="ex-title" open="">');
    expect(out).toContain('id="ex-title"');
    expect(out).toContain("Leave an offering");
    expect(out.match(/type="checkbox"/g)?.length).toBe(2);
  });

  it("states the exact phrase 'our reading of US law, not legal advice'", () => {
    const out = render({ kind: "record", record: base });
    expect(out).toContain("our reading of US law, not legal advice");
  });

  it("the confirm dialog says the song can still be protected outside the US", () => {
    const out = render({ kind: "record", record: base });
    expect(out).toContain("Outside the US the song can still be protected");
  });

  it("credits the archive with a link", () => {
    const out = render({ kind: "record", record: base });
    expect(out).toContain("Discography of American Historical Recordings");
    expect(out).toContain('href="https://adp.library.ucsb.edu/"');
  });
});
