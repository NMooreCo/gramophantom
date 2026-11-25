import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { describe, expect, it } from "vitest";
import {
  MAX_PROJECT_BYTES,
  PROJECT_FORMAT,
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
    schemaVersion: 4,
    recordId: "rec-1",
    tempo: 100,
    banks: [emptyBank("b1", "Bank A")],
    scenes: [scene, null, null, null, null, null, null, null],
    song: [{ sceneIndex: 0, bars: 4 }],
    patches: [{ id: "mine", patch: structuredClone(FACTORY_PRESETS[0]!.patch) }],
    guests: [],
    mix: DEFAULT_MIX,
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
    // mixing-desk: version 4 is current and versions 1 to 3 migrate, so version 5 is refused.
    expect(reason({ ...json(project()), schemaVersion: 5 })).toBe("bad-schema-version");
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
