import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordDetail, StemInfo } from "../../../src/app/api/index.js";
import { DeckView, TurntableFrame } from "../../../src/app/screens/Turntable/Turntable.js";
import type { DeckViewProps, TurntableView } from "../../../src/app/screens/Turntable/Turntable.js";
import { initialPlayback } from "../../../src/app/lib/playback.js";
import type { PlaybackState, Version } from "../../../src/app/lib/playback.js";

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

const sealed: RecordDetail = { ...cleared, id: "r-2", year: 1926, status: "arriving", freeOn: "2027-01-01" };

const noRef = { current: null };

function deck(record: RecordDetail, state: PlaybackState): string {
  const p: DeckViewProps = {
    record,
    state,
    stage: noRef,
    wave: noRef,
    onDrop: () => {},
    onLift: () => {},
    onVersion: () => {},
    onSummon: () => {},
  };
  return renderToStaticMarkup(createElement(DeckView, p));
}

const state = (record: RecordDetail, versions: readonly Version[] = ["original"], phase: PlaybackState["phase"] = "idle"): PlaybackState => ({
  ...initialPlayback(record.status !== "arriving", versions),
  phase,
});

const frame = (view: TurntableView) =>
  renderToStaticMarkup(createElement(TurntableFrame, { view, onRetry: () => {}, deck: () => "deck" }));

describe("the turntable frame", () => {
  it("shows a status while the record is fetched", () => {
    const out = frame({ kind: "loading" });
    expect(out).toContain('role="status"');
    expect(out).not.toContain("Try again");
  });

  it("offers no retry for a record that is not found", () => {
    const out = frame({ kind: "missing" });
    expect(out).toContain("That record is not on the table.");
    expect(out).not.toContain("Try again");
  });

  it("offers a retry after a network error", () => {
    expect(frame({ kind: "error" })).toContain("Try again");
  });
});

describe("the deck", () => {
  it("shows the loading status while the needle waits for audio", () => {
    expect(deck(cleared, state(cleared, ["original"], "loading"))).toContain("Loading the record…");
    expect(deck(cleared, state(cleared))).not.toContain("Loading the record…");
  });

  it("shows an arriving record sealed, with its free-on date, no arm and no audio", () => {
    const out = deck(sealed, state(sealed));
    expect(out).toContain("January 1, 2027");
    expect(out).toContain("still sealed");
    expect(out).not.toMatch(/tone-arm|tonearm|<audio|\/audio\//i);
    expect(out).not.toContain("Click the tone arm");
    expect(out).not.toContain("Summon");
    expect(out).not.toContain("Leave an offering");
  });

  it("shows the clean / with dust switch only when both versions are listed", () => {
    const stems = [stem("clean"), stem("dust")];
    const both = deck({ ...cleared, stems }, state(cleared, ["clean", "dust"]));
    expect(both).toContain("version-switch");
    expect(both).toContain('type="radio"');
    expect(deck({ ...cleared, stems: [stem("clean")] }, state(cleared, ["original"]))).not.toContain("version-switch");
    expect(deck(cleared, state(cleared))).not.toContain("version-switch");
  });

  it("shows details, the credit and the archive link", () => {
    const out = deck(cleared, state(cleared));
    expect(out).toContain("About this record");
    expect(out).toContain("Test Artist, Cleared Title (1925)");
    expect(out).toContain("UCSB Library, Discography of American Historical Recordings");
    expect(out).toContain('href="https://adp.library.ucsb.edu/"');
    // A sealed record keeps them too.
    const s = deck(sealed, state(sealed));
    expect(s).toContain("About this record");
    expect(s).toContain("adp.library.ucsb.edu");
  });

  it("gives a cleared record Summon and a link to Leave an offering", () => {
    const out = deck(cleared, state(cleared));
    expect(out).toContain("Summon");
    expect(out).toMatch(/<a class="offering" href="[^"]+">Leave an offering<\/a>/);
  });

  it("shows a retry after a playback failure and keeps the details", () => {
    const out = deck(cleared, state(cleared, ["original"], "error"));
    expect(out).toContain("would not play");
    expect(out).toContain("Try again");
    expect(out).toContain("About this record");
    expect(out).toContain("Summon");
  });
});
