import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  PATCH_FILE_FORMAT,
  PATCH_FILE_MAX_BYTES,
  exportPatchFile,
  validatePatchFile,
} from "../../../src/app/audio/patchSchema.js";
import type { Patch } from "../../../src/app/audio/patchSchema.js";
import { mergeImported } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { patch } from "../generators.js";

/** Three different Patches that share an engine and a name. */
function clashing(): Patch[] {
  const out: Patch[] = [];
  const seen = new Set<string>();
  for (const p of fc.sample(patch("sampler"), { seed: 7, numRuns: 50 })) {
    const key = JSON.stringify(p.params);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...p, name: "Ghost" });
    if (out.length === 3) break;
  }
  return out;
}

const good = (): Patch => fc.sample(patch(), { seed: 3, numRuns: 1 })[0]!;

describe("patch file refusals (R7.8, R7.10)", () => {
  const valid = exportPatchFile([good()]);
  const cases: Array<[string, unknown, string]> = [
    ["not-json", "{ nope", "not-json"],
    ["not-object (array)", "[]", "not-object"],
    ["not-object (null)", "null", "not-object"],
    ["wrong-format", JSON.stringify({ ...valid, format: "other" }), "wrong-format"],
    ["bad-schema-version", JSON.stringify({ ...valid, schemaVersion: 2 }), "bad-schema-version"],
    ["too-large", " ".repeat(PATCH_FILE_MAX_BYTES + 1), "too-large"],
    [
      "bad-patch (bad engine)",
      JSON.stringify({ ...valid, patches: [{ ...valid.patches[0], engine: "kazoo" }] }),
      "bad-patch",
    ],
    [
      "bad-patch (one bad among good)",
      JSON.stringify({ ...valid, patches: [valid.patches[0], { nope: true }] }),
      "bad-patch",
    ],
    ["bad-patch (patches not a list)", JSON.stringify({ ...valid, patches: {} }), "bad-patch"],
  ];

  for (const [label, input, reason] of cases) {
    it(`refuses the whole file: ${label}, and the library is unchanged`, () => {
      const library: LibraryEntry[] = [{ id: "user-1", patch: good(), factory: false }];
      const before = JSON.stringify(library);
      const result = validatePatchFile(input);
      expect(result).toEqual({ ok: false, reason });
      if (result.ok) mergeImported(library, result.patches);
      expect(JSON.stringify(library)).toBe(before);
    });
  }

  it("refuses a parsed value too, with the same reason", () => {
    expect(validatePatchFile({ ...valid, format: "x" })).toEqual({ ok: false, reason: "wrong-format" });
  });
});

describe("patch file import (R7.9)", () => {
  it("adds good Patches and renames clashes ' 2' and ' 3'", () => {
    const [a, b, c] = clashing();
    expect(c).toBeDefined();
    const library: LibraryEntry[] = [{ id: "user-1", patch: a!, factory: false }];
    const before = JSON.stringify(library);
    const result = validatePatchFile(JSON.stringify(exportPatchFile([b!, c!])));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const merged = mergeImported(library, result.patches);
    expect(merged.added).toBe(2);
    expect(merged.entries.map((e) => e.patch.name)).toEqual(["Ghost", "Ghost 2", "Ghost 3"]);
    expect(merged.entries[1]!.patch.params).toEqual(b!.params);
    expect(JSON.stringify(library)).toBe(before);
  });
});

describe("export then import (R7.8)", () => {
  it("returns equivalent Patches", () => {
    fc.assert(
      fc.property(fc.array(patch(), { maxLength: 5 }), (patches) => {
        const text = JSON.stringify(exportPatchFile(patches));
        const result = validatePatchFile(text);
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.patches).toEqual(patches);
        expect(JSON.parse(text).format).toBe(PATCH_FILE_FORMAT);
      }),
      { numRuns: 100 },
    );
  });
});
