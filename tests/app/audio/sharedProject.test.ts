import { createHash } from "node:crypto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseStemKind } from "../../../src/catalog/types.js";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { nextUserId } from "../../../src/app/audio/patchLibrary.js";
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import { PROJECT_FORMAT } from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { emptyBank, setPadSlice } from "../../../src/app/audio/padBank.js";
import { lanesOf } from "../../../src/app/lib/seance.js";
import {
  SONG_ID_PATTERN,
  checkIdentifiers,
  isLaneKindShape,
  isPatchIdShape,
  songId,
  canonicalizeSharedProject,
} from "../../../src/app/audio/sharedProject.js";
import type { GuestCatalogLookup } from "../../../src/app/audio/sharedProject.js";
import { ENGINE_NAMES } from "../../../src/app/audio/mutatePatch.js";

const FACTORY_ID = FACTORY_PRESETS[0]!.id;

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

const lane = { mute: false, solo: false, locked: false };

function withPatch(id: string): ProjectFile {
  const p = base();
  return { ...p, patches: [{ id, patch: structuredClone(FACTORY_PRESETS[0]!.patch) }] };
}
function withPart(patchId: string): ProjectFile {
  const p = base();
  return { ...p, scenes: [{ ...emptyScene("A"), parts: [part(patchId)] }, ...p.scenes.slice(1)] };
}
function withLaneKey(key: string): ProjectFile {
  const p = base();
  return { ...p, scenes: [{ ...emptyScene("A"), lanes: { [key]: lane } }, ...p.scenes.slice(1)] };
}
function withPhrase(kind: string): ProjectFile {
  const p = base();
  return { ...p, scenes: [{ ...emptyScene("A"), phrase: { kind, start: 0, end: 1 } }, ...p.scenes.slice(1)] };
}
function withSliceLane(laneKind: string): ProjectFile {
  const p = base();
  const bank = setPadSlice(emptyBank("b1", "Bank A"), 0, { lane: laneKind, start: 0, end: 1 });
  return { ...p, banks: [bank] };
}

describe("Identifier_Shape check", () => {
  it("accepts a project whose identifiers are in shape", () => {
    expect(checkIdentifiers(base())).toBeNull();
    expect(checkIdentifiers(withPatch("user-12"))).toBeNull();
    expect(checkIdentifiers(withPart(FACTORY_ID))).toBeNull();
    expect(checkIdentifiers(withLaneKey("instrument-bass-saxophone"))).toBeNull();
    expect(checkIdentifiers(withPhrase("voice"))).toBeNull();
    expect(checkIdentifiers(withSliceLane("original"))).toBeNull();
  });

  it("refuses an out-of-shape embedded patch id", () => {
    expect(checkIdentifiers(withPatch("mine"))).toEqual({ ok: false, field: "patch-id" });
    expect(checkIdentifiers(withPatch("user-0"))).toEqual({ ok: false, field: "patch-id" });
    expect(checkIdentifiers(withPatch("user-01"))).toEqual({ ok: false, field: "patch-id" });
  });

  it("refuses an out-of-shape synth part patch id", () => {
    expect(checkIdentifiers(withPart("hello there friend"))).toEqual({ ok: false, field: "patch-id" });
  });

  it("refuses an out-of-shape scene lane key", () => {
    expect(checkIdentifiers(withLaneKey("reference"))).toEqual({ ok: false, field: "lane-key" });
    expect(checkIdentifiers(withLaneKey("clean"))).toEqual({ ok: false, field: "lane-key" });
  });

  it("refuses an out-of-shape phrase kind", () => {
    expect(checkIdentifiers(withPhrase("my lovely lane"))).toEqual({ ok: false, field: "phrase-kind" });
  });

  it("refuses an out-of-shape pad slice lane", () => {
    expect(checkIdentifiers(withSliceLane("Instrument-Piano"))).toEqual({ ok: false, field: "slice-lane" });
    expect(checkIdentifiers(withSliceLane("instrument-" + "a".repeat(41)))).toEqual({ ok: false, field: "slice-lane" });
  });

  it("names the field and never the value", () => {
    const secret = "zzqq secret prose";
    for (const p of [withPatch(secret), withPart(secret), withLaneKey(secret), withPhrase(secret), withSliceLane(secret)]) {
      const r = checkIdentifiers(p);
      expect(r).not.toBeNull();
      expect(JSON.stringify(r)).not.toContain("secret");
      expect(Object.keys(r!).sort()).toEqual(["field", "ok"]);
    }
  });
});

describe("Identifier_Shapes match what the App generates", () => {
  it("accepts every factory preset id", () => {
    for (const f of FACTORY_PRESETS) expect(isPatchIdShape(f.id)).toBe(true);
  });

  it("accepts every id nextUserId produces", () => {
    const used: string[] = [];
    for (let i = 0; i < 150; i++) {
      const id = nextUserId(used);
      expect(isPatchIdShape(id)).toBe(true);
      used.push(id);
    }
    expect(isPatchIdShape("user-")).toBe(false);
    expect(isPatchIdShape("user-1a")).toBe(false);
  });

  it("accepts every lane kind lanesOf produces from catalog stem kinds", () => {
    const stems = ["voice", "band", "instrument-piano", "instrument-bass-saxophone", "instrument-a1-b2"].map((kind) => ({
      kind,
      format: "wav",
      url: `/audio/r/${kind}`,
      bytes: 1,
    }));
    const lanes = lanesOf({ id: "r", stems, withheld: [{ kind: "instrument-tuba" }] } as never);
    expect(lanes.length).toBeGreaterThan(5);
    for (const l of lanes) expect(isLaneKindShape(l.kind)).toBe(true);
  });

  it("agrees with parseStemKind on lane kinds (except clean and dust, which are never lanes)", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^(instrument-)?[a-z0-9-]{0,45}$/), (s) => {
        const parsed = parseStemKind(s);
        const expected = parsed !== null && parsed !== "clean" && parsed !== "dust";
        expect(isLaneKindShape(s)).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });

  it("bounds the instrument name at 40 characters", () => {
    expect(isLaneKindShape("instrument-" + "a".repeat(40))).toBe(true);
    expect(isLaneKindShape("instrument-" + "a".repeat(41))).toBe(false);
    expect(isLaneKindShape("instrument-")).toBe(false);
  });
});

