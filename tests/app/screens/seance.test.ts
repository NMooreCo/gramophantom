import { createElement, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_MIX, lanesOf, toggleMute, toggleSolo } from "../../../src/app/lib/seance.js";
import { Lanes } from "../../../src/app/screens/SeanceTable/Lanes.js";
import { NO_STEMS_MESSAGE, SeanceFrame, Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import type { SeanceView } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import { STRETCH_FAILED_MESSAGE, TRACK_DRAG_TYPE } from "../../../src/app/screens/SeanceTable/Lane.js";

const stemsOf = (kinds: string[]) => kinds.map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/x/${kind}` }));
const countOf = (html: string, re: RegExp) => html.match(re)?.length ?? 0;

describe("a record with no stems", () => {
  const record = { title: "Test Title", artist: "Test Artist", year: 1925 };

  it("says quietly that its spirits haven't been separated yet, with no lane", () => {
    const html = renderToStaticMarkup(createElement(Table, { record }));
    expect(html).toContain(NO_STEMS_MESSAGE);
    expect(html).not.toContain('data-lane="');
  });

  it("says the same when the record lists only its original, clean and dust takes", () => {
    const stems = stemsOf(["original", "clean", "dust"]);
    const html = renderToStaticMarkup(createElement(Table, { record: { ...record, stems } }));
    expect(html).toContain(NO_STEMS_MESSAGE);
  });
});

describe("a cleared record with voice and band", () => {
  const record = { id: "r1", status: "cleared" as const, title: "T", artist: "A", year: 1925, stems: stemsOf(["voice", "band"]) };
  const html = renderToStaticMarkup(createElement(Table, { record }));

  it("renders a lane each for voice and band, and the original last", () => {
    expect(html).not.toContain(NO_STEMS_MESSAGE);
    const kinds = [...html.matchAll(/<div class="lane(?: [^"]*)?" data-lane="([^"]+)"/g)].map((m) => m[1]);
    expect(kinds).toEqual(["voice", "band", "original"]);
  });

  it("gives each lane solo, mute and lock", () => {
    for (const name of ["voice", "band", "original"]) {
      expect(html).toContain(`aria-label="Solo ${name}"`);
      expect(html).toContain(`aria-label="Mute ${name}"`);
      expect(html).toContain(`aria-label="Lock ${name} to the session tempo"`);
    }
  });

  it("starts with only the original muted", () => {
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Mute original"/);
    expect(countOf(html, /aria-label="Mute [^"]+"/g)).toBe(3);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Mute voice"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Mute band"/);
  });

  it("links to the export route", () => {
    expect(html).toContain('href="#/record/r1/export"');
    expect(html).toContain("Leave an offering");
  });

  it("shows the 16 pads of the current bank and the 80 step cells (the-program R1.5)", () => {
    expect(countOf(html, /class="pb-pad"/g)).toBe(16);
    expect(countOf(html, /class="sg-cell"/g)).toBe(80);
  });
});

describe("a record with a withheld stem", () => {
  const record = {
    id: "r1",
    status: "cleared" as const,
    title: "T",
    artist: "A",
    year: 1925,
    stems: stemsOf(["voice"]),
    withheld: [{ kind: "band" }],
  };
  const html = renderToStaticMarkup(createElement(Table, { record }));

  it("greys the withheld lane and requests no audio for it", () => {
    expect(html).toContain("didn&#x27;t come through cleanly");
    expect(html).toMatch(/data-lane="band"/);
    expect(html).not.toContain("/audio/x/band");
  });
});

describe("the offering link", () => {
  const record = { id: "r1", title: "T", artist: "A", year: 1925, stems: stemsOf(["voice"]) };

  it("is absent for a record that is not cleared", () => {
    const html = renderToStaticMarkup(createElement(Table, { record: { ...record, status: "arriving" as const } }));
    expect(html).not.toContain("Leave an offering");
    expect(html).not.toContain("/export");
  });

  it("is absent when the record has no id", () => {
    const { id: _id, ...rest } = record;
    const html = renderToStaticMarkup(createElement(Table, { record: { ...rest, status: "cleared" as const } }));
    expect(html).not.toContain("Leave an offering");
  });
});

describe("the frame around the table", () => {
  const table = vi.fn(() => null);
  const frame = (view: SeanceView) =>
    renderToStaticMarkup(createElement(SeanceFrame, { view, backTo: "#/record/r1", onRetry: () => {}, table }));

  it("says the record is not on the table, with no lane and no Summon, when it is missing", () => {
    const html = frame({ kind: "missing" });
    expect(html).toContain("not on the table");
    expect(html).not.toContain("lane");
    expect(html).not.toContain("Summon");
    expect(table).not.toHaveBeenCalled();
  });

  it("offers Try again when the shop could not be reached", () => {
    const html = frame({ kind: "error" });
    expect(html).toContain("Try again");
    expect(table).not.toHaveBeenCalled();
  });
});

describe("a lane marked unavailable", () => {
  const lanes = lanesOf({ id: "r1", stems: stemsOf(["voice", "band"]) });
  const html = renderToStaticMarkup(
    createElement(Lanes, {
      lanes,
      mix: INITIAL_MIX,
      statuses: { voice: "unavailable" as const },
      onSolo: () => {},
      onMute: () => {},
      onToggleLock: () => {},
    }),
  );

  it("shows the text Unavailable and disables solo, mute and lock for that lane only", () => {
    expect(countOf(html, /Unavailable/g)).toBe(1);
    for (const label of ["Solo voice", "Mute voice", "Lock voice to the session tempo"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*aria-label="${label}"[^>]*disabled`));
    }
    expect(html).not.toMatch(/aria-label="Solo band"[^>]*disabled/);
  });
});

