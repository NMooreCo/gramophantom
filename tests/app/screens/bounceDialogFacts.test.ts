// mixing-desk R7.4, R7.6, R8.4, R8.5, R8.12, R8.13, R8.14, R10.8: the statements the Bounce dialog makes and the
// "Dry stems" toggle. The run's `describe` reads the same Mix the Bounce reads; the dialog renders what it returns.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { guestShortTitle } from "../../../src/app/audio/guestEntry.js";
import type { GuestEntry } from "../../../src/app/audio/guestEntry.js";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import type { PadRef } from "../../../src/app/audio/padStepRow.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { BounceResult } from "../../../src/app/engine/bounce.js";
import type { StemBounceResult } from "../../../src/app/engine/stemBounce.js";
import {
  BounceDialog,
  bounceReducer,
  getDryStems,
  initialBounceState,
  setDryStems,
} from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import {
  channelStatement,
  recordsStatement,
  skippedStatement,
  STEMS_MASTER_NOTE,
  tailStatement,
} from "../../../src/app/screens/SeanceTable/bounceFacts.js";
import { createBounceRun, createStemBounceRun } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import type { BounceProject, BounceRecord, BounceRunDeps, StemBounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import { scanMarkup } from "../a11y/scan.js";

const HOST = "host-record-for-facts-test";
const G1 = "guest-one-record-for-facts-test-aaaa";
const G2 = "guest-two-record-for-facts-test-bbbb";
const guests: GuestEntry[] = [
  { id: G1, title: "Down Home Blues", artist: "Ethel Waters", stems: ["voice"] },
  { id: G2, title: "Stack O Lee", artist: "Some Band", stems: ["band"] },
];
const ids: MixTrackId[] = ["original", "drums", "bank:b1", `guest:${G1}`, `guest:${G2}`];

function bank(): PadBank {
  const b = emptyBank("b1", "Bank A");
  const pads = [...b.pads];
  pads[0] = { slice: { lane: "voice", start: 0.1, end: 0.5, record: G1 }, settings: defaultPadSettings(), label: "voice 1" };
  pads[1] = { slice: { lane: "band", start: 0.1, end: 0.5, record: G2 }, settings: defaultPadSettings(), label: "band 1" };
  return { ...b, pads };
}

function projectWith(mix: DeskMix): BounceProject {
  const row: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  row[0] = { bank: "b1", pad: 0 };
  row[4] = { bank: "b1", pad: 1 };
  const scenes: SceneSlot[] = [{ ...emptyScene("A"), padSteps: row }, ...Array.from({ length: 7 }, () => null)];
  return { scenes, song: [{ sceneIndex: 0, bars: 1 }], tempo: 100, key: null, resolvePatch: () => null, laneRates: new Map(), banks: [bank()], guests, mix, deskIds: ids };
}

const wav = (kind: string) => ({ kind, format: "wav", bytes: 10, url: `/audio/${kind}.wav` });
const hostRecord: BounceRecord = { id: HOST, status: "cleared", title: "Host Song", artist: "Host Band", year: 1925, stems: [wav("voice")] };
const detail = (id: string): RecordDetail => ({ id, title: "x", artist: "y", year: 1925, status: "cleared", stems: [wav("voice")] }) as unknown as RecordDetail;

const baseDeps = (): BounceRunDeps => ({
  fetchFile: async (url) => new Blob([url]),
  decode: async () => ({ numberOfChannels: 1, length: 1, sampleRate: 48000, duration: 1 }) as unknown as AudioBuffer,
  bounce: async (): Promise<BounceResult> => ({ ok: true, wav: new Uint8Array(4), seconds: 1, gainDb: 0 }),
  bounceDeps: {} as BounceRunDeps["bounceDeps"],
  fetchProvenance: async (id) => `Record: ${id}\n`,
  save: () => undefined,
  fetchRecord: async (id) => detail(id),
});

const panned = withStrip(DEFAULT_MIX, `guest:${G1}`, { pan: -40 });
const roomy = withStrip({ ...DEFAULT_MIX, room: "parlour" }, `guest:${G2}`, { send: 50 });
const both = withStrip(roomy, `guest:${G1}`, { pan: -40 });

afterEach(() => setDryStems(false));

describe("bounceFacts", () => {
  it("states mono, and stereo with each cause", () => {
    expect(channelStatement({ channels: 1, cause: null, tailSeconds: 0 })).toBe("Mono");
    expect(channelStatement({ channels: 2, cause: "pan", tailSeconds: 0 })).toBe("Stereo, because the mix uses pan");
    expect(channelStatement({ channels: 2, cause: "room", tailSeconds: 1 })).toBe("Stereo, because the mix uses a room");
    expect(channelStatement({ channels: 2, cause: "pan-and-room", tailSeconds: 1 })).toBe("Stereo, because the mix uses pan and a room");
  });

  it("states the tail to one decimal, and nothing when there is none", () => {
    expect(tailStatement({ channels: 2, cause: "room", tailSeconds: 1.2345 })).toBe("Room tail added: 1.2 seconds");
    expect(tailStatement({ channels: 1, cause: null, tailSeconds: 0 })).toBeNull();
  });

  it("lists the records, or nothing", () => {
    expect(recordsStatement(["A", "B"])).toBe("Records in this bounce: A, B");
    expect(recordsStatement([])).toBeNull();
  });

  it("names each skipped Track with its reason, and ignores Tracks that merely play nothing", () => {
    const t = (name: string, reason?: string) => ({ id: name, name, ...(reason === undefined ? {} : { reason }) }) as never;
    expect(skippedStatement([t("Voice", "muted"), t("Drums", "solo on another strip"), t("Band")])).toBe(
      "Skipped: Voice (muted), Drums (solo on another strip).",
    );
    expect(skippedStatement([t("Band")])).toBeNull();
  });
});

describe("the Bounce run's statements", () => {
  const titleOf = (e: GuestEntry) => guestShortTitle(e.title);

  it("says Mono and lists both records for the default Mix", () => {
    const run = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(DEFAULT_MIX), baseDeps());
    expect(run.describe?.(false)).toEqual(["Mono", `Records in this bounce: ${titleOf(guests[0]!)}, ${titleOf(guests[1]!)}`]);
  });

  it("says Stereo because of pan", () => {
    const run = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(panned), baseDeps());
    expect(run.describe?.(false)?.[0]).toBe("Stereo, because the mix uses pan");
  });

  it("says Stereo because of a room, with the tail", () => {
    const lines = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(roomy), baseDeps()).describe?.(false) ?? [];
    expect(lines[0]).toBe("Stereo, because the mix uses a room");
    expect(lines[1]).toMatch(/^Room tail added: \d+\.\d seconds$/);
  });

  it("says Stereo because of pan and a room", () => {
    const lines = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(both), baseDeps()).describe?.(false) ?? [];
    expect(lines[0]).toBe("Stereo, because the mix uses pan and a room");
  });

  it("drops a record whose strip is muted from the list", () => {
    const mix = withStrip(DEFAULT_MIX, `guest:${G2}`, { mute: true });
    const lines = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(mix), baseDeps()).describe?.(false) ?? [];
    expect(lines).toContain(`Records in this bounce: ${titleOf(guests[0]!)}`);
  });

  it("states the stems choice and the master note, and not the channel count", () => {
    const run = createStemBounceRun(hostRecord, () => projectWith(panned), { ...baseDeps(), stemBounce: vi.fn() });
    expect(run.describe?.(false)?.slice(0, 2)).toEqual(["Stems: mixed", STEMS_MASTER_NOTE]);
    expect(run.describe?.(true)?.slice(0, 2)).toEqual(["Stems: dry", STEMS_MASTER_NOTE]);
    expect(run.describe?.(false)?.join("\n")).not.toContain("Stereo");
  });

  it("after the start, keeps the choice the start read", async () => {
    let dry = true;
    const stemBounce = vi.fn(async (): Promise<StemBounceResult> => ({ ok: true, files: [], skipped: [], leftOut: [], seconds: 1 }));
    const run = createStemBounceRun(hostRecord, () => projectWith(DEFAULT_MIX), { ...baseDeps(), stemBounce }, undefined, () => dry);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    dry = false;
    expect(run.describe?.(false)?.[0]).toBe("Stems: dry");
  });

  it("reports skipped Tracks with their reason after the files are saved", async () => {
    const skipped = [
      { id: "voice", name: "Voice", reason: "muted" },
      { id: "band", name: "Band" },
    ] as unknown as Extract<StemBounceResult, { ok: true }>["skipped"];
    const stemBounce = vi.fn(async (): Promise<StemBounceResult> => ({ ok: true, files: [], skipped, leftOut: [], seconds: 1 }));
    const run = createStemBounceRun(hostRecord, () => projectWith(DEFAULT_MIX), { ...baseDeps(), stemBounce } as StemBounceRunDeps);
    await run.start(new AbortController().signal, () => undefined);
    expect(run.report()).toContain("Skipped: Voice (muted).");
    expect(run.report()).toContain("Skipped as silent: Band.");
  });
});

