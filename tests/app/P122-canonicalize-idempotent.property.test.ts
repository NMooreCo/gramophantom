// Feature: song-sharing, Property 8: Neutral_Default computation is idempotent
// **Validates: Requirements 4.11**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { emptyBank, setPadSlice } from "../../src/app/audio/padBank.js";
import { PROJECT_FORMAT } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { canonicalizeSharedProject } from "../../src/app/audio/sharedProject.js";
import type { GuestCatalogLookup } from "../../src/app/audio/sharedProject.js";

const text = fc.string({ maxLength: 30 });
const laneKind = fc.constantFrom("original", "voice", "band", "instrument-piano", "instrument-bass-saxophone");

const fcBank = (i: number) =>
  fc
    .tuple(
      text,
      fc.array(
        fc.record({
          index: fc.integer({ min: 0, max: 15 }),
          lane: laneKind,
          start: fc.double({ min: 0, max: 30, noNaN: true }),
          label: text,
        }),
        { maxLength: 6 },
      ),
    )
    .map(([name, pads]) => {
      let bank = emptyBank(`b${i}`, name);
      for (const p of pads) bank = setPadSlice(bank, p.index, { lane: p.lane, start: p.start, end: p.start + 1 });
      // Whatever label a pad held beforehand must not matter.
      const labels = pads.map((p) => p.label);
      return { ...bank, name, pads: bank.pads.map((pad, k) => (pad === null ? null : { ...pad, label: labels[k % Math.max(1, labels.length)] ?? "" })) };
    });

const fcPatch = (i: number) =>
  fc.tuple(fc.constantFrom(...FACTORY_PRESETS), text).map(([f, name]) => ({
    id: `user-${i + 1}`,
    patch: { ...structuredClone(f.patch), name },
  }));

const fcProject: fc.Arbitrary<ProjectFile> = fc
  .record({
    sceneNames: fc.array(fc.option(text, { nil: null }), { minLength: 8, maxLength: 8 }),
    banks: fc.integer({ min: 1, max: 4 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => fcBank(i)))),
    patches: fc.integer({ min: 0, max: 5 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => fcPatch(i)))),
    guests: fc.array(fc.record({ id: fc.constantFrom("g-1", "g-2", "g-3", "g-4"), title: text, artist: text, stems: fc.constant(["voice"]) }), {
      maxLength: 3,
    }),
  })
  .map(({ sceneNames, banks, patches, guests }) => ({
    format: PROJECT_FORMAT,
    schemaVersion: 5,
    recordId: "rec-1",
    tempo: 100,
    banks,
    scenes: sceneNames.map((n) => (n === null ? null : emptyScene(n))),
    song: [{ sceneIndex: 0, bars: 4 }],
    patches,
    guests,
    mix: DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  })) as fc.Arbitrary<ProjectFile>;

/** A catalog answering for some Guest_Entry ids and null for the rest. */
const fcCatalog: fc.Arbitrary<GuestCatalogLookup> = fc
  .dictionary(fc.constantFrom("g-1", "g-2", "g-3", "g-4"), fc.record({ title: text, artist: text }))
  .map((m) => (id) => m[id] ?? null);

const none: GuestCatalogLookup = () => null;

function canon(p: ProjectFile, cat: GuestCatalogLookup): ProjectFile {
  const r = canonicalizeSharedProject(p, cat);
  if (!r.ok) throw new Error(`refused: ${r.field}`);
  return r.project;
}

describe("P122 canonicalize is idempotent", () => {
  it("canonicalizing twice with one lookup equals once", () => {
    fc.assert(
      fc.property(fcProject, fcCatalog, (p, cat) => {
        const once = canon(p, cat);
        expect(canon(once, cat)).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });

  it("the App's null-lookup pass followed by the Worker's catalog pass equals the catalog pass alone", () => {
    fc.assert(
      fc.property(fcProject, fcCatalog, (p, cat) => {
        expect(canon(canon(p, none), cat)).toEqual(canon(p, cat));
      }),
      { numRuns: 200 },
    );
  });

  it("the null-lookup pass is itself idempotent", () => {
    fc.assert(
      fc.property(fcProject, (p) => {
        const once = canon(p, none);
        expect(canon(once, none)).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });
});
