// Feature: mixing-desk, Property 109: The Provenance_File lists exactly the audible guests
// **Validates: Requirements 10.12**
// The expected set is computed here, by hand, from the schedule's Pad hits and the Mix's raw strip values.
// The real path is createBounceRun with fake deps; the Worker re-check (fetchRecord) is the same for every Mix.
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import type { RecordDetail } from "../../src/app/api/index.js";
import type { DeskMix, MixTrackId } from "../../src/app/audio/deskModel.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import type { BounceInput, BounceResult } from "../../src/app/engine/bounce.js";
import { planBounce } from "../../src/app/engine/bounce.js";
import { createBounceRun } from "../../src/app/screens/SeanceTable/bounceRun.js";
import type { BounceProject, BounceRecord, BounceRunDeps } from "../../src/app/screens/SeanceTable/bounceRun.js";
import { deskMixFor, projectV4 } from "./desk-generators.js";

const CLOSING = "This is our reading of US law, not legal advice.";
const wav = (kind: string) => ({ kind, format: "wav", bytes: 10, url: `/audio/${kind}.wav` });
const ALL_KINDS = ["voice", "band", "instrument-piano", "instrument-cornet"];

const deskIdsOf = (p: ProjectFile): MixTrackId[] => [
  "original",
  "drums",
  ...p.banks.map((b): MixTrackId => `bank:${b.id}`),
  ...p.guests.map((g): MixTrackId => `guest:${g.id}`),
];

/** Guest ids with at least one Pad hit in the schedule. */
function hitGuests(p: ProjectFile, events: readonly { kind: string; bankId?: string; padIndex?: number }[]): Set<string> {
  const hit = new Set<string>();
  for (const e of events) {
    if (e.kind !== "pad") continue;
    const rec = p.banks.find((b) => b.id === e.bankId)?.pads[e.padIndex as number]?.slice.record;
    if (rec !== undefined) hit.add(rec);
  }
  return hit;
}

/** A mix from deskMixFor, then guest strips are often forced to mute, solo or -inf (a solo elsewhere silences the rest). */
const guestBiasedMix = (ids: readonly MixTrackId[], guestIds: readonly string[]): fc.Arbitrary<DeskMix> =>
  fc.tuple(deskMixFor(ids), fc.array(fc.constantFrom("mute", "solo", "-inf", "keep"), { minLength: guestIds.length, maxLength: guestIds.length })).map(([m, acts]) => {
    const strips = m.strips.filter((s) => !guestIds.some((g, i) => s.id === `guest:${g}` && acts[i] !== "keep"));
    guestIds.forEach((g, i) => {
      const base = m.strips.find((s) => s.id === `guest:${g}`) ?? { id: `guest:${g}` as MixTrackId, level: 0, mute: false, solo: false, pan: 0, send: 0 };
      if (acts[i] === "keep") return;
      strips.push({ ...base, mute: acts[i] === "mute", solo: acts[i] === "solo", level: acts[i] === "-inf" ? Number.NEGATIVE_INFINITY : base.level } as (typeof strips)[number]);
    });
    strips.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { ...m, strips } as DeskMix;
  });

/** Independent expectation: guests with a Pad hit in the schedule, available, and not silent in the Mix. */
function expectedGuests(p: ProjectFile, mix: DeskMix, ids: readonly MixTrackId[], unavailable: ReadonlySet<string>, events: readonly { kind: string; bankId?: string; padIndex?: number }[]): string[] {
  const raw = (id: MixTrackId) => mix.strips.find((s) => s.id === id) ?? { level: 0, mute: false, solo: false };
  const soloSomewhere = ids.some((id) => raw(id).solo === true);
  const hit = new Set<string>();
  for (const e of events) {
    if (e.kind !== "pad") continue;
    const pad = p.banks.find((b) => b.id === e.bankId)?.pads[e.padIndex as number];
    const rec = pad?.slice.record;
    if (rec !== undefined) hit.add(rec);
  }
  return p.guests
    .map((g) => g.id)
    .filter((id) => {
      if (!hit.has(id) || unavailable.has(id)) return false;
      const s = raw(`guest:${id}`);
      if (s.mute === true || s.level === Number.NEGATIVE_INFINITY) return false;
      if (soloSomewhere && s.solo !== true) return false;
      return true;
    });
}

