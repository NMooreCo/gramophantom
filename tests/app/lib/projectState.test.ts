// projectState.ts: the pure Project helpers behind useProject.
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { libraryOf } from "../../../src/app/audio/patchLibrary";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary";
import type { Patch } from "../../../src/app/audio/patchSchema";
import { MAX_TEMPO, MIN_TEMPO } from "../../../src/app/audio/projectSchema";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import { SCENE_SLOTS, emptyScene } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import type { SynthPart } from "../../../src/app/audio/rollNotes";
import { clampTempo, embedUsed, initialProject, resolverFor, restore } from "../../../src/app/lib/projectState";

const FACTORY_ID = (FACTORY_PRESETS[0] as (typeof FACTORY_PRESETS)[number]).id;

function patch(name: string, level = 1): Patch {
  return { name, engine: "theremin", params: { level }, schemaVersion: 1 };
}
function entry(id: string, p: Patch): LibraryEntry {
  return { id, patch: p, factory: false };
}
function part(patchId: string): SynthPart {
  return { patchId, volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes: [] };
}
function withParts(...ids: string[]): ProjectFile {
  const base = initialProject("rec-1", 100);
  const scenes: SceneSlot[] = [...base.scenes];
  scenes[0] = { ...emptyScene("A"), parts: ids.map(part) };
  return { ...base, scenes };
}

describe("clampTempo", () => {
  it("rounds and clamps, and treats non-finite as the minimum", () => {
    expect(clampTempo(100.4)).toBe(100);
    expect(clampTempo(1)).toBe(MIN_TEMPO);
    expect(clampTempo(999)).toBe(MAX_TEMPO);
    expect(clampTempo(Number.NaN)).toBe(MIN_TEMPO);
  });
});

describe("initialProject", () => {
  it("has Scene A empty, seven empty slots, no Song and no Patches", () => {
    const p = initialProject("rec-1", 400);
    expect(p.recordId).toBe("rec-1");
    expect(p.tempo).toBe(MAX_TEMPO);
    expect(p.scenes).toHaveLength(SCENE_SLOTS);
    expect(p.scenes[0]).toEqual(emptyScene("A"));
    expect(p.scenes.slice(1).every((s) => s === null)).toBe(true);
    expect(p.song).toEqual([]);
    expect(p.patches).toEqual([]);
  });
});

describe("embedUsed", () => {
  it("adds a copy of each used non-factory Patch once", () => {
    const lib = [entry("user-1", patch("Moan"))];
    const out = embedUsed(withParts("user-1", "user-1"), lib);
    expect(out.patches).toEqual([{ id: "user-1", patch: patch("Moan") }]);
  });

  it("never embeds a Factory_Preset", () => {
    expect(embedUsed(withParts(FACTORY_ID), []).patches).toEqual([]);
  });

  it("drops embedded copies no part uses", () => {
    const project: ProjectFile = { ...withParts(), patches: [{ id: "user-9", patch: patch("Old") }] };
    expect(embedUsed(project, []).patches).toEqual([]);
  });

  it("keeps the Project's own copy when the library lacks the id, and skips an id nobody has", () => {
    const project: ProjectFile = { ...withParts("user-2", "user-3"), patches: [{ id: "user-2", patch: patch("Kept") }] };
    expect(embedUsed(project, []).patches).toEqual([{ id: "user-2", patch: patch("Kept") }]);
  });
});

describe("resolverFor", () => {
  it("prefers the library, falls back to the embedded copy, else null", () => {
    const project: ProjectFile = {
      ...withParts(),
      patches: [
        { id: "user-1", patch: patch("Embedded") },
        { id: "user-2", patch: patch("Only embedded") },
      ],
    };
    const resolve = resolverFor(project, libraryOf([entry("user-1", patch("Library"))]));
    expect(resolve("user-1")?.name).toBe("Library");
    expect(resolve("user-2")?.name).toBe("Only embedded");
    expect(resolve("user-3")).toBeNull();
    expect(resolve(FACTORY_ID)).not.toBeNull();
  });
});

describe("restore", () => {
  it("adds an embedded Patch the library lacks", () => {
    const loaded: ProjectFile = { ...withParts("user-1"), patches: [{ id: "user-1", patch: patch("Moan") }] };
    const r = restore(loaded, []);
    expect(r.library).toEqual([entry("user-1", patch("Moan"))]);
    expect(r.renamedIds).toEqual({});
    expect(r.project.scenes[0]?.parts[0]?.patchId).toBe("user-1");
  });

  it("gives an added Patch a fresh id and rewrites the parts that used the old one", () => {
    const loaded: ProjectFile = { ...withParts("user-7"), patches: [{ id: "user-7", patch: patch("Moan") }] };
    const r = restore(loaded, []);
    expect(r.renamedIds).toEqual({ "user-7": "user-1" });
    expect(r.project.scenes[0]?.parts[0]?.patchId).toBe("user-1");
    expect(r.project.patches.map((e) => e.id)).toEqual(["user-1"]);
  });

  it("renames a name clash with different settings and points the parts at the copy", () => {
    const lib = [entry("user-1", patch("Moan", 1))];
    const loaded: ProjectFile = { ...withParts("user-1"), patches: [{ id: "user-1", patch: patch("Moan", 2) }] };
    const r = restore(loaded, lib);
    expect(r.library.map((e) => e.patch.name)).toEqual(["Moan", "Moan 2"]);
    expect(r.renamedIds).toEqual({ "user-1": "user-2" });
    const used = r.project.scenes[0]?.parts[0]?.patchId;
    expect(used).toBe("user-2");
    expect(r.project.patches).toEqual([{ id: "user-2", patch: patch("Moan 2", 2) }]);
  });

  it("reuses a library Patch with identical settings under another id", () => {
    const lib = [entry("user-5", patch("Moan"))];
    const loaded: ProjectFile = { ...withParts("user-9"), patches: [{ id: "user-9", patch: patch("Moan") }] };
    const r = restore(loaded, lib);
    expect(r.library).toEqual(lib);
    expect(r.renamedIds).toEqual({ "user-9": "user-5" });
    expect(r.project.scenes[0]?.parts[0]?.patchId).toBe("user-5");
  });

  it("leaves a Project with no embedded Patches alone", () => {
    const loaded = withParts(FACTORY_ID);
    const r = restore(loaded, []);
    expect(r.project.scenes).toBe(loaded.scenes);
    expect(r.library).toEqual([]);
  });
});

