import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import { ApiError } from "../../../src/app/api/client.js";
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { PROJECT_FORMAT, parseProjectText, serializeProject } from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import {
  COPY_BY_HAND,
  LINK_COPIED,
  SENDING_TEXT,
  SHARE_FAILED,
  SHARE_LABEL,
  ShareControl,
  TOO_MANY,
  shareProjectText,
} from "../../../src/app/screens/SeanceTable/ShareControl.js";
import type { ShareControlProps } from "../../../src/app/screens/SeanceTable/ShareControl.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";
import type { Mounted } from "./hookHarness.js";

const project = (): ProjectFile => ({
  format: PROJECT_FORMAT,
  schemaVersion: 5,
  banks: [{ id: "b1", name: "My secret bank", pads: Array.from({ length: 16 }, () => null) }],
  recordId: "rec-1",
  tempo: 100,
  scenes: Array.from({ length: 8 }, () => null),
  song: [],
  patches: [],
  guests: [],
  mix: DEFAULT_MIX,
  intro: DEFAULT_ENDS.intro,
  ending: DEFAULT_ENDS.ending,
});

const ID = "AbCdEfGhIjKlMnOp";
const TEXT = "the project text";

const props = (over: Partial<ShareControlProps> = {}): ShareControlProps => ({
  projectText: () => TEXT,
  api: { shareSong: async () => ({ id: ID }) },
  announce: () => {},
  ...over,
});

const status = (m: Mounted): string => textOf(findAll(m.tree(), (_t, p) => p["role"] === "status")[0]);
const shareButton = (m: Mounted) => findAll(m.tree(), (t, p) => t === "button" && p["className"] !== undefined && String(p["className"]).includes("primary"))[0]!;
const press = async (m: Mounted): Promise<void> => {
  await (shareButton(m).props["onClick"] as () => Promise<void>)();
};

describe("ShareControl", () => {
  it("offers 'Share this song' and nothing else at first", () => {
    const m = mount(ShareControl, props());
    expect(textOf(shareButton(m))).toBe(SHARE_LABEL);
    expect(findAll(m.tree(), (t) => t === "code")).toHaveLength(0);
  });

  it("posts the project text and nothing else", async () => {
    const shareSong = vi.fn(async () => ({ id: ID }));
    const m = mount(ShareControl, props({ api: { shareSong } }));
    await press(m);
    expect(shareSong).toHaveBeenCalledTimes(1);
    expect(shareSong.mock.calls[0]).toEqual([TEXT]);
  });

  it("is disabled and says 'Sending…' while in flight, then shows the link", async () => {
    let release: (r: { id: string }) => void = () => {};
    const shareSong = vi.fn(() => new Promise<{ id: string }>((r) => (release = r)));
    const m = mount(ShareControl, props({ api: { shareSong } }));
    const pending = press(m);
    expect(shareButton(m).props["disabled"]).toBe(true);
    expect(textOf(shareButton(m))).toBe(SENDING_TEXT);
    await press(m); // a second press while sending sends nothing
    expect(shareSong).toHaveBeenCalledTimes(1);
    release({ id: ID });
    await pending;
    expect(shareButton(m).props["disabled"]).toBe(false);
    expect(textOf(findAll(m.tree(), (t) => t === "code")[0])).toBe(`https://gramophantom.com/#/song/${ID}`);
  });

  it("says the 429 text and re-enables the control", async () => {
    const announce = vi.fn();
    const shareSong = async () => {
      throw new ApiError("status", "x", 429);
    };
    const m = mount(ShareControl, props({ api: { shareSong }, announce }));
    await press(m);
    expect(status(m)).toBe(TOO_MANY);
    expect(announce).toHaveBeenCalledWith(TOO_MANY);
    expect(shareButton(m).props["disabled"]).toBe(false);
  });

  it.each([
    ["another status", new ApiError("status", "x", 500)],
    ["a network error", new ApiError("network", "x")],
    ["a thrown error", new Error("boom")],
  ])("says the generic text for %s and re-enables the control", async (_n, error) => {
    const m = mount(ShareControl, props({ api: { shareSong: async () => Promise.reject(error) } }));
    await press(m);
    expect(status(m)).toBe(SHARE_FAILED);
    expect(shareButton(m).props["disabled"]).toBe(false);
  });

  it("treats a refused project (getter throws) as the generic failure and sends nothing", async () => {
    const shareSong = vi.fn();
    const m = mount(ShareControl, props({ api: { shareSong }, projectText: () => { throw new Error("no"); } }));
    await press(m);
    expect(shareSong).not.toHaveBeenCalled();
    expect(status(m)).toBe(SHARE_FAILED);
  });

  it("copies the link and announces 'Link copied'", async () => {
    const writeClipboard = vi.fn(async () => {});
    const announce = vi.fn();
    const m = mount(ShareControl, props({ writeClipboard, announce }));
    await press(m);
    click(button(m.tree(), "Copy"));
    await Promise.resolve();
    expect(writeClipboard).toHaveBeenCalledWith(`https://gramophantom.com/#/song/${ID}`);
    expect(announce).toHaveBeenCalledWith(LINK_COPIED);
    expect(status(m)).toBe(LINK_COPIED);
  });

  it("says 'Copy the link by hand' when the clipboard cannot be written", async () => {
    const announce = vi.fn();
    const m = mount(ShareControl, props({ writeClipboard: async () => Promise.reject(new Error("denied")), announce }));
    await press(m);
    await (button(m.tree(), "Copy").props["onClick"] as () => Promise<void>)();
    expect(status(m)).toBe(COPY_BY_HAND);
    expect(announce).toHaveBeenCalledWith(COPY_BY_HAND);
  });
});

