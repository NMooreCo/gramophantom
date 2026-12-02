import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { PROJECT_FORMAT } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import { emptyBank, setPadSlice } from "../../src/app/audio/padBank.js";
import {
  canonicalizeSharedProject,
  isLaneKindShape,
  isPatchIdShape,
} from "../../src/app/audio/sharedProject.js";
import type { IdentifierField } from "../../src/app/audio/sharedProject.js";

// Feature: song-sharing, Property 7: Identifier_Fields outside their Identifier_Shape are refused and store
// nothing (the refusal names no value); in-shape values pass through unchanged.
// **Validates: Requirements 4.2, 4.4, 4.5, 11.5**

const noGuests = () => null;
const lane = { mute: false, solo: false, locked: false };
const FACTORY_IDS = FACTORY_PRESETS.map((f) => f.id);

function base(): ProjectFile {
  return {
    format: PROJECT_FORMAT,
    schemaVersion: 5,
    recordId: "rec-1",
    tempo: 100,
    banks: [emptyBank("b1", "Bank A")],
    scenes: [emptyScene("A"), null, null, null, null, null, null, null],
    song: [{ sceneIndex: 0, bars: 4 }],
    patches: [],
    guests: [],
    mix: DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  };
}

const part = (patchId: string) => ({
  patchId,
  volume: 80,
  mute: false,
  snapMode: "chromatic" as const,
  bars: 1 as const,
  notes: [],
});
const firstScene = (p: ProjectFile, scene: ProjectFile["scenes"][number]): ProjectFile => ({
  ...p,
  scenes: [scene, ...p.scenes.slice(1)],
});

// One builder per Identifier_Field site; each puts `v` in exactly that place.
const SITES: ReadonlyArray<{ name: string; field: IdentifierField; kind: "patch" | "lane"; build: (v: string) => ProjectFile }> = [
  {
    name: "patches[].id",
    field: "patch-id",
    kind: "patch",
    build: (v) => ({ ...base(), patches: [{ id: v, patch: structuredClone(FACTORY_PRESETS[0]!.patch) }] }),
  },
  {
    name: "scenes[].parts[].patchId",
    field: "patch-id",
    kind: "patch",
    build: (v) => firstScene(base(), { ...emptyScene("A"), parts: [part(v)] }),
  },
  {
    name: "scenes[].lanes key",
    field: "lane-key",
    kind: "lane",
    build: (v) => firstScene(base(), { ...emptyScene("A"), lanes: { [v]: lane } }),
  },
  {
    name: "scenes[].phrase.kind",
    field: "phrase-kind",
    kind: "lane",
    build: (v) => firstScene(base(), { ...emptyScene("A"), phrase: { kind: v, start: 0, end: 1 } }),
  },
  {
    name: "banks[].pads[].slice.lane",
    field: "slice-lane",
    kind: "lane",
    build: (v) => ({ ...base(), banks: [setPadSlice(emptyBank("b1", "Bank A"), 0, { lane: v, start: 0, end: 1 })] }),
  },
];

const instrumentName = fc
  .array(fc.stringMatching(/^[a-z0-9]{1,8}$/), { minLength: 1, maxLength: 4 })
  .map((g) => g.join("-"))
  .filter((n) => n.length <= 40);

const inShapeLane = fc.oneof(
  fc.constantFrom("original", "voice", "band"),
  instrumentName.map((n) => `instrument-${n}`),
);
const inShapePatch = fc.oneof(
  fc.constantFrom(...FACTORY_IDS),
  fc.integer({ min: 1, max: 1_000_000 }).map((n) => `user-${n}`),
);

const nearMissLane = fc.constantFrom(
  "",
  "Voice",
  "BAND",
  "instrument-",
  "instrument--a",
  "instrument-a-",
  "instrument-A",
  "instrument-" + "a".repeat(41),
  "instrument-a b",
  "original ",
);
const nearMissPatch = fc.constantFrom("", "user-", "user-0", "user-01", "user--1", "User-1", "user-1x", "user-1 ");

const badLane = fc.oneof(
  fc.string({ maxLength: 80 }).filter((s) => !isLaneKindShape(s)),
  nearMissLane,
);
const badPatch = fc.oneof(
  fc.string({ maxLength: 80 }).filter((s) => !isPatchIdShape(s)),
  nearMissPatch,
);

describe("P121 Identifier_Fields: out-of-shape refused, in-shape unchanged", () => {
  it("near-miss values really are out of shape", () => {
    fc.assert(
      fc.property(nearMissLane, nearMissPatch, (l, p) => {
        expect(isLaneKindShape(l)).toBe(false);
        expect(isPatchIdShape(p)).toBe(false);
      }),
    );
  });

  for (const site of SITES) {
    it(`refuses an out-of-shape ${site.name}, naming the field kind and no value`, () => {
      fc.assert(
        fc.property(site.kind === "patch" ? badPatch : badLane, (value) => {
          const result = canonicalizeSharedProject(site.build(value), noGuests);
          expect(result.ok).toBe(false);
          if (result.ok) return;
          expect(result.field).toBe(site.field);
          // Nothing but the field kind is reported: no project, no value.
          expect(Object.keys(result).sort()).toEqual(["field", "ok"]);
          if (value.length >= 6) expect(JSON.stringify(result)).not.toContain(value);
        }),
        { numRuns: 100 },
      );
    });

    it(`accepts an in-shape ${site.name} and leaves it unchanged`, () => {
      fc.assert(
        fc.property(site.kind === "patch" ? inShapePatch : inShapeLane, (value) => {
          // A part's patchId must resolve in the real flow, so give that site a matching embedded patch.
          const input =
            site.name === "scenes[].parts[].patchId" && !FACTORY_IDS.includes(value)
              ? {
                  ...site.build(value),
                  patches: [{ id: value, patch: structuredClone(FACTORY_PRESETS[0]!.patch) }],
                }
              : site.build(value);
          const result = canonicalizeSharedProject(input, noGuests);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          const out = result.project;
          switch (site.name) {
            case "patches[].id":
              expect(out.patches.map((p) => p.id)).toEqual([value]);
              break;
            case "scenes[].parts[].patchId":
              expect(out.scenes[0]!.parts.map((x) => x.patchId)).toEqual([value]);
              break;
            case "scenes[].lanes key":
              expect(Object.keys(out.scenes[0]!.lanes)).toEqual([value]);
              break;
            case "scenes[].phrase.kind":
              expect(out.scenes[0]!.phrase?.kind).toBe(value);
              break;
            default:
              expect(out.banks[0]!.pads[0]!.slice.lane).toBe(value);
          }
        }),
        { numRuns: 100 },
      );
    });
  }

  it("refuses when one bad field sits among good ones", () => {
    fc.assert(
      fc.property(inShapeLane, badLane, (good, bad) => {
        const p = firstScene(base(), {
          ...emptyScene("A"),
          lanes: { [good]: lane },
          phrase: { kind: bad, start: 0, end: 1 },
        });
        const result = canonicalizeSharedProject(p, noGuests);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.field).toBe("phrase-kind");
      }),
    );
  });
});
