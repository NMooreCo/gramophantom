// mixing-desk R10: the Provenance_File lists the Host_Record first and a Guest_Record only when one of its
// Pad hits is audible after the Mix's Silent_Strips. Rights checks are the same for every Mix.
import { describe, expect, it, vi } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import type { GuestEntry } from "../../../src/app/audio/guestEntry.js";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import type { PadRef } from "../../../src/app/audio/padStepRow.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { BounceInput, BounceResult } from "../../../src/app/engine/bounce.js";
import { createBounceRun, createStemBounceRun, silentRecords } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import type { BounceProject, BounceRecord, BounceRunDeps, StemBounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun.js";

const HOST = "host-record-for-desk-test";
const G1 = "guest-one-record-for-desk-test-aaaa";
const G2 = "guest-two-record-for-desk-test-bbbb";
const CLOSING = "This is our reading of US law, not legal advice.";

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

function projectWith(mix: DeskMix | undefined): BounceProject {
  const row: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  row[0] = { bank: "b1", pad: 0 };
  row[4] = { bank: "b1", pad: 1 };
  const scenes: SceneSlot[] = [{ ...emptyScene("A"), padSteps: row }, ...Array.from({ length: 7 }, () => null)];
  return {
    scenes,
    song: [{ sceneIndex: 0, bars: 1 }],
    tempo: 100,
    key: null,
    resolvePatch: () => null,
    laneRates: new Map(),
    banks: [bank()],
    guests,
    ...(mix === undefined ? {} : { mix, deskIds: ids }),
  };
}

const wav = (kind: string) => ({ kind, format: "wav", bytes: 10, url: `/audio/${kind}.wav` });
const detail = (id: string, title: string, artist: string, kinds: string[]): RecordDetail =>
  ({
    id,
    title,
    artist,
    year: 1925,
    style: "blues",
    status: "cleared",
    sleeve: { title, performers: artist, personnel: [], year: 1925, label: null, catalogNumber: null, recorded: null, crate: "blues" },
    credit: artist,
    archiveCredit: { text: "UCSB", url: null },
    stems: kinds.map(wav),
  }) as RecordDetail;

const hostRecord: BounceRecord = { id: HOST, status: "cleared", title: "Host Song", artist: "Host Band", year: 1925, stems: [wav("voice")] };

const text = (id: string, title: string): string => `Title: ${title}\nArtist: x\nRecord: ${id}\n\nPublic domain in the United States as of January 1, 2026. ${CLOSING}\n`;

function deps(opts: { notCleared?: string[]; onBounce?: () => void } = {}) {
  const saved: { name: string; text: string }[] = [];
  const fetchedAudio: string[] = [];
  const rechecked: string[] = [];
  const captured: { input: BounceInput | null } = { input: null };
  const marker = (url: string): AudioBuffer => ({ marker: url, numberOfChannels: 1, length: 1, sampleRate: 48000, duration: 1 }) as unknown as AudioBuffer;
  const base: BounceRunDeps = {
    fetchFile: vi.fn(async (url: string) => {
      fetchedAudio.push(url);
      return new Blob([url]);
    }),
    decode: async (blob: Blob) => marker(await blob.text()),
    bounce: async (input): Promise<BounceResult> => {
      captured.input = input;
      opts.onBounce?.();
      return { ok: true, wav: new Uint8Array(4), seconds: 1, gainDb: 0 };
    },
    bounceDeps: {} as BounceRunDeps["bounceDeps"],
    fetchProvenance: async (id) => text(id, id === HOST ? "Host Song" : id === G1 ? "Down Home Blues" : "Stack O Lee"),
    save: async (name, blob) => {
      saved.push({ name, text: blob.type.startsWith("text") ? await blob.text() : "" });
    },
    fetchRecord: async (id) => {
      rechecked.push(id);
      if (opts.notCleared?.includes(id) === true) return { ...detail(id, "x", "y", []), status: "arriving", freeOn: "2027-01-01" } as RecordDetail;
      return id === G1 ? detail(G1, "Down Home Blues", "Ethel Waters", ["voice"]) : detail(G2, "Stack O Lee", "Some Band", ["band"]);
    },
  };
  return { base, saved, fetchedAudio, rechecked, captured };
}

async function provenanceOf(mix: DeskMix | undefined, o: Parameters<typeof deps>[0] = {}) {
  const d = deps(o);
  const run = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(mix), d.base);
  expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
  await run.deliver(new Uint8Array(4));
  return { d, prov: d.saved.find((s) => s.name.endsWith(".txt"))?.text ?? "" };
}

