// song-sharing task 8.8, Requirement 8.10: the Song_Page and the Séance table hand the engine the same desk params.
//
// Approach. Rendering Table whole is impractical in the node project (no DOM, and Table pulls in the phrase, shelf,
// bounce and Program hooks). So the comparison is made at the hook level, over the small renderer of
// tests/app/renderHook.ts and a fake table (a spy for `setDesk`):
//   - SongPageTable is run for real (a component with no DOM output we need can run as a hook), with only useTable and
//     useGuests replaced, so its own wiring of useDesk (programContextOf, tracksOf, the stand-ins) is what runs.
//   - Table's call is reproduced the way Table makes it: the real useDesk over { mix, setMix }, { keepMixUndo } and
//     rows = tracksOf(programContextOf(project, lanes)).
// The stand-ins SongPageTable hands to useDesk are reached through a wrapper around useDesk that puts spies behind
// them, so "never called" is observed, not assumed.
// **Validates: Requirements 8.10**
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_MIX, isDefaultMix, withStrip } from "../../../src/app/audio/deskModel";
import type { DeskMix } from "../../../src/app/audio/deskModel";
import { resolveMix } from "../../../src/app/audio/mixParams";
import { deskStripsOf } from "../../../src/app/audio/mixTracks";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import { tracksOf } from "../../../src/app/audio/trackPlan";
import { lanesOf } from "../../../src/app/lib/seance";
import { programContextOf } from "../../../src/app/screens/SeanceTable/programContext";
import type { UseDeskInput } from "../../../src/app/screens/SeanceTable/useDesk";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import { SongPageTable } from "../../../src/app/screens/SongPage/SongPageTable";
import { renderHook } from "../renderHook";

const h = vi.hoisted(() => ({
  songTable: undefined as unknown,
  setMix: vi.fn(),
  keepMixUndo: vi.fn(),
  inputs: [] as unknown[],
}));

vi.mock("../../../src/app/components/Announcer", () => ({ say: vi.fn() }));
vi.mock("../../../src/app/screens/SeanceTable/useTable", () => ({ useTable: () => h.songTable }));
vi.mock("../../../src/app/screens/SeanceTable/useGuests", () => ({
  useGuests: () => ({ ensureFor: () => undefined, version: 0 }),
}));
vi.mock("../../../src/app/screens/SeanceTable/Lanes", () => ({ Lanes: () => null }));
vi.mock("../../../src/app/screens/SeanceTable/PlayheadOverlay", () => ({ PlayheadOverlay: () => null }));
// SongPageTable's useDesk, with spies behind the two stand-ins it passes.
vi.mock("../../../src/app/screens/SeanceTable/useDesk", async (importActual) => {
  const actual = await importActual<typeof import("../../../src/app/screens/SeanceTable/useDesk")>();
  return {
    ...actual,
    useDesk: (input: UseDeskInput) => {
      h.inputs.push(input);
      return actual.useDesk({
        ...input,
        project: {
          ...input.project,
          setMix: (...a: Parameters<UseDeskInput["project"]["setMix"]>) => {
            h.setMix(...a);
            return input.project.setMix(...a);
          },
        },
        scenes: {
          keepMixUndo: (...a: Parameters<UseDeskInput["scenes"]["keepMixUndo"]>) => {
            h.keepMixUndo(...a);
            return input.scenes.keepMixUndo(...a);
          },
        },
      });
    },
  };
});

const { useDesk: realUseDesk } = await vi.importActual<typeof import("../../../src/app/screens/SeanceTable/useDesk")>(
  "../../../src/app/screens/SeanceTable/useDesk",
);

const noopFn = (): void => undefined;

function fakeTable() {
  const setDesk = vi.fn();
  const state = { playing: false, tempo: 90, mix: { solo: [], mute: [] }, tracks: [] };
  const table = {
    status: "ready",
    state,
    message: "",
    position: () => 0,
    setDesk,
    activateDesk: vi.fn(),
    deskNotice: null,
    prime: noopFn,
    retry: noopFn,
    stop: noopFn,
    play: async () => undefined,
    setRecordKey: noopFn,
    setBanks: noopFn,
    getBuffers: () => new Map(),
    sceneTable: {},
  } as unknown as UseTable;
  return { table, setDesk };
}

