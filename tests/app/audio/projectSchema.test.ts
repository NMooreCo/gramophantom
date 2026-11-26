import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MAX_PROJECT_BYTES,
  PROJECT_FORMAT,
  PROJECT_SCHEMA_VERSION,
  embeddedMap,
  parseProjectText,
  serializeProject,
  utf8Length,
  validateProject,
} from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { emptyBank } from "../../../src/app/audio/padBank.js";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { damagedEnding, damagedIntro } from "../ends-generators.js";
import { ends } from "../ends-arbitraries.js";

function project(): ProjectFile {
  const factoryId = FACTORY_PRESETS[0]!.id;
  const scene = {
    ...emptyScene("Verse"),
    parts: [
      { patchId: factoryId, volume: 80, mute: false, snapMode: "chromatic" as const, bars: 1 as const, notes: [] },
      { patchId: "mine", volume: 50, mute: false, snapMode: "chromatic" as const, bars: 2 as const, notes: [] },
    ],
  };
  return {
    format: PROJECT_FORMAT,
    schemaVersion: 5,
    recordId: "rec-1",
    tempo: 100,
    banks: [emptyBank("b1", "Bank A")],
    scenes: [scene, null, null, null, null, null, null, null],
    song: [{ sceneIndex: 0, bars: 4 }],
    patches: [{ id: "mine", patch: structuredClone(FACTORY_PRESETS[0]!.patch) }],
    guests: [],
    mix: DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  };
}

const json = (p: ProjectFile): Record<string, unknown> => JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
const reason = (v: unknown, id?: string) => {
  const r = validateProject(v, id);
  return r.ok ? "ok" : r.reason;
};

