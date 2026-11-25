// P48: Section overrides round-trip and old files still load.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { serializeProject, validateProject } from "../../src/app/audio/projectSchema.js";
import { overrides, projectFile } from "./generators.js";

const RUNS = { numRuns: 100 };

// Every Section of the generated Project holds overrides.
const projectWithOverrides = () =>
  projectFile().chain((p) =>
    fc.array(overrides(), { minLength: p.song.length, maxLength: p.song.length }).map((os) => ({
      ...p,
      song: p.song.map((s, i) => ({ ...s, overrides: os[i] })),
    })),
  );

const withoutOverrides = <T extends { song: object[] }>(p: T): T => ({
  ...p,
  song: p.song.map((s) => {
    const { overrides: _removed, ...rest } = s as Record<string, unknown>;
    return rest;
  }),
});

describe("P48 section overrides round trip", () => {
  it("P48: a Project whose Sections hold overrides survives serialize, parse and validate unchanged", () => {
    // **Validates: Requirements 21.11, 21.12**
    fc.assert(
      fc.property(projectWithOverrides(), (p) => {
        const r = validateProject(JSON.parse(serializeProject(p)));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.project).toEqual(p);
      }),
      RUNS,
    );
  }, 60_000);

  it("P48: the same Project with every overrides field removed is still valid", () => {
    // **Validates: Requirements 21.16**
    fc.assert(
      fc.property(projectWithOverrides(), (p) => {
        const old = withoutOverrides(p);
        for (const s of old.song) expect("overrides" in s).toBe(false);
        const r = validateProject(JSON.parse(JSON.stringify(old)));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.project).toEqual(old);
      }),
      RUNS,
    );
  }, 60_000);

  it("P48: validateProject never throws for any JSON value", () => {
    // **Validates: Requirements 21.16**
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const r = validateProject(v);
        expect(typeof r.ok).toBe("boolean");
        if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
      }),
      RUNS,
    );
  }, 60_000);

  it("P48: arbitrary JSON in a Section's overrides field returns ok or a refusal, never throws", () => {
    // **Validates: Requirements 21.16**
    fc.assert(
      fc.property(
        projectFile().filter((p) => p.song.length > 0),
        fc.jsonValue(),
        fc.nat(),
        (p, junk, at) => {
          const i = at % p.song.length;
          const bad = { ...p, song: p.song.map((s, j) => (j === i ? { ...s, overrides: junk } : s)) };
          const r = validateProject(JSON.parse(JSON.stringify(bad)));
          expect(typeof r.ok).toBe("boolean");
          if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
        },
      ),
      RUNS,
    );
  }, 60_000);
});
