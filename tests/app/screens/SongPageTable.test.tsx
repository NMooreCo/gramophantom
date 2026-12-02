// Song_Page table smoke test (song-sharing 8.4): it renders Play and Stop and the lanes, shows no editing
// control, imports no editing component and creates no AudioContext before a Play gesture.
// Static markup runs no effects, so nothing here builds the engine; the parity test is task 8.8.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialProject } from "../../../src/app/lib/projectState";
import { SongPageTable } from "../../../src/app/screens/SongPage/SongPageTable";

const stems = ["voice", "band"].map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/r1/${kind}` }));
const record = { id: "r1", stems, withheld: [{ kind: "instrument-piano" }] };
const project = initialProject("r1", 100);

describe("SongPageTable", () => {
  const real = (globalThis as { AudioContext?: unknown }).AudioContext;
  let ctor: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    ctor = vi.fn();
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;
  });
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = real;
  });

  const html = (): string =>
    renderToStaticMarkup(createElement(SongPageTable, { project, record }, createElement("p", { id: "kid" }, "child")));

  it("renders Play, Stop, the lanes and its children", () => {
    const h = html();
    expect(h).toMatch(/class="sp-btn sp-play"[^>]*>Play</);
    expect(h).toMatch(/class="sp-btn sp-stop"[^>]*>Stop</);
    expect(h).toContain('data-lane="voice"');
    expect(h).toContain('data-lane="instrument-piano"');
    expect(h).toContain('id="kid"');
  });

  it("shows no editing control", () => {
    const h = html();
    for (const marker of ["st-tempo-input", "st-loop", "st-volume", "ss-tab", "sg-cell", "pad-key", "pb-btn", "Share this song", "Lock "]) {
      expect(h).not.toContain(marker);
    }
    expect(h).not.toContain("draggable");
  });

  it("creates no AudioContext before a Play gesture", () => {
    html();
    expect(ctor).not.toHaveBeenCalled();
  });

  it("imports no editing component and no storage hook", () => {
    const src = readFileSync("src/app/screens/SongPage/SongPageTable.tsx", "utf8");
    const imports = src.split("\n").filter((l) => l.startsWith("import "));
    const banned = [
      "SongShelf", "Program", "Pads", "SynthPanel", "PadBankPanel", "MixPanel", "BounceDialog",
      "GuestPicker", "ChopPanel", "KeyboardPlay", "MidiConnect", "useProject", "useShelf", "TransportBar", "store",
    ];
    for (const name of banned) expect(imports.filter((l) => l.includes(`/${name}`) || l.includes(`{ ${name} }`))).toEqual([]);
  });
});