describe("projectSchema", () => {
  it("round-trips through serialize and parse", () => {
    const p = project();
    const r = parseProjectText(serializeProject(p), "rec-1");
    expect(r).toEqual({ ok: true, project: p });
  });

  it("refuses non-objects and wrong format", () => {
    expect(reason(null)).toBe("not-object");
    expect(reason([])).toBe("not-object");
    expect(reason({ ...json(project()), format: "other" })).toBe("bad-format");
  });

  it("refuses a different schema version", () => {
    // song-endings: version 5 is current and versions 1 to 4 migrate, so version 6 is refused.
    expect(reason({ ...json(project()), schemaVersion: PROJECT_SCHEMA_VERSION + 1 })).toBe("bad-schema-version");
  });

  it("refuses a record id mismatch and the message names both ids", () => {
    const r = validateProject(json(project()), "rec-2");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("record-id-mismatch");
      expect(r.message).toContain("rec-1");
      expect(r.message).toContain("rec-2");
    }
    expect(reason(json(project()), "rec-1")).toBe("ok");
    expect(reason(json(project()))).toBe("ok");
  });

  it("refuses a missing or empty record id", () => {
    expect(reason({ ...json(project()), recordId: "" })).toBe("field-out-of-range");
    expect(reason({ ...json(project()), recordId: 4 })).toBe("field-out-of-range");
  });

  it("enforces the tempo range 60..180 and whole numbers", () => {
    for (const t of [59, 181, 100.5, "100", Number.NaN]) {
      expect(reason({ ...json(project()), tempo: t })).toBe("field-out-of-range");
    }
    expect(reason({ ...json(project()), tempo: 60 })).toBe("ok");
    expect(reason({ ...json(project()), tempo: 180 })).toBe("ok");
  });

  it("refuses scenes that are not exactly 8 slots, or invalid", () => {
    const p = json(project());
    expect(reason({ ...p, scenes: [] })).toBe("field-out-of-range");
    expect(reason({ ...p, scenes: [...(p["scenes"] as unknown[]), null] })).toBe("field-out-of-range");
    const scenes = [...(p["scenes"] as unknown[])];
    scenes[1] = { name: "" };
    expect(reason({ ...p, scenes })).toBe("field-out-of-range");
  });

  it("refuses a part whose patch is neither a factory preset nor embedded", () => {
    const p = json(project());
    expect(reason({ ...p, patches: [] })).toBe("field-out-of-range");
  });

  it("refuses duplicate, empty, over-long and invalid embedded patches", () => {
    const p = json(project());
    const e = (p["patches"] as { id: string; patch: unknown }[])[0]!;
    expect(reason({ ...p, patches: [e, e] })).toBe("field-out-of-range");
    expect(reason({ ...p, patches: [{ ...e, id: "" }] })).toBe("field-out-of-range");
    expect(reason({ ...p, patches: [{ ...e, id: "x".repeat(65) }] })).toBe("field-out-of-range");
    expect(reason({ ...p, patches: [{ ...e, patch: { name: "x" } }] })).toBe("field-out-of-range");
    expect(reason({ ...p, patches: "no" })).toBe("field-out-of-range");
  });

  it("refuses a bad song: scene index, section length, section count, total bars", () => {
    const p = json(project());
    expect(reason({ ...p, song: [{ sceneIndex: 8, bars: 4 }] })).toBe("field-out-of-range");
    expect(reason({ ...p, song: [{ sceneIndex: -1, bars: 4 }] })).toBe("field-out-of-range");
    expect(reason({ ...p, song: [{ sceneIndex: 0, bars: 0 }] })).toBe("field-out-of-range");
    expect(reason({ ...p, song: [{ sceneIndex: 0, bars: 65 }] })).toBe("field-out-of-range");
    expect(reason({ ...p, song: Array.from({ length: 65 }, () => ({ sceneIndex: 0, bars: 1 })) })).toBe("field-out-of-range");
    expect(reason({ ...p, song: Array.from({ length: 5 }, () => ({ sceneIndex: 0, bars: 64 })) })).toBe("field-out-of-range");
    expect(reason({ ...p, song: Array.from({ length: 4 }, () => ({ sceneIndex: 0, bars: 64 })) })).toBe("ok");
    expect(reason({ ...p, song: "x" })).toBe("field-out-of-range");
  });

  it("parseProjectText refuses non-JSON and oversize text", () => {
    const r = parseProjectText("{nope");
    expect(r).toMatchObject({ ok: false, reason: "not-json" });
    const big = parseProjectText(" ".repeat(MAX_PROJECT_BYTES + 1));
    expect(big).toMatchObject({ ok: false, reason: "too-large" });
  });

  it("measures size in UTF-8 bytes", () => {
    expect(utf8Length("a")).toBe(1);
    expect(utf8Length("é")).toBe(2);
    expect(utf8Length("€")).toBe(3);
    expect(utf8Length("😀")).toBe(4);
    const text = "é".repeat(MAX_PROJECT_BYTES / 2 + 1); // fewer than 1M characters, over 1 MiB of bytes
    expect(parseProjectText(text)).toMatchObject({ ok: false, reason: "too-large" });
  });

  it("embeddedMap maps ids to patches", () => {
    const p = project();
    expect(embeddedMap(p)).toEqual({ mine: p.patches[0]!.patch });
  });

  describe("section overrides (Requirement 21)", () => {
    const withOverrides = (overrides: unknown) => ({ ...json(project()), song: [{ sceneIndex: 0, bars: 4, overrides }] });

    it("loads a file saved before overrides existed", () => {
      const old = JSON.stringify({
        format: PROJECT_FORMAT,
        schemaVersion: 1,
        recordId: "rec-1",
        tempo: 100,
        scenes: project().scenes,
        song: [{ sceneIndex: 0, bars: 4 }],
        patches: project().patches,
      });
      const r = parseProjectText(old, "rec-1");
      expect(r.ok).toBe(true);
      if (r.ok) expect("overrides" in r.project.song[0]!).toBe(false);
    });

    it("round-trips valid overrides and refuses nothing for the range edges", () => {
      const p = project();
      p.song = [{ sceneIndex: 0, bars: 4, overrides: { drumsOff: true, mutedParts: [0, 3], fill: 4294967295 } }];
      expect(parseProjectText(serializeProject(p), "rec-1")).toEqual({ ok: true, project: p });
      expect(reason(withOverrides({ fill: 0 }))).toBe("ok");
    });

    it("refuses a wrong type, index 4, a duplicate index and fill 2^32", () => {
      const message = "That project file has a problem with a song section's overrides.";
      for (const bad of [
        { drumsOff: "yes" },
        { mutedParts: "0" },
        { mutedParts: [4] },
        { mutedParts: [1, 1] },
        { fill: 4294967296 },
      ]) {
        const r = validateProject(withOverrides(bad));
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.reason).toBe("field-out-of-range");
          expect(r.message).toBe(message);
        }
      }
    });

    it("writes no overrides field for a Section at its defaults", () => {
      const p = project();
      p.song = [{ sceneIndex: 0, bars: 4 }];
      expect(serializeProject(p)).not.toContain("overrides");
    });
  });
});

