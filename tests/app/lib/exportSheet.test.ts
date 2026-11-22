import { describe, expect, it } from "vitest";
import {
  exportOffer,
  exportReducer,
  initialExportState,
  type ExportAction,
  type ExportState,
  type RecordAnswer,
} from "../../../src/app/lib/exportSheet.js";

const stem = (kind: string, format = "wav") => ({ kind, format, bytes: 10, url: `/audio/${kind}.${format}` });
const cleared = (stems?: ReturnType<typeof stem>[]): RecordAnswer => ({
  kind: "record",
  record: { status: "cleared", stems },
});

const run = (actions: ExportAction[], from: ExportState = initialExportState) => actions.reduce(exportReducer, from);

describe("exportOffer", () => {
  it("offers only wav stems, in voice, band, instrument order", () => {
    const offer = exportOffer(
      cleared([
        stem("instrument-piano"),
        stem("band", "mp3"),
        stem("band"),
        stem("voice", "mp3"),
        stem("voice"),
        stem("instrument-banjo"),
      ]),
    );
    expect(offer.choices.map((c) => c.kind)).toEqual(["voice", "band", "instrument-piano", "instrument-banjo"]);
    expect(offer.choices.every((c) => c.url.endsWith(".wav"))).toBe(true);
  });

  it("never offers original, clean or dust", () => {
    const offer = exportOffer(cleared([stem("original"), stem("clean"), stem("dust"), stem("voice")]));
    expect(offer.choices.map((c) => c.kind)).toEqual(["voice"]);
  });

  it("offers nothing for a cleared record with no stems", () => {
    expect(exportOffer(cleared([])).choices).toEqual([]);
    expect(exportOffer(cleared(undefined)).choices).toEqual([]);
  });

  it("offers nothing for a record that is not cleared or an answer that is refused", () => {
    expect(exportOffer({ kind: "record", record: { status: "locked", stems: [stem("voice")] } }).choices).toEqual([]);
    expect(exportOffer({ kind: "refused" }).choices).toEqual([]);
  });
});

describe("exportReducer", () => {
  it("start with no selection does nothing", () => {
    expect(exportReducer(initialExportState, { type: "start" })).toBe(initialExportState);
  });

  it("decline keeps the selection and confirmed stays false", () => {
    const s = run([{ type: "toggle", kind: "voice" }, { type: "start" }, { type: "decline" }]);
    expect(s.phase).toBe("choosing");
    expect(s.selected).toEqual(["voice"]);
    expect(s.confirmed).toBe(false);
  });

  it("only confirm reaches running", () => {
    const confirming = run([{ type: "toggle", kind: "voice" }, { type: "start" }]);
    expect(confirming.phase).toBe("confirming");
    for (const a of [{ type: "fileStarted", id: "voice" }, { type: "fileDone", id: "voice" }, { type: "retry", id: "voice" }] as ExportAction[]) {
      expect(exportReducer(confirming, a).phase).toBe("confirming");
    }
    const running = exportReducer(confirming, { type: "confirm" });
    expect(running.phase).toBe("running");
    expect(running.confirmed).toBe(true);
    expect(Object.keys(running.files).sort()).toEqual(["provenance", "voice"]);
  });

  it("fileFailed keeps earlier done files", () => {
    const s = run([
      { type: "toggle", kind: "voice" },
      { type: "toggle", kind: "band" },
      { type: "start" },
      { type: "confirm" },
      { type: "fileDone", id: "provenance" },
      { type: "fileFailed", id: "voice", retry: true },
    ]);
    expect(s.files.provenance).toEqual({ state: "done" });
    expect(s.files.voice).toEqual({ state: "failed", retry: true });
    expect(s.phase).toBe("running");
  });

  it("refused ends in refused", () => {
    const s = run([{ type: "toggle", kind: "voice" }, { type: "start" }, { type: "confirm" }, { type: "refused" }]);
    expect(s.phase).toBe("refused");
    expect(s.confirmed).toBe(false);
    expect(s.files).toEqual({});
  });
});
