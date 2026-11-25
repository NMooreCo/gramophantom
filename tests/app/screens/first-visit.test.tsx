// first-visit: Hear it built, the Seance_Guide, the pointer carry and the Program's labels.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { hearItBuilt } from "../../../src/app/screens/ShopFloor/ShopFloor.js";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import { SeanceGuide, GUIDE_STEP_LABELS, GUIDE_STEP_NOTES } from "../../../src/app/screens/SeanceTable/SeanceGuide.js";
import { CARRY_SLOP, leftLane, padIndexOf, pressedInside } from "../../../src/app/screens/SeanceTable/padPointerDrag.js";
import { NO_SPIRITS_NOTICE, DeckView } from "../../../src/app/screens/Turntable/Turntable.js";
import { distinctLabel } from "../../../src/app/screens/SeanceTable/Program.js";
import { scanMarkup } from "../a11y/scan.js";

describe("hearItBuilt", () => {
  const calls: string[] = [];
  const deps = {
    unlock: () => void calls.push("unlock"),
    intent: (id: string, kind: string) => void calls.push(`intent:${id}:${kind}`),
    go: (hash: string) => void calls.push(`go:${hash}`),
  };
  it("unlocks audio before anything else, then opens the séance table", () => {
    calls.length = 0;
    hearItBuilt({ id: "r1", kinds: ["voice"] }, deps);
    expect(calls).toEqual(["unlock", "intent:r1:play", "go:#/record/r1/seance"]);
  });
  it("opens the record page with the no-stems note when there are no stems", () => {
    calls.length = 0;
    hearItBuilt({ id: "r1", kinds: [] }, deps);
    expect(calls).toEqual(["unlock", "intent:r1:no-stems", "go:#/record/r1"]);
  });
});

describe("the Seance_Guide", () => {
  const steps = (["summon", "play", "light", "bounce"] as const).map((id) => ({
    id,
    label: GUIDE_STEP_LABELS[id],
    note: GUIDE_STEP_NOTES[id],
    why: id === "play" ? "Play song is available after you summon a starter." : null,
  }));
  const html = renderToStaticMarkup(createElement(SeanceGuide, { steps, onStep: () => {}, onGotIt: () => {} }));
  it("is a labelled region with four numbered steps and a Got it button, not a dialog", () => {
    expect(html).toMatch(/role="region"[^>]*aria-labelledby="sg-title"/);
    expect(html).not.toContain("role=\"dialog\"");
    expect(html).not.toContain("aria-modal");
    expect(html.match(/<li /g)).toHaveLength(4);
    for (const l of ["Summon a starter", "Play song", "Light a cell in the Program", "Bounce song", "Got it"]) expect(html).toContain(l);
  });
  it("explains a step that cannot be used yet", () => {
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-describedby="sg-why-play"/);
    expect(html).toContain("Play song is available after you summon a starter.");
  });
  it("names each step button apart from the real control it points at (Go to: ...), and keeps the visible words in the name", () => {
    for (const l of ["Summon a starter", "Play song", "Light a cell in the Program", "Bounce song"]) {
      expect(html).toContain(`aria-label="Go to: ${l}"`);
      expect(html).toContain(`>${l}</button>`); // the visible text is inside the name (label in name)
    }
    expect(html).not.toMatch(/aria-label="Bounce song"/);
  });
  it("passes the markup scan", () => {
    expect(scanMarkup(html)).toEqual([]);
  });
  it("is shown on the first visit to a table, with the Guide button reporting it", () => {
    const stems = ["voice", "band"].map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/r1/${kind}` }));
    const table = renderToStaticMarkup(createElement(Table, { record: { id: "r1", status: "cleared" as const, title: "T", artist: "A", year: 1925, stems } }));
    expect(table).toContain("Séance guide");
    expect(table).toMatch(/class="pb-btn st-guide-btn"[^>]*aria-expanded="true"/);
  });
});

describe("the pointer carry", () => {
  const box = { left: 100, top: 100, right: 500, bottom: 180 };
  it("leaves the lane only past the slop", () => {
    expect(leftLane(300, 140, box)).toBe(false);
    expect(leftLane(300, 180 + CARRY_SLOP, box)).toBe(false);
    expect(leftLane(300, 181 + CARRY_SLOP, box)).toBe(true);
    expect(leftLane(99 - CARRY_SLOP, 140, box)).toBe(true);
  });
  it("starts only from inside the held selection", () => {
    expect(pressedInside(3, { start: 2, end: 4 })).toBe(true);
    expect(pressedInside(5, { start: 2, end: 4 })).toBe(false);
    expect(pressedInside(3, null)).toBe(false);
  });
  it("reads a pad index only when it is one", () => {
    expect(padIndexOf("0", 16)).toBe(0);
    expect(padIndexOf("15", 16)).toBe(15);
    for (const bad of ["16", "-1", "a", "", "1.5", undefined, null]) expect(padIndexOf(bad, 16)).toBeNull();
  });
});

describe("the no-spirits note and the Program's labels", () => {
  it("tells the visitor the record has no spirits yet", () => {
    expect(NO_SPIRITS_NOTICE).toBe("This record has no spirits yet, but you can still hear the record.");
    expect(typeof DeckView).toBe("function");
  });
  it("adds the bank letter so two banks stay apart", () => {
    expect(distinctLabel({ name: "Voice phrases", kind: "bank", kindText: "pad bank A" })).toBe("Voice phrases A");
    expect(distinctLabel({ name: "Voice phrases", kind: "bank", kindText: "pad bank D" })).toBe("Voice phrases D");
    expect(distinctLabel({ name: "voice", kind: "spirit", kindText: "spirit" })).toBe("voice");
  });
});