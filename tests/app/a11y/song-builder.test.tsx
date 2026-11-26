// Combined accessibility scan over the song-builder components, each in a few representative
// states. Uses the dependency-free scanner in ./scan.ts (control names, toggle/tab/checkable
// state, dialog names). Requirements 14.1 and 14.8.
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import * as React from "react";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { emptyPadStepRow } from "../../../src/app/audio/padStepRow.js";
import { PROJECT_FORMAT, serializeProject } from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import type { BounceResult } from "../../../src/app/engine/bounce.js";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer.js";
import { BounceDialog } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import type { BounceDialogProps } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import type { DanceCardProps } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import { KeyboardPlay } from "../../../src/app/screens/SeanceTable/KeyboardPlay.js";
import type { KeyboardPlayProps } from "../../../src/app/screens/SeanceTable/KeyboardPlay.js";
import { MelodicRoll } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import type { MelodicRollProps } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import { MidiConnect } from "../../../src/app/screens/SeanceTable/MidiConnect.js";
import type { MidiConnectProps } from "../../../src/app/screens/SeanceTable/MidiConnect.js";
import { PadStepRow } from "../../../src/app/screens/SeanceTable/PadStepRow.js";
import { PatchBrowser } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import type { PatchBrowserProps } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import { PatchBar } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import type { PatchBarProps } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import { ProjectFileBar } from "../../../src/app/screens/SeanceTable/ProjectFileBar.js";
import type { ProjectFileBarProps } from "../../../src/app/screens/SeanceTable/ProjectFileBar.js";
import { SceneStrip } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import type { SceneStripProps } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import { SynthPanel } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import type { SynthPanelProps } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import { button, click, findAll, mount } from "../components/hookHarness.js";
import { scanMarkup } from "./scan.js";

const noop = () => {};
const markup = (el: ReactElement): string => renderToStaticMarkup(el);
const CMAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const used = (name: string): SceneSlot => ({
  ...emptyScene(name),
  lanes: { voice: { mute: true, solo: false, locked: false } },
});
const part = (patchId: string, over: Partial<SynthPart> = {}): SynthPart => ({
  patchId,
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
  ...over,
});

