// Feature: song-sharing, Property 3: canonicalize, serialize, parse, serialize gives the same text,
// and parseProjectText accepts it.
// **Validates: Requirements 3.4, 11.2**

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { canonicalizeSharedProject } from "../../src/app/audio/sharedProject.js";
import type { GuestCatalogLookup } from "../../src/app/audio/sharedProject.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { guestProject } from "./generators.js";

const runs = { numRuns: 50 };

/** The generated Project with its patch ids moved into the Identifier_Shape (`user-<n>`). */
function inShape(p: ProjectFile): ProjectFile {
  const rename = new Map(p.patches.map((e, i) => [e.id, `user-${i + 1}`]));
  const fix = (id: string): string => rename.get(id) ?? id;
  return {
    ...p,
    patches: p.patches.map((e) => ({ ...e, id: fix(e.id) })),
    scenes: p.scenes.map((s) => (s === null ? null : { ...s, parts: s.parts.map((part) => ({ ...part, patchId: fix(part.patchId) })) })),
  };
}

const catalog: GuestCatalogLookup = (id) => ({ title: `Catalog title of ${id}`, artist: `Catalog artist of ${id}` });

describe("Property 3: canonicalize, serialize, parse, serialize round trip", () => {
  it("the canonical text parses and serializes back to the same text", () => {
    fc.assert(
      fc.property(guestProject(), (generated) => {
        const r = canonicalizeSharedProject(inShape(generated), catalog);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const text = serializeProject(r.project);
        const parsed = parseProjectText(text);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(serializeProject(parsed.project)).toBe(text);
      }),
      runs,
    );
  }, 60000);
});
