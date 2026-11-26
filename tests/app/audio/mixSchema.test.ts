// mixing-desk R9: the Mix in the Project_File. One example per refusal reason, the stored shape,
// "-inf", the strip limit, the size limit, the next schema version and 3.5, and dropped strips.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { mixToStored, validateMix } from "../../../src/app/audio/mixSchema.js";
import {
  MAX_PROJECT_BYTES,
  PROJECT_SCHEMA_VERSION,
  dropDanglingRefs,
  parseProjectText,
  serializeProject,
  validateProject,
} from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { projectV5 } from "../desk-generators.js";

const known = { bankIds: new Set(["b1"]), guestIds: new Set(["rec-1"]) };
const strip = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "drums",
  level: -3,
  pan: 0,
  send: 0,
  mute: false,
  solo: false,
  ...over,
});
const mix = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  strips: [],
  master: 0,
  room: "off",
  ...over,
});

const base = (): ProjectFile => {
  const p = fc.sample(projectV5(), { seed: 107, numRuns: 1 })[0] as ProjectFile;
  return { ...p, mix: DEFAULT_MIX };
};

function refusal(raw: unknown, field: string): void {
  const r = validateMix(raw, known);
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.reason).toBe("field-out-of-range");
  expect(r.message).toContain(field);
}

describe("validateMix refusals (R9.3)", () => {
  it("refuses a Mix that is not an object", () => {
    for (const v of [null, undefined, 5, "mix", []]) refusal(v, "the mix");
  });
  it("refuses strips that are not a list", () => refusal(mix({ strips: {} }), "the mix"));
  it("refuses more than 64 strips", () => {
    const strips = Array.from({ length: 65 }, (_, i) => strip({ id: `lane:l${i}` }));
    refusal(mix({ strips }), "the mix strips");
    const ok = validateMix(mix({ strips: strips.slice(0, 64) }), known);
    expect(ok.ok && ok.mix.strips.length).toBe(64);
  });
  it("refuses a master level out of range or of the wrong type", () => {
    for (const master of [6.5, -60.5, Number.NaN, "loud", "-INF"]) refusal(mix({ master }), "the master level");
    refusal(mix({ master: null }), "the mix");
  });
  it("refuses an unknown room", () => {
    refusal(mix({ room: "cellar" }), "the room choice");
    refusal(mix({ room: 3 }), "the mix");
  });
  it("refuses a malformed or duplicated strip id", () => {
    refusal(mix({ strips: [strip({ id: "bank:x" })] }), "a strip's id");
    refusal(mix({ strips: [strip({ id: "part:4" })] }), "a strip's id");
    refusal(mix({ strips: [strip(), strip()] }), "a strip's id");
  });
  it("refuses a strip level, pan, room send, mute or solo out of range", () => {
    refusal(mix({ strips: [strip({ level: 7 })] }), "a strip's level");
    refusal(mix({ strips: [strip({ pan: 101 })] }), "a strip's pan");
    refusal(mix({ strips: [strip({ pan: 0.5 })] }), "a strip's pan");
    refusal(mix({ strips: [strip({ send: -1 })] }), "a strip's room send");
    refusal(mix({ strips: [strip({ mute: 1 })] }), "a strip's mute or solo");
    refusal(mix({ strips: [strip({ solo: "yes" })] }), "a strip's mute or solo");
  });
});

describe("stored form", () => {
  it("writes the default Mix as the default stored shape", () => {
    const text = serializeProject(base());
    expect(text).toContain('"mix":{"strips":[],"master":0,"room":"off"}');
  });
  it('round-trips minus infinity as "-inf"', () => {
    const m = { strips: [{ id: "drums" as const, level: Number.NEGATIVE_INFINITY, pan: 0, send: 0, mute: false, solo: false }], master: Number.NEGATIVE_INFINITY, room: "parlour" as const };
    const text = serializeProject({ ...base(), mix: m });
    expect(text).toContain('"master":"-inf"');
    expect(text).toContain('"level":"-inf"');
    const back = parseProjectText(text);
    expect(back.ok && back.project.mix).toEqual(m);
    expect(mixToStored(m).master).toBe("-inf");
  });
});

describe("Project limits", () => {
  it("refuses a file over 1 MiB as too large", () => {
    const r = parseProjectText(" ".repeat(MAX_PROJECT_BYTES + 1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("too-large");
  });
  it("refuses a schemaVersion above the current one and of 3.5", () => {
    for (const v of [PROJECT_SCHEMA_VERSION + 1, 3.5]) {
      const r = validateProject({ ...JSON.parse(serializeProject(base())), schemaVersion: v });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("bad-schema-version");
    }
  });
  it("refuses a version 4 Project with no valid mix", () => {
    const { mix: _m, ...rest } = JSON.parse(serializeProject(base())) as Record<string, unknown>;
    const r = validateProject(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("field-out-of-range");
  });
});

describe("dropping strips for Tracks the Project lacks", () => {
  const entries = [
    strip({ id: "bank:b1" }),
    strip({ id: "bank:b9" }),
    strip({ id: "guest:rec-1" }),
    strip({ id: "guest:gone" }),
  ];
  it("validateMix drops a strip for a deleted bank or guest and keeps the rest", () => {
    const r = validateMix(mix({ strips: entries }), known);
    expect(r.ok && r.mix.strips.map((s) => s.id)).toEqual(["bank:b1", "guest:rec-1"]);
  });
  it("dropDanglingRefs drops them from a Project", () => {
    const p = base();
    const m = validateMix(mix({ strips: entries }), { bankIds: new Set(["b9"]), guestIds: new Set(["gone"]) });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const out = dropDanglingRefs({ ...p, mix: m.mix });
    const ids = new Set(p.banks.map((b) => b.id));
    expect(out.mix.strips.every((s) => !s.id.startsWith("bank:") || ids.has(s.id.slice(5)))).toBe(true);
    expect(out.mix.strips.some((s) => s.id.startsWith("guest:"))).toBe(false);
  });
});

describe("a non-canonical stored Mix is normalised, then round-trips exactly", () => {
  it("drops a strip for a missing bank, sorts the strips, drops a default strip", () => {
    const p = base();
    const bank = `bank:${p.banks[0]?.id as string}`;
    const raw = {
      ...JSON.parse(serializeProject(p)),
      mix: {
        strips: [
          strip({ id: "drums", level: -3 }),
          strip({ id: bank, level: 1.5 }),
          strip({ id: "bank:b999999", level: 2 }),
          strip({ id: "original", level: 0 }), // the default strip
          strip({ id: "lane:voice", level: "-inf", mute: true }),
        ],
        master: -6,
        room: "parlour",
      },
    };
    const first = validateProject(raw);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.project.mix.strips.map((s) => s.id)).toEqual([bank, "drums", "lane:voice"].sort());
    expect(first.project.mix.master).toBe(-6);
    const text = serializeProject(first.project);
    const again = parseProjectText(text);
    expect(again.ok && again.project).toEqual(first.project);
    expect(again.ok && serializeProject(again.project)).toBe(text);
  });
});
