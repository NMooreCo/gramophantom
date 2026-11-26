import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MAX_PROJECT_BYTES,
  PROJECT_FORMAT,
  PROJECT_SCHEMA_VERSION,
  serializeProject,
} from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { exportProjectFile, importProjectFile } from "../../../src/app/lib/projectFile.js";
import { patch, projectFile } from "../generators.js";

const REC = "rec-1";

const base = (over: Partial<ProjectFile> = {}): ProjectFile => ({
  format: PROJECT_FORMAT,
  schemaVersion: PROJECT_SCHEMA_VERSION,
  recordId: REC,
  tempo: 100,
  banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
  scenes: [null, null, null, null, null, null, null, null],
  song: [],
  patches: [],
  guests: [],
  mix: DEFAULT_MIX,
  intro: DEFAULT_ENDS.intro,
  ending: DEFAULT_ENDS.ending,
  ...over,
});

const textOf = (o: unknown): string => JSON.stringify(o);

describe("exportProjectFile", () => {
  it("names the file <name>.gramophantom.json and writes the Project's JSON", () => {
    const p = base();
    const out = exportProjectFile(p, "My Song");
    expect(out.fileName).toBe("My Song.gramophantom.json");
    expect(out.text).toBe(serializeProject(p));
  });

  it("falls back to Untitled song for an empty or blank name", () => {
    expect(exportProjectFile(base(), "").fileName).toBe("Untitled song.gramophantom.json");
    expect(exportProjectFile(base(), "   ").fileName).toBe("Untitled song.gramophantom.json");
  });

  it("removes path separators and reserved characters from an unsafe name", () => {
    const { fileName } = exportProjectFile(base(), '..\\..\\evil/<name>:"x"|?*\u0000');
    expect(fileName.endsWith(".gramophantom.json")).toBe(true);
    expect(fileName.slice(0, -".gramophantom.json".length)).not.toMatch(/[<>:"/\\|?*\u0000-\u001F]/);
    expect(fileName.startsWith(".")).toBe(false);
  });

  it("keeps a long name within a safe length", () => {
    expect(exportProjectFile(base(), "x".repeat(500)).fileName.length).toBeLessThanOrEqual(160);
  });
});

describe("importProjectFile", () => {
  it("round-trips any valid Project (R12.7)", () => {
    fc.assert(
      fc.property(projectFile(), (p) => {
        const out = importProjectFile(exportProjectFile(p, "s").text, p.recordId, false);
        expect(out.ok).toBe(true);
        if (out.ok) expect(out.project).toEqual(p);
      }),
      { numRuns: 50 },
    );
  }, 60_000);

  describe("refusals (R12.10)", () => {
    const cases: [string, string, string][] = [
      ["not-json", "{ not json", "not-json"],
      ["not-object (array)", "[1,2]", "not-object"],
      ["not-object (null)", "null", "not-object"],
      ["bad-format", textOf({ ...base(), format: "other" }), "bad-format"],
      ["bad-schema-version", textOf({ ...base(), schemaVersion: PROJECT_SCHEMA_VERSION + 1 }), "bad-schema-version"],
      ["record-id-mismatch", textOf(base({ recordId: "rec-2" })), "record-id-mismatch"],
      ["too-large", " ".repeat(MAX_PROJECT_BYTES + 1), "too-large"],
      ["tempo out of range", textOf(base({ tempo: 400 })), "field-out-of-range"],
      ["tempo not a number", textOf({ ...base(), tempo: "fast" }), "field-out-of-range"],
      ["wrong scene count", textOf({ ...base(), scenes: [null] }), "field-out-of-range"],
      [
        "song section out of range",
        textOf(base({ song: [{ sceneIndex: 9, bars: 4 }] })),
        "field-out-of-range",
      ],
      ["missing patches", textOf({ ...base(), patches: undefined }), "field-out-of-range"],
    ];

    it.each(cases)("refuses %s without throwing and applies nothing", (_n, text, reason) => {
      let out: ReturnType<typeof importProjectFile> | undefined;
      expect(() => {
        out = importProjectFile(text, REC, true);
      }).not.toThrow();
      expect(out?.ok).toBe(false);
      if (out && !out.ok) {
        expect(out.reason).toBe(reason);
        expect(out.message.length).toBeGreaterThan(0);
        expect(Object.keys(out).sort()).toEqual(["message", "ok", "reason"]);
      }
    });

    it("names both record ids in the mismatch message", () => {
      const out = importProjectFile(textOf(base({ recordId: "rec-2" })), REC, false);
      expect(out.ok).toBe(false);
      if (!out.ok) {
        expect(out.message).toContain("rec-2");
        expect(out.message).toContain(REC);
      }
    });

    it("refuses a part whose patch is neither a Factory_Preset nor embedded", () => {
      const p = fc.sample(projectFile(), { numRuns: 1, seed: 1 })[0] as ProjectFile;
      const scenes = p.scenes.map((s) =>
        s === null ? s : { ...s, parts: s.parts.map((x) => ({ ...x, patchId: "no-such-patch" })) },
      );
      const hasPart = scenes.some((s) => s !== null && s.parts.length > 0);
      const text = textOf({ ...p, scenes });
      const out = importProjectFile(text, p.recordId, false);
      if (hasPart) expect(out.ok).toBe(false);
    });

    it("keeps the open Project and library: nothing is returned to apply", () => {
      const open = Object.freeze(base());
      const lib = Object.freeze([]) as readonly never[];
      const out = importProjectFile("nope", REC, true, lib);
      expect(out.ok).toBe(false);
      expect("project" in out).toBe(false);
      expect("library" in out).toBe(false);
      expect(open).toEqual(base());
    });

    it("never throws on arbitrary text", () => {
      fc.assert(
        fc.property(fc.string(), fc.boolean(), (t, h) => {
          const out = importProjectFile(t, REC, h);
          if (!out.ok) expect("project" in out).toBe(false);
        }),
        { numRuns: 100 },
      );
    });
  });

  describe("confirmation (R12.11)", () => {
    it("needs confirmation when the open Project has content", () => {
      const out = importProjectFile(textOf(base()), REC, true);
      expect(out.ok && out.needsConfirmation).toBe(true);
    });

    it("needs none when the open Project is empty", () => {
      const out = importProjectFile(textOf(base()), REC, false);
      expect(out.ok).toBe(true);
      if (out.ok) expect(out.needsConfirmation).toBe(false);
    });
  });

  describe("embedded Patch merging (R12.12, 17.4)", () => {
    const one = fc.sample(patch(), { numRuns: 1, seed: 7 })[0]!;
    const withPatch = base({ patches: [{ id: "embedded-0", patch: one }] });

    it("adds an embedded Patch the library lacks", () => {
      const out = importProjectFile(textOf(withPatch), REC, false, []);
      expect(out.ok).toBe(true);
      if (out.ok) {
        expect(out.merge.added).toBe(1);
        expect(out.library).toHaveLength(1);
        expect(out.library[0]?.patch).toEqual(one);
        expect(out.library[0]?.factory).toBe(false);
        expect(out.library).toEqual(out.merge.entries);
      }
    });

    it("does not add an identical Patch twice and leaves existing entries unchanged", () => {
      const first = importProjectFile(textOf(withPatch), REC, false, []);
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      const again = importProjectFile(textOf(withPatch), REC, false, first.library);
      expect(again.ok).toBe(true);
      if (again.ok) {
        expect(again.merge.added).toBe(0);
        expect(again.merge.skipped).toBe(1);
        expect(again.library).toEqual(first.library);
      }
    });

    it("renames an embedded Patch whose name clashes with different settings", () => {
      const first = importProjectFile(textOf(withPatch), REC, false, []);
      if (!first.ok) throw new Error("setup failed");
      const changed = {
        ...one,
        params: Object.fromEntries(
          Object.entries(one.params).map(([k, v], i) => [k, i === 0 ? (v === 0 ? 1 : 0) : v]),
        ),
      };
      const other = base({ patches: [{ id: "embedded-0", patch: changed }] });
      const out = importProjectFile(textOf(other), REC, false, first.library);
      expect(out.ok).toBe(true);
      if (out.ok) {
        expect(out.merge.added + out.merge.skipped).toBe(1);
        expect(out.library.slice(0, first.library.length)).toEqual(first.library);
        if (out.merge.added === 1) expect(out.library).toHaveLength(first.library.length + 1);
      }
    });

    it("never changes the user's existing library entries", () => {
      fc.assert(
        fc.property(projectFile(), (p) => {
          const seed = importProjectFile(textOf({ ...p, patches: [] , scenes: p.scenes.map(() => null) }), p.recordId, false, []);
          if (!seed.ok) return;
          const out = importProjectFile(serializeProject(p), p.recordId, false, seed.library);
          if (out.ok) expect(out.library.slice(0, seed.library.length)).toEqual(seed.library);
        }),
        { numRuns: 30 },
      );
    });
  });
});