describe("Provenance_File and the Mix (R10)", () => {
  it("does not list a muted guest, still re-checks it, and fetches none of its audio", async () => {
    const { d, prov } = await provenanceOf(withStrip(DEFAULT_MIX, `guest:${G2}`, { mute: true }));
    expect(prov).toContain(`Record: ${G1}`);
    expect(prov).not.toContain(G2);
    expect(prov).not.toContain("Stack O Lee");
    expect(d.rechecked.sort()).toEqual([G1, G2].sort());
    expect(d.fetchedAudio.some((u) => u.includes("band"))).toBe(false);
    expect(d.captured.input?.desk?.ids).toEqual(ids);
  });

  it("lists a guest at -40 dB", async () => {
    const { prov } = await provenanceOf(withStrip(DEFAULT_MIX, `guest:${G2}`, { level: -40 }));
    expect(prov).toContain(`Record: ${G1}`);
    expect(prov).toContain(`Record: ${G2}`);
  });

  it("lists the Host_Record first even when every host strip is silent", async () => {
    let mix = DEFAULT_MIX;
    for (const id of ["original", "drums", "bank:b1"] as const) mix = withStrip(mix, id, { mute: true });
    const { prov } = await provenanceOf(mix);
    expect(prov).toContain("the host record first");
    const at = (s: string): number => prov.indexOf(`Record: ${s}`);
    expect(at(HOST)).toBeGreaterThanOrEqual(0);
    expect(at(HOST)).toBeLessThan(at(G1));
    expect(at(G1)).toBeLessThan(at(G2));
  });

  it("never lists an Unavailable_Guest, whatever its strip says", async () => {
    const { prov, d } = await provenanceOf(withStrip(DEFAULT_MIX, `guest:${G2}`, { level: 6 }), { notCleared: [G2] });
    expect(prov).not.toContain(G2);
    expect(prov).toContain(`Record: ${G1}`);
    expect(d.captured.input?.unavailableGuests?.has(G2)).toBe(true);
  });

  it("lists the same records as the default path when no Mix is given", async () => {
    const withMix = (await provenanceOf(DEFAULT_MIX)).prov;
    const without = (await provenanceOf(undefined)).prov;
    expect(withMix).toBe(without);
  });

  it("reads the Mix once, at the start", async () => {
    const original = withStrip(DEFAULT_MIX, `guest:${G1}`, { level: -10 });
    let current: DeskMix = original;
    const d = deps({ onBounce: () => (current = withStrip(DEFAULT_MIX, `guest:${G2}`, { mute: true })) });
    const run = createBounceRun(hostRecord, { kind: "song" }, () => projectWith(current), d.base);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    await run.deliver(new Uint8Array(4));
    expect(d.captured.input?.desk?.mix).toBe(original);
    const prov = d.saved.find((s) => s.name.endsWith(".txt"))?.text ?? "";
    expect(prov).toContain(`Record: ${G2}`);
  });

  it("silentRecords names only guest strips that are silent", () => {
    const mix = withStrip(withStrip(DEFAULT_MIX, `guest:${G1}`, { mute: true }), "drums", { mute: true });
    expect([...silentRecords(projectWith(mix))]).toEqual([G1]);
    expect(silentRecords(projectWith(undefined)).size).toBe(0);
  });
});

describe("Stem_Bounce run and the desk input", () => {
  it("puts the Mix and the dry flag in BounceInput.desk, reading getDry at the start", async () => {
    const d = deps();
    const seen: { input: BounceInput | null } = { input: null };
    const stemDeps: StemBounceRunDeps = {
      ...d.base,
      stemBounce: async (input) => {
        seen.input = input;
        return { ok: true, files: [], skipped: [], leftOut: [], seconds: 1 };
      },
    };
    const mix = withStrip(DEFAULT_MIX, `guest:${G2}`, { mute: true });
    let dry = true;
    const run = createStemBounceRun(hostRecord, () => projectWith(mix), stemDeps, undefined, () => dry);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    dry = false;
    expect(seen.input?.desk).toEqual({ mix, ids, dry: true });
    await run.deliver(new Uint8Array(0));
    expect(d.saved.map((s) => s.text).join("\n")).not.toContain("Stack O Lee");
  });
});