describe("song-builder accessibility scan", () => {
  it("SceneStrip: selected, pending and empty tabs, with undo", () => {
    const base: SceneStripProps = {
      slots: [used("Intro"), used("Verse"), ...Array.from({ length: SCENE_SLOTS - 2 }, () => null)],
      selected: 0,
      pending: null,
      canUndo: false,
      undoLabel: "",
      onSelect: noop,
      onDuplicate: () => "done",
      onDuplicateInto: noop,
      onRename: () => ({ ok: true }),
      onClear: noop,
      onDelete: noop,
      onUndo: noop,
    };
    const states: Partial<SceneStripProps>[] = [
      {},
      { selected: 1, canUndo: true, undoLabel: "Undo delete" },
      { pending: 3 },
      { selected: 5 },
    ];
    for (const over of states) {
      const out = markup(createElement(SceneStrip, { ...base, ...over }));
      expect(out).toContain('role="tab"');
      expect(scanMarkup(out), JSON.stringify(over)).toEqual([]);
    }
  });

  it("PadStepRow: empty, filled and armed", () => {
    const filled = [...emptyPadStepRow()];
    filled[0] = { bank: "b1", pad: 0 };
    filled[4] = { bank: "b1", pad: 2 };
    const states = [
      { row: emptyPadStepRow(), recordArmed: false, canUndo: false },
      { row: filled, recordArmed: true, canUndo: true, playingStep: 4 },
    ];
    for (const over of states) {
      const out = markup(createElement(PadStepRow, { onSet: noop, onRecord: noop, onUndoTake: noop, ...over }));
      expect(scanMarkup(out)).toEqual([]);
    }
  });

  it("SynthPanel: one part, four parts, a muted scale-mode part", () => {
    const first = FACTORY_PRESETS[0]!.id;
    const base: SynthPanelProps = {
      parts: [part(first)],
      library: libraryOf([]),
      selectedPart: 0,
      recordKey: CMAJOR,
      onAddPart: noop,
      onRemovePart: noop,
      onSelectPart: noop,
      onChangePart: noop,
      onChangeParams: noop,
      announce: noop,
    };
    const every = FACTORY_PRESETS.map((p) => part(p.id));
    const states: Partial<SynthPanelProps>[] = [
      {},
      { parts: every.slice(0, 4), selectedPart: 2 },
      { parts: [part(first, { mute: true, snapMode: "scale" })], recordKey: null },
      { parts: [] },
    ];
    for (const over of states) {
      expect(scanMarkup(markup(createElement(SynthPanel, { ...base, ...over })))).toEqual([]);
    }
    // Every engine's controls, one engine at a time.
    for (const p of FACTORY_PRESETS) {
      const out = markup(createElement(SynthPanel, { ...base, parts: [part(p.id)] }));
      expect(scanMarkup(out), p.patch.name).toEqual([]);
    }
  });

  it("MelodicRoll: chromatic and scale modes, with notes", () => {
    const base: MelodicRollProps = {
      part: part("sampler-candle-stub"),
      recordKey: CMAJOR,
      octaveBase: 60,
      onChange: noop,
      onOctave: noop,
      announce: noop,
    };
    const notes = [{ pitch: 60, step: 2, length: 1, velocity: 96 }];
    const states: Partial<MelodicRollProps>[] = [
      {},
      { part: part("x", { notes }) },
      { part: part("x", { snapMode: "scale", notes }) },
      { part: part("x", { snapMode: "scale" }), recordKey: null },
    ];
    for (const over of states) {
      const out = markup(createElement(MelodicRoll, { ...base, ...over }));
      expect(out).toContain('role="checkbox"');
      expect(scanMarkup(out)).toEqual([]);
    }
  });

  it("DanceCard: empty, with sections, a deleted scene, and playing", () => {
    const idle: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
    const slots: SceneSlot[] = [used("Intro"), used("Verse"), ...Array.from({ length: SCENE_SLOTS - 2 }, () => null)];
    const base: DanceCardProps = {
      song: [],
      slots,
      selectedScene: 0,
      playerState: idle,
      onSongChange: noop,
      onPlaySong: noop,
      onPlayFrom: noop,
      onStopSong: noop,
      onLoopSection: noop,
      announce: noop,
    };
    const song = [
      { sceneIndex: 0, bars: 4 },
      { sceneIndex: 1, bars: 8 },
    ];
    const states: Partial<DanceCardProps>[] = [
      {},
      { song },
      { song: [...song, { sceneIndex: 6, bars: 2 }] },
      { song, playerState: { ...idle, playing: true, sectionIndex: 1, barInSection: 2, loopSection: 1 } },
    ];
    for (const over of states) {
      expect(scanMarkup(markup(createElement(DanceCard, { ...base, ...over }))), JSON.stringify(over)).toEqual([]);
    }
  });

  it("DanceCard Section options: open with drums on, drums off (Fill disabled), and a muted part", () => {
    const idle: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
    const withParts: SceneSlot[] = [
      { ...emptyScene("Intro"), parts: [part("a"), part("b")] },
      ...Array.from({ length: SCENE_SLOTS - 1 }, () => null),
    ];
    const base: DanceCardProps = {
      song: [{ sceneIndex: 0, bars: 4 }],
      slots: withParts,
      selectedScene: 0,
      playerState: idle,
      onSongChange: noop,
      onPlaySong: noop,
      onPlayFrom: noop,
      onStopSong: noop,
      onLoopSection: noop,
      announce: noop,
      patchName: (id) => (id === "a" ? "Parlour organ" : null),
    };
    const songs: Song[] = [
      base.song,
      [{ sceneIndex: 0, bars: 4, overrides: { drumsOff: true, fill: 9 } }],
      [{ sceneIndex: 0, bars: 4, overrides: { mutedParts: [1], fill: 9 } }],
    ];
    for (const song of songs) {
      const m = mount(DanceCard, { ...base, song });
      click(button(m.tree(), "Options for section 1, Intro"));
      const out = markup(m.tree());
      expect(out).toContain("Fill on last bar");
      expect(scanMarkup(out), JSON.stringify(song)).toEqual([]);
    }
  });

  it("PatchBar: a user patch, a factory preset, and an open replace question", () => {
    const preset = FACTORY_PRESETS[0]!;
    const user = (id: string, name: string): LibraryEntry => ({
      id,
      factory: false,
      patch: { name, engine: preset.patch.engine, schemaVersion: 1, params: { ...preset.patch.params } },
    });
    const mine = user("user-1", "Mine");
    const other = user("user-2", "Other");
    const base: PatchBarProps = {
      entry: mine,
      userEntries: [mine],
      scenes: [],
      onLibraryChange: noop,
      announce: noop,
    };
    expect(scanMarkup(markup(createElement(PatchBar, base)))).toEqual([]);
    expect(scanMarkup(markup(createElement(PatchBar, { ...base, entry: libraryOf([])[0]!, userEntries: [] })))).toEqual([]);

    const m = mount(PatchBar, { ...base, entry: other, userEntries: [mine, other] });
    const [input] = findAll(m.tree(), (t, p) => t === "input" && p["type"] === "text");
    (input!.props["onChange"] as (e: unknown) => void)({ target: { value: "Mine" } });
    click(button(m.tree(), "Save patch"));
    const asking = markup(m.tree());
    expect(asking).toContain("Replace Mine?");
    expect(scanMarkup(asking)).toEqual([]);
  });

  it("PatchBrowser: factory and user rows, a rename field, and a delete question", () => {
    const preset = FACTORY_PRESETS[0]!;
    const entry = (id: string, name: string): LibraryEntry => ({
      id,
      factory: false,
      patch: { name, engine: preset.patch.engine, schemaVersion: 1, params: { ...preset.patch.params } },
    });
    const base: PatchBrowserProps = {
      userEntries: [entry("user-1", "Mine"), entry("user-2", "Other")],
      currentId: "user-1",
      scenes: [{ name: "Scene A", parts: [{ patchId: "user-2" }] }],
      onLibraryChange: noop,
      onAudition: () => ({ ok: true }),
      onStopAudition: noop,
      onClose: noop,
      announce: noop,
    };
    const closed = markup(createElement(PatchBrowser, base));
    expect(closed).toContain("<dialog");
    expect(scanMarkup(closed)).toEqual([]);

    const m = mount(PatchBrowser, base);
    click(button(m.tree(), "Rename Mine"));
    const renaming = markup(m.tree());
    expect(renaming).toContain("Rename to this");
    expect(scanMarkup(renaming)).toEqual([]);
    click(button(m.tree(), "Cancel"));
    click(button(m.tree(), "Delete Other"));
    const asking = markup(m.tree());
    expect(asking).toContain("Delete anyway");
    expect(scanMarkup(asking)).toEqual([]);
  });

  it("KeyboardPlay: off and on", () => {
    const props: KeyboardPlayProps = {
      partLabel: "Part 1",
      baseNote: 48,
      recordKey: null,
      snapMode: "chromatic",
      playing: false,
      onNoteOn: () => ({ ok: true }),
      onNoteOff: noop,
      onPrime: noop,
      announce: noop,
    };
    const m = mount(KeyboardPlay, props);
    expect(scanMarkup(markup(m.tree()))).toEqual([]);
    click(button(m.tree(), "Play with keyboard"));
    const on = markup(m.tree());
    expect(on).toContain("kp-keys");
    expect(scanMarkup(on)).toEqual([]);
  });

  it("MidiConnect: unavailable and available", () => {
    const base: MidiConnectProps = {
      onNoteOn: noop,
      onNoteOff: noop,
      announce: noop,
      recordKey: CMAJOR,
      scaleMode: false,
      navigator: {},
    };
    expect(scanMarkup(markup(createElement(MidiConnect, base)))).toEqual([]);
    const available = { ...base, navigator: { requestMIDIAccess: async () => Promise.reject(new Error("x")) } };
    expect(scanMarkup(markup(createElement(MidiConnect, available as MidiConnectProps)))).toEqual([]);
  });

  it("ProjectFileBar: closed, save failed, and the confirm dialog open", async () => {
    const project: ProjectFile = {
      format: PROJECT_FORMAT,
      schemaVersion: 5,
      banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
      recordId: "rec-1",
      tempo: 100,
      scenes: Array.from({ length: 8 }, () => null),
      song: [],
      patches: [],
      guests: [],
      mix: DEFAULT_MIX,
      intro: DEFAULT_ENDS.intro,
      ending: DEFAULT_ENDS.ending,
    };
    const base: ProjectFileBarProps = {
      project,
      projectName: "My song",
      openRecordId: "rec-1",
      hasContent: true,
      userEntries: [],
      saveFailed: false,
      onImport: noop,
      announce: noop,
      saveText: noop,
    };
    expect(scanMarkup(markup(createElement(ProjectFileBar, base)))).toEqual([]);
    expect(scanMarkup(markup(createElement(ProjectFileBar, { ...base, saveFailed: true })))).toEqual([]);

    const m = mount(ProjectFileBar, base);
    const [file] = findAll(m.tree(), (t, p) => t === "input" && p["type"] === "file");
    const chosen = new File([serializeProject(project)], "song.gramophantom.json", { type: "application/json" });
    await (file!.props["onChange"] as (e: unknown) => Promise<void>)({
      currentTarget: { files: [chosen], value: "x" },
    });
    expect(findAll(m.tree(), (t) => t === "dialog")).toHaveLength(1);
    expect(scanMarkup(markup(m.tree()))).toEqual([]);
  });
});

