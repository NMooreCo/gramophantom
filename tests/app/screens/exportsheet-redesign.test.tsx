// Task 11.3: the redesigned export sheet. Requirements 7.4, 7.5, 7.7, 7.8, 7.10, 7.11, 8.11.
// Static markup only (node environment, no DOM). The rows are native checkboxes inside labels, so their
// checked state is the native `checked` attribute; the scan accepts aria-pressed or aria-checked only
// for custom toggles (class chip/toggle/checkbox or role switch/checkbox), never for a native input.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { cancelEffect, filePercent, formatDuration, initialExportState, wavSeconds } from "../../../src/app/lib/exportSheet.js";
import type { ExportState } from "../../../src/app/lib/exportSheet.js";
import { ExportSheetView } from "../../../src/app/screens/ExportSheet/ExportSheet.js";
import type { LoadedAnswer } from "../../../src/app/screens/ExportSheet/ExportSheet.js";
import { NOT_ON_TABLE } from "../../../src/app/screens/ExportSheet/runExport.js";
import { scanMarkup } from "../a11y/scan.js";

const PIPELINE_WAV_BYTES = 48000 * 3 * 10 + 44; // ten seconds, 48 kHz, 24-bit, mono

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
    { kind: "voice", format: "wav", bytes: PIPELINE_WAV_BYTES, url: "/audio/r-1/voice.wav" },
    { kind: "band", format: "wav", bytes: 2_000_000, url: "/audio/r-1/band.wav" },
    { kind: "instrument-piano", format: "mp3", bytes: 500, url: "/audio/r-1/instrument-piano.mp3" },
  ],
  withheld: [{ kind: "instrument-cornet" }],
  rights: { rule: { recording: "pre-1923", song: "95-years" }, freeOn: "2026-01-01", reason: "x", evaluatedOn: "2026-02-01" },
} as RecordDetail;

function render(answer: LoadedAnswer, state: ExportState = initialExportState, progress?: Record<string, number | null>): string {
  return renderToStaticMarkup(
    <ExportSheetView
      answer={answer}
      state={state}
      progress={progress}
      onToggle={() => {}}
      onStart={() => {}}
      onConfirm={() => {}}
      onDecline={() => {}}
      onRetry={() => {}}
    />,
  );
}

const cleared: LoadedAnswer = { kind: "record", record: base };
const rows = (out: string): string[] => out.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];

describe("export sheet rows (7.5, 7.11)", () => {
  it("lists a row only for each wav stem and none for a withheld or non-wav stem", () => {
    const out = render(cleared);
    expect(rows(out)).toHaveLength(2);
    expect(out).toContain(">voice<");
    expect(out).toContain(">band<");
    expect(out).not.toMatch(/cornet/i);
    expect(out).not.toMatch(/piano/i);
    expect(out).not.toContain("/audio/");
  });

  it("shows duration from the file size and the size in text", () => {
    const out = render(cleared);
    expect(out).toContain("0:10, 1.4 MB");
  });

  it("a record whose only stem is withheld offers no row and says nothing is separated", () => {
    const out = render({ kind: "record", record: { ...base, stems: [] } });
    expect(rows(out)).toHaveLength(0);
    expect(out).not.toContain("ex-offer");
  });
});

describe("wavSeconds (7.5)", () => {
  it("is the pipeline's duration for the pipeline's size", () => {
    expect(wavSeconds(PIPELINE_WAV_BYTES)).toBe(10);
    expect(formatDuration(wavSeconds(48000 * 3 * 75 + 44))).toBe("1:15");
  });
  it("is 0 for a bare 44-byte header, and for less or a bad size", () => {
    expect(wavSeconds(44)).toBe(0);
    expect(wavSeconds(10)).toBe(0);
    expect(wavSeconds(Number.NaN)).toBe(0);
  });
});