describe("the Bounce dialog", () => {
  const props = (over: Record<string, unknown> = {}) => ({
    target: "song stems",
    start: () => new Promise<BounceResult>(() => undefined),
    deliver: () => new Promise<never>(() => undefined),
    onClose: () => undefined,
    announce: () => undefined,
    ...over,
  });
  const html = (over: Record<string, unknown> = {}): string => renderToStaticMarkup(createElement(BounceDialog, props(over) as never));

  it("shows the statements and the Dry stems toggle, off by default", () => {
    expect(getDryStems()).toBe(false);
    const out = html({ offerDry: true, describe: (dry: boolean) => [dry ? "Stems: dry" : "Stems: mixed", STEMS_MASTER_NOTE] });
    expect(out).toContain("Dry stems");
    expect(out).toContain('aria-pressed="false"');
    expect(out).toContain("Stems: mixed");
    expect(out).toContain(STEMS_MASTER_NOTE);
    expect(scanMarkup(out)).toEqual([]);
  });

  it("keeps the choice for the visit in memory only", () => {
    setDryStems(true);
    const out = html({ offerDry: true, describe: (dry: boolean) => [dry ? "Stems: dry" : "Stems: mixed"] });
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain("Stems: dry");
  });

  it("offers no toggle for the full Bounce", () => {
    expect(html({ describe: () => ["Mono"] })).not.toContain("Dry stems");
    expect(html({ describe: () => ["Mono"] })).toContain("Mono");
  });

  it("announces the stems choice when the Stem_Bounce starts", () => {
    const mixed = bounceReducer(initialBounceState, { type: "confirm", target: "song stems", stems: "mixed" });
    const dry = bounceReducer(initialBounceState, { type: "confirm", target: "song stems", stems: "dry" });
    expect(mixed.announcement).toContain("Stems: mixed");
    expect(dry.announcement).toContain("Stems: dry");
    expect(mixed.phase).toBe("rendering");
    expect(bounceReducer(initialBounceState, { type: "confirm", target: "song" }).announcement).toBe("Bouncing the song. 0 percent.");
  });
});