describe("song-endings: the Ends fields (R12.4 to R12.9)", () => {
  const withEnds = (over: Record<string, unknown>): Record<string, unknown> => ({ ...json(project()), ...over });

  it("round-trips a Project with any non-default Ends", () => {
    fc.assert(
      fc.property(ends(), (e) => {
        const p: ProjectFile = { ...project(), intro: e.intro, ending: e.ending };
        const r = parseProjectText(serializeProject(p), "rec-1");
        expect(r).toEqual({ ok: true, project: p });
      }),
      { numRuns: 100 },
    );
  });

  it("round-trips one worked non-default Ends", () => {
    const p: ProjectFile = {
      ...project(),
      intro: { kind: "count-in", bars: 2, sound: "woodblock" },
      ending: { kind: "hold-ritardando", beats: 3, end: "roll", bars: 2, endPercent: 80 },
    };
    const text = serializeProject(p);
    expect(text).toContain('"woodblock"');
    expect(parseProjectText(text, "rec-1")).toEqual({ ok: true, project: p });
  });

  it("refuses each damaged Intro with field-out-of-range and names the field", () => {
    fc.assert(
      fc.property(damagedIntro(), (bad) => {
        const r = validateProject(withEnds({ intro: bad }), "rec-1");
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.reason).toBe("field-out-of-range");
          expect(r.message).toContain("intro");
        }
      }),
      { numRuns: 100 },
    );
  });

  it("refuses each damaged Ending with field-out-of-range and names the field", () => {
    fc.assert(
      fc.property(damagedEnding(), (bad) => {
        const r = validateProject(withEnds({ ending: bad }), "rec-1");
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.reason).toBe("field-out-of-range");
          expect(r.message).toContain("ending");
        }
      }),
      { numRuns: 100 },
    );
  });

  it.each([
    ["count-in bars 3", { intro: { kind: "count-in", bars: 3, sound: "sticks" } }],
    ["count-in sound unknown", { intro: { kind: "count-in", bars: 1, sound: "drums" } }],
    ["pickup beats 4", { intro: { kind: "pickup", beats: 4 } }],
    ["fade-in bars 5", { intro: { kind: "fade-in", bars: 5 } }],
    ["intro kind unknown", { intro: { kind: "loop" } }],
    ["hold beats 5", { ending: { kind: "hold", beats: 5, end: "cymbal" } }],
    ["hold beats not whole", { ending: { kind: "hold", beats: 1.5, end: "cymbal" } }],
    ["hold end unknown", { ending: { kind: "hold", beats: 2, end: "gong" } }],
    ["ritardando percent 96", { ending: { kind: "ritardando", bars: 2, endPercent: 96 } }],
    ["ritardando percent 49", { ending: { kind: "ritardando", bars: 2, endPercent: 49 } }],
    ["fade bars 9", { ending: { kind: "fade", bars: 9 } }],
    ["ending kind unknown", { ending: { kind: "encore" } }],
    ["intro missing", { intro: undefined }],
    ["ending missing", { ending: undefined }],
    ["intro not an object", { intro: "none" }],
    ["ending null", { ending: null }],
  ])("refuses %s as field-out-of-range, applies nothing and leaves the input unchanged", (_name, over) => {
    const input = withEnds(over);
    const before = JSON.stringify(input);
    const r = validateProject(input, "rec-1");
    expect(r).toMatchObject({ ok: false, reason: "field-out-of-range" });
    expect("project" in r).toBe(false);
    expect(JSON.stringify(input)).toBe(before);
    // the same refusal through the text path an import takes
    const t = parseProjectText(JSON.stringify(input), "rec-1");
    expect(t).toMatchObject({ ok: false, reason: "field-out-of-range" });
  });

  it("refuses a version 5 file with no Ends fields, and accepts the same file as version 4", () => {
    const { intro: _i, ending: _e, ...rest } = json(project());
    expect(reason({ ...rest, schemaVersion: 5 })).toBe("field-out-of-range");
    const r = validateProject({ ...rest, schemaVersion: 4 }, "rec-1");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.project).toEqual(project());
  });

  it("the largest Ends add a few hundred bytes at most and stay within MAX_PROJECT_BYTES", () => {
    const largest: ProjectFile = {
      ...project(),
      intro: { kind: "count-in", bars: 2, sound: "woodblock" },
      ending: { kind: "hold-ritardando", beats: 4, end: "cymbal", bars: 4, endPercent: 95 },
    };
    const added = utf8Length(serializeProject(largest)) - utf8Length(serializeProject(project()));
    expect(added).toBeGreaterThan(0);
    expect(added).toBeLessThan(256);
    // A file padded with spaces to exactly the limit, holding the largest Ends, is read; one byte more is too large.
    const text = serializeProject(largest);
    const atLimit = text + " ".repeat(MAX_PROJECT_BYTES - utf8Length(text));
    expect(utf8Length(atLimit)).toBe(MAX_PROJECT_BYTES);
    expect(parseProjectText(atLimit, "rec-1")).toEqual({ ok: true, project: largest });
    expect(parseProjectText(atLimit + " ", "rec-1")).toMatchObject({ ok: false, reason: "too-large" });
  });
});