async function run(p: ProjectFile, mix: DeskMix, unavailable: ReadonlySet<string>) {
  const host: BounceRecord = { id: p.recordId, status: "cleared", title: "Host Song", artist: "Host Band", year: 1925, stems: [wav("voice")] };
  const rechecked: string[] = [];
  const saved: { name: string; text: string }[] = [];
  const captured: { input: BounceInput | null } = { input: null };
  const deps: BounceRunDeps = {
    fetchFile: async (url) => new Blob([url]),
    decode: async (b) => ({ numberOfChannels: 1, length: 1, sampleRate: 48000, duration: 1, marker: await b.text() }) as unknown as AudioBuffer,
    bounce: async (input): Promise<BounceResult> => {
      captured.input = input;
      return { ok: true, wav: new Uint8Array(4), seconds: 1, gainDb: 0 };
    },
    bounceDeps: {} as BounceRunDeps["bounceDeps"],
    fetchProvenance: async (id) => `Title: t\nArtist: a\nRecord: ${id}\n\nPublic domain in the United States as of January 1, 2026. ${CLOSING}\n`,
    save: async (name, blob) => {
      saved.push({ name, text: blob.type.startsWith("text") ? await blob.text() : "" });
    },
    fetchRecord: async (id) => {
      rechecked.push(id);
      const base = { id, title: "T", artist: "A", year: 1925, sleeve: {}, credit: "A", archiveCredit: { text: "UCSB", url: null }, stems: ALL_KINDS.map(wav) };
      return (unavailable.has(id) ? { ...base, status: "arriving", freeOn: "2027-01-01" } : { ...base, status: "cleared" }) as unknown as RecordDetail;
    },
  };
  const project: BounceProject = {
    scenes: p.scenes,
    song: p.song,
    tempo: p.tempo,
    key: null,
    resolvePatch: (id) => p.patches.find((e) => e.id === id)?.patch ?? null,
    laneRates: new Map(),
    banks: p.banks,
    guests: p.guests,
    mix,
    deskIds: deskIdsOf(p),
  };
  const r = createBounceRun(host, { kind: "song" }, () => project, deps);
  expect((await r.start(new AbortController().signal, () => undefined)).ok).toBe(true);
  await r.deliver(new Uint8Array(4));
  const text = saved.find((s) => s.name.endsWith(".txt"))?.text ?? "";
  const listed = [...text.matchAll(/^Record: (.+)$/gm)].map((m) => m[1] as string);
  return { listed, rechecked, input: captured.input as BounceInput };
}

describe("P109: the Provenance_File lists exactly the audible guests", () => {
  it("lists the Host_Record first, then the independently computed guest set, each once; re-checks are the same for every Mix", async () => {
    const counts = { runs: 0, listed: 0, silent: 0, unavail: 0 };
    await fc.assert(
      fc.asyncProperty(
        projectV4().filter((p) => p.guests.length > 0),
        fc.nat(),
        async (p, seed) => {
          const ids = deskIdsOf(p);
          const unavailable = new Set(p.guests.map((g) => g.id).filter((_, i) => ((seed >> i) & 1) === 1));
          const mixes = fc.sample(guestBiasedMix(ids, p.guests.map((g) => g.id)), { numRuns: 3, seed });
          const all: DeskMix[] = [p.mix as DeskMix, ...mixes];
          let firstRechecks: string[] | null = null;
          let listedSeen = false;
          let silentSeen = false;
          let unavailSeen = false;
          for (const mix of all) {
            const out = await run(p, mix, unavailable);
            const events = planBounce(out.input).schedule.events;
            const expected = expectedGuests(p, mix, ids, unavailable, events);
            const hit = hitGuests(p, events);
            if (expected.length > 0) listedSeen = true;
            if ([...hit].some((g) => !unavailable.has(g) && !expected.includes(g))) silentSeen = true;
            if ([...hit].some((g) => unavailable.has(g))) unavailSeen = true;
            expect(out.listed[0]).toBe(p.recordId);
            expect(out.listed.slice(1).sort()).toEqual([...expected].sort());
            expect(new Set(out.listed).size).toBe(out.listed.length);
            const re = [...out.rechecked].sort();
            firstRechecks ??= re;
            expect(re).toEqual(firstRechecks);
          }
          counts.listed += listedSeen ? 1 : 0;
          counts.silent += silentSeen ? 1 : 0;
          counts.unavail += unavailSeen ? 1 : 0;
          counts.runs += 1;
        },
      ),
      { numRuns: 100 },
    );
    process.stderr.write("P109 coverage " + JSON.stringify(counts) + "\n");
    expect(counts.listed).toBeGreaterThanOrEqual(counts.runs * 0.1);
    expect(counts.silent).toBeGreaterThanOrEqual(counts.runs * 0.1);
    expect(counts.unavail).toBeGreaterThanOrEqual(counts.runs * 0.1);
  }, 240_000);
});