describe("shareProjectText", () => {
  it("serializes the project with free text at its default and parses back", () => {
    const text = shareProjectText(project());
    expect(text).not.toContain("My secret bank");
    expect(parseProjectText(text).ok).toBe(true);
    expect(shareProjectText(parseProjectText(text).ok ? (parseProjectText(text) as { project: ProjectFile }).project : project())).toBe(text);
    expect(typeof serializeProject(project())).toBe("string");
  });

  it("throws when an identifier is out of shape", () => {
    const bad = { ...project(), patches: [], banks: project().banks };
    const withBadSynth = { ...bad, scenes: [{ ...(bad.scenes[0] ?? {}), lanes: { "Not A Lane": true } }, ...bad.scenes.slice(1)] } as unknown as ProjectFile;
    expect(() => shareProjectText(withBadSynth)).toThrow();
  });
});

describe("ShareControl in the séance table", () => {
  const src = readFileSync("src/app/screens/SeanceTable/SeanceTable.tsx", "utf8");

  it("is rendered once, right after the Song shelf, inside the Arrange-only block", () => {
    const arrange = src.indexOf('{hasStems && mode === "arrange" ? (');
    const shelf = src.indexOf("<SongShelf", arrange);
    const share = src.indexOf("<ShareControl", arrange);
    expect(arrange).toBeGreaterThan(-1);
    expect(src.match(/<ShareControl\b/g)).toHaveLength(1);
    expect(share).toBeGreaterThan(shelf);
    // nothing but the SongShelf element sits between the shelf and the control
    const between = src.slice(shelf, share);
    expect(between.match(/<[A-Z]\w*/g)).toEqual(["<SongShelf"]);
    expect(src.slice(arrange, share)).not.toMatch(/mode === "(listen|play)"/);
    // song-timing R2.13: Share sends the file export's Project, with the table's live tempo.
    expect(src).toMatch(/<ShareControl projectText=\{\(\) => shareProjectText\(projectWithLiveTempo\(project\.currentProject\(\), state\.tempo\)\)\} api=\{api\} announce=\{say\} \/>/);
  });

  it("is not on the page in the default (Play) mode", () => {
    const page = renderToStaticMarkup(
      createElement(Table, { record: { id: "r", title: "T", artist: "A", year: 1925, stems: [], withheld: [] } as never }),
    );
    expect(page).not.toContain(SHARE_LABEL);
  });
});