const stem = (kind: string) => ({ kind, format: "wav", bytes: 1, url: `/audio/r1/${kind}.wav` });
const RECORD = { id: "r1", stems: [stem("voice"), stem("band")], withheld: [] } as never;
const GUEST = { id: "guest-record-aaaa", title: "A Guest Title", artist: "A Guest Artist", stems: ["band"] };

// A muted strip, a soloed strip and a room-sent strip, with a master level and a Room.
const MIX: DeskMix = {
  ...withStrip(
    withStrip(withStrip(DEFAULT_MIX, "lane:voice", { mute: true }), "lane:band", { solo: true, level: -4 }),
    "drums",
    { send: 60, pan: -20 },
  ),
  master: -3,
  room: "parlour",
};

const PROJECT: ProjectFile = {
  format: "gramophantom-project",
  schemaVersion: 5,
  recordId: "r1",
  tempo: 90,
  banks: [],
  scenes: Array.from({ length: 8 }, () => null),
  song: [],
  patches: [],
  guests: [GUEST],
  mix: MIX,
  intro: { kind: "none" },
  ending: { kind: "none" },
} as unknown as ProjectFile;

describe("Song_Page and Séance table: the same Mix reaches table.setDesk (Requirement 8.10)", () => {
  const lanes = lanesOf(RECORD);
  const rows = tracksOf(programContextOf(PROJECT, lanes));

  // Table's call, as Table makes it.
  const tableSide = fakeTable();
  const tableSetMix = vi.fn();
  const tableKeep = vi.fn();
  renderHook(() =>
    realUseDesk({
      project: { mix: PROJECT.mix, setMix: tableSetMix },
      scenes: { keepMixUndo: tableKeep },
      table: tableSide.table,
      rows: tracksOf(programContextOf(PROJECT, lanes)),
      guests: PROJECT.guests,
    }),
  );

  // SongPageTable, run for real.
  const songSide = fakeTable();
  h.songTable = songSide.table;
  const song = renderHook(() => SongPageTable({ project: PROJECT, record: RECORD }));

  // Snapshot now: the config may clear mock calls between tests.
  const tableCalls = tableSide.setDesk.mock.calls.map((c) => c[0]);
  const songCalls = songSide.setDesk.mock.calls.map((c) => c[0]);
  const stand = { setMix: h.setMix.mock.calls.length, keep: h.keepMixUndo.mock.calls.length, inputs: h.inputs.length };
  const lastInput = h.inputs.at(-1) as UseDeskInput;
  const tableStand = { setMix: tableSetMix.mock.calls.length, keep: tableKeep.mock.calls.length };

  it("uses a Mix that is not the default, with a muted, a soloed and a room-sent strip", () => {
    expect(isDefaultMix(MIX)).toBe(false);
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining(["lane:voice", "lane:band", "drums"]));
    const params = tableCalls.at(-1);
    expect(JSON.stringify(params)).toContain("parlour");
  });

  it("sends equal params to setDesk from both", () => {
    expect(songCalls.length).toBeGreaterThan(0);
    expect(tableCalls.length).toBeGreaterThan(0);
    expect(songCalls.at(-1)).toEqual(tableCalls.at(-1));
    expect(songCalls).toEqual(tableCalls);
  });

  it("sends exactly resolveMix of the stored Mix over the Program's rows and the guests", () => {
    const expected = resolveMix(MIX, deskStripsOf(rows, PROJECT.guests));
    expect(songCalls.at(-1)).toEqual(expected);
  });

  it("never calls the no-op setMix or keepMixUndo that SongPageTable hands to useDesk", () => {
    expect(stand.inputs).toBeGreaterThan(0);
    expect(stand.setMix).toBe(0);
    expect(stand.keep).toBe(0);
    expect(tableStand).toEqual({ setMix: 0, keep: 0 });
  });

  it("hands useDesk the stored Mix, the Program's rows and the Project's guests", () => {
    const input = lastInput;
    expect(input.project.mix).toBe(PROJECT.mix);
    expect(input.rows).toEqual(rows);
    expect(input.guests).toBe(PROJECT.guests);
    song.unmount();
  });

  it("wires useDesk with programContextOf and tracksOf in its source", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(resolve(here, "../../../src/app/screens/SongPage/SongPageTable.tsx"), "utf8");
    expect(src).toMatch(/tracksOf\(programContextOf\(project, lanes\)\)/);
    expect(src).toMatch(/useDesk\(\{[^}]*rows: programTracks[^}]*guests: project\.guests/);
    expect(src).toMatch(/mix: project\.mix, setMix: noop/);
  });
});