// ---- BounceDialog: a renderer that runs effects, to reach the progress and refusal phases ----

type Internals = { H: unknown };
const internals = (
  React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: Internals }
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

interface EffectSlot {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | void;
}
const sameDeps = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

interface Live {
  tree(): ReactElement;
  unmount(): void;
}

function mountLive(component: (p: BounceDialogProps) => unknown, p: BounceDialogProps): Live {
  const slots: unknown[] = [];
  let tree!: ReactElement;
  let dirty = false;
  let busy = false;
  let unmounted = false;
  const pending: Array<() => void> = [];
  const render = (): void => {
    let cursor = 0;
    const dispatcher = {
      useReducer(reducer: (s: unknown, a: unknown) => unknown, init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = init;
        const dispatch = (a: unknown): void => {
          if (unmounted) return;
          const next = reducer(slots[i], a);
          if (Object.is(next, slots[i])) return;
          slots[i] = next;
          dirty = true;
          if (!busy) commit();
        };
        return [slots[i], dispatch];
      },
      useRef(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = { current: init };
        return slots[i];
      },
      useId() {
        return `:a${cursor++}:`;
      },
      useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
        const i = cursor++;
        const prev = slots[i] as EffectSlot | undefined;
        if (prev !== undefined && sameDeps(prev.deps, deps)) return;
        pending.push(() => {
          if (prev !== undefined && typeof prev.cleanup === "function") prev.cleanup();
          slots[i] = { deps, cleanup: effect() } satisfies EffectSlot;
        });
        if (prev === undefined) slots[i] = { deps: undefined, cleanup: undefined } satisfies EffectSlot;
      },
    };
    const previous = internals.H;
    internals.H = dispatcher;
    try {
      tree = component(p) as ReactElement;
    } finally {
      internals.H = previous;
    }
  };
  function commit(): void {
    busy = true;
    try {
      do {
        dirty = false;
        render();
        for (const run of pending.splice(0)) run();
      } while (dirty);
    } finally {
      busy = false;
    }
  }
  commit();
  return {
    tree: () => tree,
    unmount() {
      for (const s of slots) {
        const slot = s as Partial<EffectSlot> | undefined;
        if (slot && typeof slot.cleanup === "function") slot.cleanup();
      }
      unmounted = true;
    },
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const dialogProps = (over: Partial<BounceDialogProps> = {}): BounceDialogProps => ({
  target: "song",
  start: () => new Promise<BounceResult>(() => {}),
  deliver: () => new Promise(() => {}),
  onClose: noop,
  announce: noop,
  ...over,
});
const confirm = (live: Live): void => {
  (( live.tree() as ReactElement<Record<string, unknown>>).props["onConfirm"] as () => void)();
};

describe("song-builder accessibility scan: BounceDialog", () => {
  beforeAll(() => {
    vi.stubGlobal("document", { activeElement: null });
    vi.stubGlobal("HTMLElement", class {});
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("confirm phase", () => {
    const out = markup(createElement(BounceDialog, dialogProps()));
    expect(scanMarkup(out)).toEqual([]);
  });

  it("progress phase, with a named dialog and a cancel button", () => {
    let report!: (p: number) => void;
    const live = mountLive(
      BounceDialog as never,
      dialogProps({
        start: (_s: AbortSignal, onProgress: (p: number) => void) => {
          report = onProgress;
          return new Promise<BounceResult>(() => {});
        },
      }),
    );
    confirm(live);
    report(40);
    const out = markup(live.tree());
    expect(out).toContain("<progress");
    expect(out).toContain("<dialog");
    expect(scanMarkup(out)).toEqual([]);
    live.unmount();
  });

  it("refusal phase", async () => {
    const live = mountLive(
      BounceDialog as never,
      dialogProps({
        start: async (): Promise<BounceResult> => ({ ok: false, reason: "too-long", message: "That is over ten minutes." }),
      }),
    );
    confirm(live);
    await flush();
    const out = markup(live.tree());
    expect(out).toContain("That is over ten minutes.");
    expect(scanMarkup(out)).toEqual([]);
    live.unmount();
  });
});
