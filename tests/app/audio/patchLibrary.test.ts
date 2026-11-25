import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import {
  deletePatch,
  duplicatePatch,
  editFactory,
  libraryOf,
  mergeImported,
  renamePatch,
  resolvePatch,
  savePatch,
  usageOf,
} from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import type { Patch } from "../../../src/app/audio/patchSchema.js";

const base = FACTORY_PRESETS[0]!;
const mk = (name: string, cutoffHz = 1000): Patch => ({
  name,
  engine: base.patch.engine,
  schemaVersion: 1,
  params: { ...base.patch.params, cutoffHz },
});

function saved(entries: LibraryEntry[], patch: Patch): LibraryEntry[] {
  const r = savePatch(entries, patch);
  if (!r.ok) throw new Error("save refused");
  return r.entries;
}

describe("patch library", () => {
  it("a name clash needs confirmation and replaces only on confirm", () => {
    const one = saved([], mk("Mine", 1000));
    const refused = savePatch(one, mk("Mine", 2000));
    expect(refused).toEqual({ ok: false, reason: "clash", existingId: one[0]!.id });
    expect(one[0]!.patch.params.cutoffHz).toBe(1000);
    const ok = savePatch(one, mk("Mine", 2000), true);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.entries).toHaveLength(1);
      expect(ok.entries[0]!.patch.params.cutoffHz).toBe(2000);
    }
  });

  it("duplicates as '<name> copy' and cuts to 32 characters", () => {
    const one = saved([], mk("Mine"));
    const d = duplicatePatch(one, one[0]!.id);
    expect(d && d.ok && d.entries.map((e) => e.patch.name)).toEqual(["Mine", "Mine copy"]);
    const long = saved([], mk("x".repeat(30)));
    const d2 = duplicatePatch(long, long[0]!.id);
    expect(d2 && d2.ok && d2.entries[1]!.patch.name).toBe("x".repeat(30) + " c");
    // a 32-character name cuts back to itself, so the copy clashes and needs confirmation
    const full = saved([], mk("x".repeat(32)));
    const d3 = duplicatePatch(full, full[0]!.id);
    expect(d3 && !d3.ok && d3.reason).toBe("clash");
  });

  it("editing a Factory_Preset saves a new Patch and leaves the preset unchanged", () => {
    const before = JSON.stringify(libraryOf([]).filter((e) => e.factory));
    const edited = { ...base.patch, params: { ...base.patch.params, cutoffHz: 123 } };
    const r = editFactory([], base.id, edited);
    expect(r && r.ok).toBe(true);
    if (r && r.ok) {
      expect(r.entries).toHaveLength(1);
      expect(r.entries[0]!.factory).toBe(false);
      expect(r.entries[0]!.patch.params.cutoffHz).toBe(123);
      expect(r.entries[0]!.patch.name).not.toBe(base.patch.name);
    }
    expect(JSON.stringify(libraryOf([]).filter((e) => e.factory))).toBe(before);
    expect(base.patch.params.cutoffHz).not.toBe(123);
  });

  it("lists factory presets first and marked", () => {
    const lib = libraryOf(saved([], mk("Mine")));
    expect(lib.slice(0, FACTORY_PRESETS.length).every((e) => e.factory)).toBe(true);
    expect(lib[lib.length - 1]!.factory).toBe(false);
  });

  it("usage lists the Scenes that use a Patch", () => {
    const scenes = [
      { name: "A", parts: [{ patchId: "user-1" }] },
      null,
      { name: "C", parts: [{ patchId: "x" }] },
      { name: "D", parts: [{ patchId: "x" }, { patchId: "user-1" }] },
    ];
    expect(usageOf("user-1", scenes)).toEqual([
      { index: 0, name: "A" },
      { index: 3, name: "D" },
    ]);
    expect(usageOf("none", scenes)).toEqual([]);
  });

  it("deleting a Patch leaves the embedded copy resolvable", () => {
    const one = saved([], mk("Mine"));
    const id = one[0]!.id;
    const embedded = { [id]: one[0]!.patch };
    const del = deletePatch(one, id);
    expect(del.ok).toBe(true);
    const left = del.ok ? del.entries : one;
    expect(resolvePatch(id, left, embedded)).toEqual(one[0]!.patch);
    expect(resolvePatch(id, left, {})).toBeNull();
    expect(deletePatch(one, base.id)).toEqual({ ok: false, reason: "factory" });
    expect(deletePatch(one, "nope")).toEqual({ ok: false, reason: "not-found" });
  });

  it("import renames a clash by ' 2', ' 3' and skips identical Patches", () => {
    const one = saved([], mk("Mine", 1000));
    const r = mergeImported(one, [mk("Mine", 2000), mk("Mine", 3000), mk("Mine", 1000)]);
    expect(r.entries.map((e) => e.patch.name)).toEqual(["Mine", "Mine 2", "Mine 3"]);
    expect(r).toMatchObject({ added: 2, skipped: 1, renamed: 2 });
    expect(new Set(r.entries.map((e) => e.id)).size).toBe(3);
  });

  it("import keeps renamed names within 32 characters", () => {
    const name = "y".repeat(32);
    const one = saved([], mk(name, 1000));
    const r = mergeImported(one, [mk(name, 2000)]);
    expect(r.entries[1]!.patch.name).toBe("y".repeat(30) + " 2");
  });
});

describe("renamePatch", () => {
  it("renames a user patch and leaves the rest alone", () => {
    const two = saved(saved([], mk("One")), mk("Two"));
    const r = renamePatch(two, two[0]!.id, "Uno");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.entries.map((e) => e.patch.name)).toEqual(["Uno", "Two"]);
  });
  it("refuses a name another patch of the same engine already has", () => {
    const two = saved(saved([], mk("One")), mk("Two"));
    expect(renamePatch(two, two[0]!.id, "Two")).toEqual({ ok: false, reason: "clash", existingId: two[1]!.id });
    expect(renamePatch(two, two[0]!.id, base.patch.name)).toEqual({
      ok: false,
      reason: "clash",
      existingId: base.id,
    });
  });
  it("refuses to rename a Factory_Preset", () => {
    expect(renamePatch([], base.id, "Fresh")).toEqual({ ok: false, reason: "factory" });
  });
  it("accepts 32 characters and refuses 33 or none", () => {
    const one = saved([], mk("One"));
    expect(renamePatch(one, one[0]!.id, "z".repeat(32)).ok).toBe(true);
    expect(renamePatch(one, one[0]!.id, "z".repeat(33))).toEqual({ ok: false, reason: "bad-name" });
    expect(renamePatch(one, one[0]!.id, "")).toEqual({ ok: false, reason: "bad-name" });
  });
});