describe("songId", () => {
  it("is the first 16 base64url characters of the SHA-256", async () => {
    expect(await songId("")).toBe("47DEQpj8HBSa-_TI");
    expect(await songId("abc")).toBe("ungWv48Bz-pBQUDe");
  });

  it("matches Node's SHA-256 for any text, including non-ASCII", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: "binary", maxLength: 300 }), async (s) => {
        const want = createHash("sha256").update(s, "utf8").digest("base64url").slice(0, 16);
        const id = await songId(s);
        expect(id).toBe(want);
        expect(SONG_ID_PATTERN.test(id)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("differs for different texts", async () => {
    expect(await songId("a")).not.toBe(await songId("b"));
  });
});

describe("SONG_ID_PATTERN", () => {
  it("allows 16 URL-safe characters only", () => {
    expect(SONG_ID_PATTERN.test("AZaz09-_AZaz09-_")).toBe(true);
    expect(SONG_ID_PATTERN.test("AZaz09-_AZaz09-")).toBe(false);
    expect(SONG_ID_PATTERN.test("AZaz09-_AZaz09-+")).toBe(false);
  });
});

describe("canonicalizeSharedProject", () => {
  const none: GuestCatalogLookup = () => null;
  const ok = (p: ProjectFile, cat: GuestCatalogLookup = none) => {
    const r = canonicalizeSharedProject(p, cat);
    if (!r.ok) throw new Error("refused");
    return r.project;
  };

  it("sets a Patch name to engine name and per-engine ordinal", () => {
    const f = FACTORY_PRESETS[0]!.patch;
    const p = {
      ...base(),
      patches: [
        { id: "user-1", patch: { ...structuredClone(f), name: "secret one" } },
        { id: "user-2", patch: { ...structuredClone(f), name: "secret two" } },
      ],
    };
    const out = ok(p);
    expect(out.patches[0]!.patch.name).toBe(`${ENGINE_NAMES[f.engine]} 1`);
    expect(out.patches[1]!.patch.name).toBe(`${ENGINE_NAMES[f.engine]} 2`);
    expect(out.patches.map((e) => e.id)).toEqual(["user-1", "user-2"]);
  });

  it("sets a free-text Scene name to its letter and keeps a fixed form name (song-timing R2.10)", () => {
    const p = base();
    const scenes = [emptyScene("My ex"), emptyScene("Verse"), ...p.scenes.slice(2)];
    const out = ok({ ...p, scenes });
    expect(out.scenes[0]!.name).toBe("A");
    expect(out.scenes[1]!.name).toBe("Verse");
    expect(out.scenes[2]).toBeNull();
  });

  it("sets a Pad_Bank name to Bank <letter> and a filled Pad label to its slice label", () => {
    const b1 = setPadSlice(emptyBank("b1", "my bank"), 0, { lane: "instrument-piano", start: 1.5, end: 2 });
    const out = ok({ ...base(), banks: [b1, emptyBank("b2", "other")] });
    expect(out.banks.map((b) => b.name)).toEqual(["Bank A", "Bank B"]);
    expect(out.banks[0]!.pads[0]!.label).toBe("piano 1.50 s");
    expect(out.banks[0]!.pads[1]).toBeNull();
  });

  it("takes a Guest_Entry's title and artist from the catalog, and keeps them when it answers null", () => {
    const guests = [{ id: "g-1", title: "typed", artist: "typed too", stems: ["voice"] }];
    const p = { ...base(), guests };
    expect(ok(p, (id) => (id === "g-1" ? { title: "Real", artist: "Someone" } : null)).guests[0]).toEqual({
      id: "g-1",
      title: "Real",
      artist: "Someone",
      stems: ["voice"],
    });
    expect(ok(p).guests).toEqual(guests);
  });

  it("changes no field except through its default", () => {
    const p = base();
    const out = ok({ ...p, scenes: [emptyScene("x"), ...p.scenes.slice(1)], banks: [emptyBank("b1", "y")] });
    expect(out).toEqual(base());
  });

  it("refuses an out-of-shape identifier before anything else", () => {
    expect(canonicalizeSharedProject(withPatch("mine"), none)).toEqual({ ok: false, field: "patch-id" });
  });

  it("is idempotent", () => {
    const f = FACTORY_PRESETS[0]!.patch;
    const bank = setPadSlice(emptyBank("b1", "q"), 3, { lane: "voice", start: 0, end: 1 });
    const p: ProjectFile = {
      ...base(),
      banks: [bank],
      patches: [{ id: "user-1", patch: { ...structuredClone(f), name: "zzz" } }],
      scenes: [emptyScene("hi"), ...base().scenes.slice(1)],
    };
    const once = ok(p);
    expect(ok(once)).toEqual(once);
  });
});
