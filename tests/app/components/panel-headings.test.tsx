// Requirement 18: panel headings, empty-state lines, scene tab text and names, and the Bounce hint.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { emptyScene, SCENE_LETTERS, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer.js";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import type { DanceCardProps } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import { SceneStrip } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import type { SceneStripProps } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import { SynthPanel } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import type { SynthPanelProps } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import { scanMarkup } from "../a11y/scan.js";

const dir = join(process.cwd(), "src", "app", "screens", "SeanceTable");
const css = readFileSync(join(dir, "seance.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = readFileSync(join(process.cwd(), "src", "app", "styles", "tokens.css"), "utf8");

const record = {
  id: "r1",
  status: "cleared" as const,
  title: "T",
  artist: "A",
  year: 1925,
  stems: [{ kind: "voice", format: "wav", bytes: 1, url: "/audio/r1/voice" }],
  withheld: [],
};
const page = renderToStaticMarkup(createElement(Table, { record }));

const CMAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const IDLE: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
const used = (name: string): SceneSlot => ({
  ...emptyScene(name),
  lanes: { voice: { mute: true, solo: false, locked: false } },
});
const empties = (n: number): null[] => Array.from({ length: n }, () => null);

const synthHtml = (parts: SynthPart[]): string =>
  renderToStaticMarkup(
    createElement(SynthPanel, {
      parts,
      library: libraryOf([]),
      selectedPart: 0,
      recordKey: CMAJOR,
      onAddPart: () => {},
      onRemovePart: () => {},
      onSelectPart: () => {},
      onChangePart: () => {},
      onChangeParams: () => {},
      announce: () => {},
    } satisfies SynthPanelProps),
  );
const onePart: SynthPart = {
  patchId: FACTORY_PRESETS[0]!.id,
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
};

const danceHtml = (over: Partial<DanceCardProps> = {}): string =>
  renderToStaticMarkup(
    createElement(DanceCard, {
      song: [],
      slots: [used("Intro"), ...empties(SCENE_SLOTS - 1)],
      selectedScene: 0,
      playerState: IDLE,
      onSongChange: () => {},
      onPlaySong: () => {},
      onPlayFrom: () => {},
      onStopSong: () => {},
      onLoopSection: () => {},
      announce: () => {},
      ...over,
    }),
  );

const stripHtml = (slots: SceneSlot[]): string =>
  renderToStaticMarkup(
    createElement(SceneStrip, {
      slots,
      selected: 0,
      pending: null,
      canUndo: false,
      undoLabel: "",
      onSelect: () => {},
      onDuplicate: () => "done",
      onDuplicateInto: () => {},
      onRename: () => ({ ok: true }),
      onClear: () => {},
      onDelete: () => {},
      onUndo: () => {},
    } satisfies SceneStripProps),
  );

const tabsOf = (markup: string): { text: string; label: string }[] =>
  [...markup.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => {
    const open = m[0];
    const end = markup.indexOf("</button>", m.index);
    const inner = markup.slice(m.index + open.length, end).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return { text: inner, label: /aria-label="([^"]*)"/.exec(open)?.[1] ?? "" };
  });

describe("headings", () => {
  it("shows 'Spirit synths' and 'The dance card' as h2 in the same class as 'Drum roll'", () => {
    expect(page).toContain('<h2 class="st-heading">Drum roll</h2>');
    expect(page).toContain('<h2 class="st-heading">Spirit synths</h2>');
    expect(page).toContain('<h2 class="st-heading">The dance card</h2>');
  });

  it("styles .st-heading in --font-display italic", () => {
    const rule = /\.st-heading\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/font-style:\s*italic/);
    // The display face comes from the shared heading rule in base.css, which reads the token.
    const base = readFileSync(join(process.cwd(), "src", "app", "styles", "base.css"), "utf8");
    expect(base).toMatch(/h2,\s*h3\s*\{[^}]*font-family:\s*var\(--font-display\)/);
    expect(tokens).toContain("--font-display");
  });
});

describe("empty-state lines", () => {
  it("shows the synth line with no part and removes it with one", () => {
    expect(synthHtml([])).toContain("Add a part to play a spirit as an instrument.");
    expect(synthHtml([onePart])).not.toContain("Add a part to play a spirit as an instrument.");
  });

  it("shows the dance card line with no section and removes it with one", () => {
    expect(danceHtml()).toContain("Add a section: pick a scene and how many bars.");
    expect(danceHtml({ song: [{ sceneIndex: 0, bars: 4 }] })).not.toContain("Add a section: pick a scene and how many bars.");
  });
});

describe("scene tabs", () => {
  it("reads 'Scene A' to 'Scene H' for default names, one letter in each accessible name", () => {
    const slots: SceneSlot[] = SCENE_LETTERS.map((l) => emptyScene(l));
    const tabs = tabsOf(stripHtml(slots));
    expect(tabs).toHaveLength(8);
    SCENE_LETTERS.forEach((letter, i) => {
      expect(tabs[i]!.text).toContain(`Scene ${letter}`);
      expect(tabs[i]!.label).toBe(`Scene ${letter}`);
      expect(tabs[i]!.label.split(letter).length - 1).toBe(1);
    });
  });

  it("shows a renamed Scene's name, with the letter once in its accessible name", () => {
    const tabs = tabsOf(stripHtml([used("Verse"), ...empties(SCENE_SLOTS - 1)]));
    expect(tabs[0]!.text).toContain("Verse");
    expect(tabs[0]!.label).toBe("Scene A, Verse");
    expect(tabs[0]!.label.split("A").length - 1).toBe(1);
  });

  it("shows a name of <b>x</b> as text", () => {
    const out = stripHtml([used("<b>x</b>"), ...empties(SCENE_SLOTS - 1)]);
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
    expect(tabsOf(out)[0]!.label).toBe("Scene A, &lt;b&gt;x&lt;/b&gt;");
  });

  it("labels a Dance_Card section with the tab text", () => {
    const out = danceHtml({ song: [{ sceneIndex: 0, bars: 4 }, { sceneIndex: 1, bars: 2 }] });
    expect(out).toContain("Intro");
    expect(out).toContain("Scene B");
  });
});

describe("Bounce song", () => {
  const bounceButton = (markup: string): string => /<button[^>]*data-bounce-song[^>]*>Bounce song<\/button>/.exec(markup)?.[0] ?? "";

  it("is disabled with its name and a visible description while the Song is empty", () => {
    const button = bounceButton(page);
    expect(button).not.toBe("");
    expect(button).toContain('disabled=""');
    expect(button).toContain('aria-describedby="st-bounce-song-hint"');
    expect(button).not.toContain("aria-label");
    expect(page).toMatch(/<span[^>]*id="st-bounce-song-hint"[^>]*>Add a section to the dance card first\.<\/span>/);
  });
});

describe("accessibility scan", () => {
  it("passes for the Table, the synth panel, the dance card and the scene strip", () => {
    expect(scanMarkup(page)).toEqual([]);
    expect(scanMarkup(synthHtml([]))).toEqual([]);
    expect(scanMarkup(danceHtml())).toEqual([]);
    expect(scanMarkup(stripHtml([used("<b>x</b>"), ...empties(SCENE_SLOTS - 1)]))).toEqual([]);
  });
});