describe("dialog and checked state (7.3, 8.11)", () => {
  it("is a dialog with an accessible name, open, and the scan passes", () => {
    const out = render(cleared);
    expect(out).toMatch(/^<dialog [^>]*aria-labelledby="ex-title"[^>]* open=""/);
    expect(out).toMatch(/<h2 [^>]*id="ex-title"[^>]*>Leave an offering<\/h2>/);
    expect(scanMarkup(out)).toEqual([]);
  });

  it("reports each row's checked state natively inside a label that names it", () => {
    const none = rows(render(cleared));
    expect(none.every((r) => !/\bchecked/.test(r))).toBe(true);
    const some = rows(render(cleared, { ...initialExportState, selected: ["band"] }));
    expect(some.filter((r) => /\bchecked=""/.test(r))).toHaveLength(1);
    expect(render(cleared)).toMatch(/<label class="ex-choice"><input type="checkbox"[^>]*\/><span class="ex-choice-name">voice<\/span>/);
  });

  it("the scan fails a nameless dialog and a custom checkable row with no state", () => {
    expect(scanMarkup('<dialog open=""><p>x</p></dialog>').map((v) => v.rule)).toContain("nameless-dialog");
    expect(scanMarkup('<div role="checkbox" aria-label="Voice"></div>').map((v) => v.rule)).toContain("toggle-state");
    expect(scanMarkup('<div role="checkbox" aria-checked="true" aria-label="Voice"></div>')).toEqual([]);
  });

  it("the scan passes while running, confirming and refused-free finished states", () => {
    const running: ExportState = {
      phase: "running",
      selected: ["voice", "band"],
      confirmed: true,
      files: { provenance: { state: "done" }, voice: { state: "working" }, band: { state: "failed", retry: true } },
    };
    expect(scanMarkup(render(cleared, running, { voice: 0.5 }))).toEqual([]);
    expect(scanMarkup(render(cleared, { ...initialExportState, phase: "confirming", selected: ["voice"] }))).toEqual([]);
  });
});

describe("Escape (7.4)", () => {
  it("dismisses only the confirmation while it shows, otherwise closes the sheet", () => {
    expect(cancelEffect(true)).toBe("decline");
    expect(cancelEffect(false)).toBe("close");
  });
});

describe("progress and count (7.7)", () => {
  const files: ExportState["files"] = {
    provenance: { state: "done" },
    voice: { state: "done" },
    band: { state: "working" },
    "instrument-piano": { state: "queued" },
    "instrument-cornet": { state: "queued" },
  };
  const state: ExportState = { phase: "running", selected: ["voice", "band"], confirmed: true, files };

  it("shows '2 of 5 files done' and a percentage for the working file", () => {
    const out = render(cleared, state, { band: 0.42 });
    expect(out).toContain("2 of 5 files done");
    expect(out).toContain("Saving… 42%");
    expect(out).toContain("Saved 100%");
    expect(out).toContain("Waiting");
  });

  it("shows no percentage while a working file's size is unknown", () => {
    const out = render(cleared, state, { band: null });
    expect(out).toContain("Saving…<");
    expect(filePercent({ state: "working" }, null)).toBeNull();
    expect(filePercent({ state: "working" }, 1.7)).toBe(100);
  });

  it("shows no count before an export starts", () => {
    expect(render(cleared)).not.toContain("files done");
  });
});

describe("not available (7.10)", () => {
  const cases: [string, LoadedAnswer][] = [
    ["locked", { kind: "record", record: { ...base, status: "locked" as RecordDetail["status"] } }],
    ["arriving", { kind: "record", record: { ...base, status: "arriving" as RecordDetail["status"], stems: undefined } }],
    ["unknown", { kind: "refused" }],
  ];
  it.each(cases)("%s shows the message with zero rows and zero downloads", (_n, answer) => {
    const out = render(answer);
    expect(out).toContain(NOT_ON_TABLE);
    expect(rows(out)).toHaveLength(0);
    expect(out).not.toMatch(/ex-offer|download|\/audio\//);
    expect(scanMarkup(out)).toEqual([]);
  });
});