describe("the lanes' solo and mute buttons", () => {
  const lanes = lanesOf({ id: "r1", stems: stemsOf(["voice", "band", "instrument-piano"]) });
  const props = { lanes, mix: { solo: [], mute: [] }, onSolo: () => {}, onMute: () => {} };

  it("are toggle buttons named for their stem, unpressed to begin with", () => {
    const html = renderToStaticMarkup(createElement(Lanes, props));
    for (const name of ["voice", "band", "piano"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*aria-label="Solo ${name}"`));
      expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*aria-label="Mute ${name}"`));
    }
  });

  it("show a pressed state for the stem that is soloed or muted, and only that one", () => {
    const mix = toggleMute(toggleSolo({ solo: [], mute: [] }, "voice"), "instrument-piano");
    const html = renderToStaticMarkup(createElement(Lanes, { ...props, mix }));
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Solo voice"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Mute piano"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Mute voice"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Solo piano"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
  });

  it("dim the lanes that would not be heard", () => {
    const mix = toggleSolo({ solo: [], mute: [] }, "voice");
    const html = renderToStaticMarkup(createElement(Lanes, { ...props, mix }));
    // band, piano and the original are quiet while voice is soloed
    expect(html.match(/lane-quiet/g)).toHaveLength(3);
  });

  it("report the right stem when pressed", () => {
    const onSolo = vi.fn();
    const onMute = vi.fn();
    // Lanes has no hooks, so call it and read the Lane elements' handlers (Lane itself uses hooks).
    const tree = Lanes({ ...props, onSolo, onMute });
    const laneOf = (kind: string) => {
      const found = (tree.props.children as ReactNode[]).flat().find(
        (n) => isValidElement<{ kind?: string }>(n) && n.props.kind === kind,
      ) as ReactElement<{ onSolo: (k: string) => void; onMute: (k: string) => void }> | undefined;
      if (found === undefined) throw new Error(`no lane ${kind}`);
      return found.props;
    };
    laneOf("band").onSolo("band");
    laneOf("instrument-piano").onMute("instrument-piano");
    expect(onSolo).toHaveBeenCalledExactlyOnceWith("band");
    expect(onMute).toHaveBeenCalledExactlyOnceWith("instrument-piano");
  });
});

describe("the lane helpers that lived in the ribbons module", () => {
  it("keep their wording and drag type", () => {
    expect(STRETCH_FAILED_MESSAGE).toBe("The stretch failed, so this one plays at its own speed.");
    expect(TRACK_DRAG_TYPE).toBe("application/x-gramophantom-track");
  });

  it("shows Not locked and the stretch message for a lane whose stretch failed", () => {
    const lanes = lanesOf({ id: "r1", stems: stemsOf(["voice"]) });
    const html = renderToStaticMarkup(
      createElement(Lanes, {
        lanes,
        mix: INITIAL_MIX,
        onSolo: () => {},
        onMute: () => {},
        stretchFailed: ["voice"],
      }),
    );
    expect(html).toContain("Not locked");
    expect(html).toContain(STRETCH_FAILED_MESSAGE);
  });
});
