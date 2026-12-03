// Feature: song-sharing, Property 6: Free_Text_Fields always canonicalize to their Neutral_Default,
// independent of their input text.
// **Validates: Requirements 4.1, 4.3, 11.5**
// song-timing R2.9 to R2.11: a Scene name from the fixed form list (FORM_SCENE_NAMES) is kept; free text is not.

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { canonicalizeSharedProject } from "../../src/app/audio/sharedProject.js";
import type { GuestCatalogLookup } from "../../src/app/audio/sharedProject.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { ENGINE_NAMES } from "../../src/app/audio/mutatePatch.js";
import { FORM_SCENE_NAMES, isFormSceneName, SCENE_LETTERS } from "../../src/app/audio/sceneModel.js";
import { bankLetter, sliceLabel } from "../../src/app/audio/padBank.js";
import { guestProject } from "./generators.js";

const runs = { numRuns: 50 };

/** Any text at all, including empty, long, unicode and markup-like strings. */
const anyText = (): fc.Arbitrary<string> =>
  fc.oneof(fc.string({ maxLength: 80 }), fc.string({ unit: "binary", maxLength: 40 }), fc.constantFrom("", " ", "<b>x</b>", "Intro", "Bank Z"));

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

/** Free text for a Scene name: never one of the fixed form names, which sharing keeps (song-timing R2.10). */
const freeSceneName = (t: string): string => (isFormSceneName(t) ? `${t} (mine)` : t);

/** Replaces every Free_Text_Field with texts drawn from `texts` (cycled). */
function withTexts(p: ProjectFile, texts: readonly string[]): ProjectFile {
  let i = 0;
  const next = (): string => texts[i++ % texts.length] as string;
  return {
    ...p,
    patches: p.patches.map((e) => ({ ...e, patch: { ...e.patch, name: next() } })),
    scenes: p.scenes.map((s) => (s === null ? null : { ...s, name: freeSceneName(next()) })),
    banks: p.banks.map((b) => ({ ...b, name: next(), pads: b.pads.map((pad) => (pad === null ? null : { ...pad, label: next() })) })),
    guests: p.guests.map((g) => ({ ...g, title: next(), artist: next() })),
  };
}

const catalog: GuestCatalogLookup = (id) => ({ title: `Catalog title of ${id}`, artist: `Catalog artist of ${id}` });

const projectWithTexts = fc
  .tuple(guestProject(), fc.array(anyText(), { minLength: 1, maxLength: 12 }), fc.array(anyText(), { minLength: 1, maxLength: 12 }))
  .map(([p, a, b]) => ({ base: inShape(p), a, b }));

describe("Property 6: Free_Text_Fields canonicalize to their Neutral_Default", () => {
  it("every Free_Text_Field holds its Neutral_Default and canonicalization never refuses", () => {
    fc.assert(
      fc.property(projectWithTexts, ({ base, a }) => {
        const input = withTexts(base, a);
        const r = canonicalizeSharedProject(input, catalog);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const out = r.project;

        const seen = new Map<string, number>();
        out.patches.forEach((e, i) => {
          const engine = input.patches[i]!.patch.engine;
          const n = (seen.get(engine) ?? 0) + 1;
          seen.set(engine, n);
          expect(e.patch.name).toBe(`${ENGINE_NAMES[engine]} ${n}`);
        });
        out.scenes.forEach((s, i) => {
          if (s !== null) expect(s.name).toBe(SCENE_LETTERS[i]); // free text only: see freeSceneName
        });
        out.banks.forEach((b, i) => {
          expect(b.name).toBe(`Bank ${bankLetter(i)}`);
          b.pads.forEach((pad) => {
            if (pad !== null) expect(pad.label).toBe(sliceLabel(pad.slice));
          });
        });
        out.guests.forEach((g) => {
          expect(g.title).toBe(`Catalog title of ${g.id}`);
          expect(g.artist).toBe(`Catalog artist of ${g.id}`);
        });
      }),
      runs,
    );
  }, 60000);

  it("keeps a Scene name from the fixed form list, exactly, and gives every other name its letter", () => {
    const sceneName = fc.oneof(fc.constantFrom(...FORM_SCENE_NAMES), fc.constantFrom("intro", "VERSE", " Chorus", "Break!"), anyText());
    fc.assert(
      fc.property(guestProject(), fc.array(sceneName, { minLength: 8, maxLength: 8 }), (p, names) => {
        const input = { ...inShape(p), scenes: inShape(p).scenes.map((s, i) => (s === null ? null : { ...s, name: names[i]! })) };
        const r = canonicalizeSharedProject(input, catalog);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        r.project.scenes.forEach((s, i) => {
          if (s === null) return;
          expect(s.name).toBe(isFormSceneName(names[i]) ? names[i] : SCENE_LETTERS[i]);
          expect([...FORM_SCENE_NAMES, ...SCENE_LETTERS] as string[]).toContain(s.name);
        });
        // A second pass changes nothing.
        expect(canonicalizeSharedProject(r.project, catalog)).toEqual(r);
      }),
      runs,
    );
  }, 60000);

  it("two inputs that differ only in Free_Text_Field text canonicalize to the same Project", () => {
    fc.assert(
      fc.property(projectWithTexts, ({ base, a, b }) => {
        const one = canonicalizeSharedProject(withTexts(base, a), catalog);
        const two = canonicalizeSharedProject(withTexts(base, b), catalog);
        expect(one.ok).toBe(true);
        expect(two).toEqual(one);
      }),
      runs,
    );
  }, 60000);

  it("with no catalog answer, the non-guest Free_Text_Fields still canonicalize and guests stay as sent", () => {
    fc.assert(
      fc.property(projectWithTexts, ({ base, a, b }) => {
        const one = canonicalizeSharedProject(withTexts(base, a), () => null);
        const two = canonicalizeSharedProject(withTexts(base, b), () => null);
        expect(one.ok && two.ok).toBe(true);
        if (!one.ok || !two.ok) return;
        expect({ ...one.project, guests: [] }).toEqual({ ...two.project, guests: [] });
        const sent = withTexts(base, a).guests;
        expect(one.project.guests).toEqual(sent);
      }),
      runs,
    );
  }, 60000);
});
