// guest-spirits: a bounce where a guest's provenance cannot be fetched.
// The invariant: the records named in the Provenance_File are exactly the records audible in the delivered files.
import { describe, expect, it, vi } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import type { GuestEntry } from "../../../src/app/audio/guestEntry.js";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import type { PadRef } from "../../../src/app/audio/padStepRow.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import { bounceTracksOf } from "../../../src/app/audio/stemPartition.js";
import type { BounceInput, BounceResult } from "../../../src/app/engine/bounce.js";
import { createBounceRun, createStemBounceRun } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import type { BounceProject, BounceRecord, BounceRunDeps, StemBounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun.js";

const HOST = "host-record-for-guest-bounce";
const G1 = "guest-one-record-for-bounce-test-aaaa";
const G2 = "guest-two-record-for-bounce-test-bbbb";
const CLOSING = "This is our reading of US law, not legal advice.";

const guests: GuestEntry[] = [
  { id: G1, title: "Down Home Blues", artist: "Ethel Waters", stems: ["voice"] },
  { id: G2, title: "Stack O Lee", artist: "Some Band", stems: ["band"] },
];

function bank(): PadBank {
  const b = emptyBank("b1", "Bank A");
  const pads = [...b.pads];
  pads[0] = { slice: { lane: "voice", start: 0.1, end: 0.5, record: G1 }, settings: defaultPadSettings(), label: "voice 1" };
  pads[1] = { slice: { lane: "band", start: 0.1, end: 0.5, record: G2 }, settings: defaultPadSettings(), label: "band 1" };
  return { ...b, pads };
}

function project(): BounceProject {
  const row: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  row[0] = { bank: "b1", pad: 0 };
  row[4] = { bank: "b1", pad: 1 };
  const padSteps = row;
  const scene = { ...emptyScene("A"), padSteps };
  const scenes: SceneSlot[] = [scene, ...Array.from({ length: 7 }, () => null)];
  return {
    scenes,
    song: [{ sceneIndex: 0, bars: 1 }],
    tempo: 100,
    key: null,
    resolvePatch: () => null,
    laneRates: new Map(),
    banks: [bank()],
    guests,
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

const hostRecord: BounceRecord = {
  id: HOST,
  status: "cleared",
  title: "Host Song",
  artist: "Host Band",
  year: 1925,
  stems: [wav("voice")],
};

const text = (id: string, title: string): string => `Title: ${title}\nArtist: x\nRecord: ${id}\n\nPublic domain in the United States as of January 1, 2026. ${CLOSING}\n`;

function deps(opts: { failProvenance?: string[]; failAudio?: string[]; notCleared?: string[] } = {}) {
  const saved: { name: string; text: string }[] = [];
  const fetchedAudio: string[] = [];
  const captured: { input: BounceInput | null } = { input: null };
  const marker = (url: string): AudioBuffer => ({ marker: url, numberOfChannels: 1, length: 1, sampleRate: 48000, duration: 1 }) as unknown as AudioBuffer;
  const base: BounceRunDeps = {
    fetchFile: vi.fn(async (url: string) => {
      fetchedAudio.push(url);
      if (opts.failAudio?.some((id) => url.includes(id)) === true) throw new Error("audio failed");
      return new Blob([url]);
    }),
    decode: async (blob: Blob) => marker(await blob.text()),
    bounce: async (input): Promise<BounceResult> => {
      captured.input = input;
      return { ok: true, wav: new Uint8Array(4), seconds: 1, gainDb: 0 };
    },
    bounceDeps: {} as BounceRunDeps["bounceDeps"],
    fetchProvenance: async (id) => {
      if (opts.failProvenance?.includes(id) === true) throw Object.assign(new Error("gone"), { status: 404 });
      const t = id === HOST ? "Host Song" : id === G1 ? "Down Home Blues" : "Stack O Lee";
      return text(id, t);
    },
    save: async (name, blob) => {
      saved.push({ name, text: blob.type.startsWith("text") ? await blob.text() : "" });
    },
    fetchRecord: async (id) => {
      if (opts.notCleared?.includes(id) === true) return { ...detail(id, "x", "y", []), status: "arriving", freeOn: "2027-01-01" } as RecordDetail;
      return id === G1 ? detail(G1, "Down Home Blues", "Ethel Waters", ["voice"]) : detail(G2, "Stack O Lee", "Some Band", ["band"]);
    },
  };
  return { base, saved, fetchedAudio, captured };
}

const audioKeys = (input: BounceInput | null): string[] => [...(input?.guestStems?.keys() ?? [])].map((k) => k.split("\u0000")[0] as string);

describe("a guest whose provenance fetch rejects", () => {
  it("is absent from the audio, absent from the provenance, and reported as silent (bounce song)", async () => {
    const d = deps({ failProvenance: [G2] });
    const run = createBounceRun(hostRecord, { kind: "song" }, project, d.base);
    const r = await run.start(new AbortController().signal, () => undefined);
    expect(r.ok).toBe(true);
    await run.deliver(new Uint8Array(4));

    // No audio from the failed guest: not fetched as audio, not in the render input, in the unavailable set.
    expect(audioKeys(d.captured.input)).toEqual([G1]);
    expect(d.captured.input?.unavailableGuests?.has(G2)).toBe(true);
    expect(d.fetchedAudio.some((u) => u.includes("band"))).toBe(false);

    // The provenance names the host and G1, never G2, with one closing sentence.
    const prov = d.saved.find((s) => s.name.endsWith(".txt"))?.text ?? "";
    expect(prov).toContain("Title: Host Song");
    expect(prov).toContain("Title: Down Home Blues");
    expect(prov).not.toContain("Stack O Lee");
    expect(prov.split(CLOSING).length - 1).toBe(1);

    // The dialog says what went silent.
    expect(run.report?.().join(" ")).toMatch(/1 pad hit from Stack O Lee was silent because the record is not available/);
  });

  it("the records named in the provenance are exactly the records with audio, for every failure mode", async () => {
    const cases = [
      { failProvenance: [G1] },
      { failProvenance: [G2] },
      { failProvenance: [G1, G2] },
      { failAudio: ["band"] },
      { notCleared: [G1] },
      {},
    ];
    for (const c of cases) {
      const d = deps(c);
      const run = createBounceRun(hostRecord, { kind: "song" }, project, d.base);
      expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
      await run.deliver(new Uint8Array(4));
      const prov = d.saved.find((s) => s.name.endsWith(".txt"))?.text ?? "";
      const named = [G1, G2].filter((id) => prov.includes(`Record: ${id}`));
      expect(named.sort()).toEqual(audioKeys(d.captured.input).sort());
      expect(prov).toContain(`Record: ${HOST}`);
    }
  });

  it("holds for Bounce stems: no audio and no skipped-track sound from the failed guest", async () => {
    const d = deps({ failProvenance: [G2] });
    const seen: { input: BounceInput | null } = { input: null };
    const stemDeps: StemBounceRunDeps = {
      ...d.base,
      stemBounce: async (input) => {
        seen.input = input;
        return { ok: true, files: [], skipped: [], leftOut: [], seconds: 1 };
      },
    };
    const run = createStemBounceRun(hostRecord, project, stemDeps);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    await run.deliver(new Uint8Array(0));
    expect(audioKeys(seen.input)).toEqual([G1]);
    expect(seen.input?.unavailableGuests?.has(G2)).toBe(true);
    const all = d.saved.map((s) => s.text).join("\n");
    expect(all).not.toContain("Stack O Lee");
  });

  it("a host provenance failure ships nothing", async () => {
    const d = deps({ failProvenance: [HOST] });
    const run = createBounceRun(hostRecord, { kind: "song" }, project, d.base);
    const r = await run.start(new AbortController().signal, () => undefined);
    expect(r.ok).toBe(false);
    expect(d.captured.input).toBeNull();
    expect(d.saved).toEqual([]);
  });

  it("a host-only project fetches the provenance once, at delivery, as before", async () => {
    const d = deps();
    const p = (): BounceProject => ({ ...project(), guests: [], banks: [emptyBank("b1", "Bank A")] });
    const spy = vi.spyOn(d.base, "fetchProvenance");
    const run = createBounceRun(hostRecord, { kind: "song" }, p, d.base);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    await run.deliver(new Uint8Array(4));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(d.saved.find((s) => s.name.endsWith(".txt"))?.text).toBe(text(HOST, "Host Song"));
  });
});

describe("guest Bounce_Tracks", () => {
  it("names a bank from its one guest, and skips a bank whose only guest is unavailable", () => {
    const b = bank();
    const g1Bank: PadBank = { ...b, id: "b1", pads: b.pads.map((p) => (p?.slice.record === G1 ? p : null)) };
    const g2Bank: PadBank = { ...b, id: "b2", name: "Bank B", pads: b.pads.map((p) => (p?.slice.record === G2 ? p : null)) };
    const events = [
      { atSeconds: 0, kind: "pad" as const, bankId: "b1", padIndex: 0 },
      { atSeconds: 0.1, kind: "pad" as const, bankId: "b2", padIndex: 1 },
    ];
    const { tracks, skipped } = bounceTracksOf(events, [], [], [], [g1Bank, g2Bank], 0, { guests, unavailable: new Set([G2]) });
    const t1 = tracks.find((t) => t.id === "bank:b1");
    expect(t1?.name).toBe("bank A, guest Down Home Blues");
    expect(t1?.guest).toBe(G1);
    expect(tracks.some((t) => t.id === "bank:b2")).toBe(false);
    expect(skipped.some((t) => t.id === "bank:b2")).toBe(true);
  });
});
