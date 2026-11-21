import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validateCatalogFile } from "../../src/catalog/validator.js";
import launchCatalog from "../../data/catalog/launch-catalog.json";
import { catalogFile, invalidCatalogFile } from "./generators.js";

function errorPaths(input: unknown): string[] {
  const result = validateCatalogFile(input);
  return result.ok ? [] : result.errors.map((e) => e.path);
}

/** A small valid file to mutate by hand. */
const sample = fc.sample(catalogFile({ facts: "complete", discs: { min: 2, max: 2 } }), { numRuns: 1, seed: 7 })[0]!;
const clone = (): any => JSON.parse(JSON.stringify(sample));

describe("validateCatalogFile", () => {
  it("accepts a valid file", () => {
    const result = validateCatalogFile(clone());
    expect(result.ok).toBe(true);
  });

  it("accepts the launch catalog", () => {
    const result = validateCatalogFile(launchCatalog);
    if (!result.ok) console.log(result.errors);
    expect(result.ok).toBe(true);
  });

  it("accepts any generated valid file", () => {
    fc.assert(
      fc.property(catalogFile(), (file) => {
        const result = validateCatalogFile(file);
        expect(result.ok).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // 1.1 and 1.2: the whole file is checked, and every error is reported with its path.
  it("reports every error, not only the first (1.1, 1.2)", () => {
    const file = clone();
    file.discs[0].issueYear.confidence = "High";
    file.discs[1].sides[0].crate = "jazz";
    file.discs[1].sides[0].content.rating = "Pending";
    const paths = errorPaths(file);
    expect(paths).toContain("$.discs[0].issueYear.confidence");
    expect(paths).toContain("$.discs[1].sides[0].crate");
    expect(paths).toContain("$.discs[1].sides[0].content.rating");
    expect(paths.length).toBe(3);
  });

  it("returns no file when there is any error (1.2)", () => {
    const file = clone();
    file.format = "nope";
    const result = validateCatalogFile(file);
    expect(result.ok).toBe(false);
    expect("file" in result).toBe(false);
  });

  // 1.3
  it("accepts only the exact lowercase confidences (1.3)", () => {
    for (const bad of ["High", "HIGH", "hight", "", 1, null, undefined]) {
      const file = clone();
      file.discs[0].issueYear.confidence = bad;
      expect(errorPaths(file)).toContain("$.discs[0].issueYear.confidence");
    }
    for (const good of ["high", "medium", "low"]) {
      const file = clone();
      file.discs[0].issueYear.confidence = good;
      expect(validateCatalogFile(file).ok).toBe(true);
    }
  });

  // 1.4
  it("accepts only whole-number years from 1800 to 2100, for all three year fields (1.4)", () => {
    for (const bad of [1799, 2101, 1925.5, "1925", Number.NaN, null]) {
      const a = clone();
      a.discs[0].issueYear.value = bad;
      expect(errorPaths(a)).toContain("$.discs[0].issueYear.value");

      const b = clone();
      b.discs[0].sides[0].song.rightsYear.value = bad;
      expect(errorPaths(b)).toContain("$.discs[0].sides[0].song.rightsYear.value");

      const c = clone();
      c.discs[0].sides[0].song.versionRegistration.value = { year: bad };
      expect(errorPaths(c)).toContain("$.discs[0].sides[0].song.versionRegistration.value.year");
    }
    for (const good of [1800, 2100, 1925]) {
      const file = clone();
      file.discs[0].issueYear.value = good;
      expect(validateCatalogFile(file).ok).toBe(true);
    }
  });

  // 1.5
  it("accepts versionRegistration only as null or { year } (1.5)", () => {
    for (const bad of ["none", 1925, [], { yr: 1925 }, true]) {
      const file = clone();
      file.discs[0].sides[0].song.versionRegistration.value = bad;
      expect(errorPaths(file).length).toBeGreaterThan(0);
    }
    const none = clone();
    none.discs[0].sides[0].song.versionRegistration.value = null;
    expect(validateCatalogFile(none).ok).toBe(true);
    const registered = clone();
    registered.discs[0].sides[0].song.versionRegistration.value = { year: 1926 };
    expect(validateCatalogFile(registered).ok).toBe(true);
  });

  // 1.6
  it("accepts only the four ratings and the five crates (1.6)", () => {
    for (const bad of ["Pending", "NONE", "", "unknown", null, 0]) {
      const file = clone();
      file.discs[0].sides[0].content.rating = bad;
      expect(errorPaths(file)).toContain("$.discs[0].sides[0].content.rating");
    }
    for (const bad of ["jazz", "Blues", "", null]) {
      const file = clone();
      file.discs[0].sides[0].crate = bad;
      expect(errorPaths(file)).toContain("$.discs[0].sides[0].crate");
    }
    for (const rating of ["none", "mild", "serious", "pending"]) {
      const file = clone();
      file.discs[0].sides[0].content.rating = rating;
      expect(validateCatalogFile(file).ok).toBe(true);
    }
  });

  // 1.7
  it("rejects a duplicate id between two discs, two sides, or a disc and a side (1.7)", () => {
    const discs = clone();
    discs.discs[1].id = discs.discs[0].id;
    expect(errorPaths(discs)).toContain("$.discs[1].id");

    const sides = clone();
    sides.discs[1].sides[0].id = sides.discs[0].sides[0].id;
    expect(errorPaths(sides)).toContain("$.discs[1].sides[0].id");

    const mixed = clone();
    mixed.discs[1].sides[0].id = mixed.discs[0].id;
    expect(errorPaths(mixed)).toContain("$.discs[1].sides[0].id");
  });

  it("rejects an id that is not a plain lowercase id", () => {
    for (const bad of ["Upper", "has space", "", "-lead", "a/b", "x".repeat(101)]) {
      const file = clone();
      file.discs[0].id = bad;
      expect(errorPaths(file)).toContain("$.discs[0].id");
    }
  });

  // 1.8
  it("requires one or two sides (1.8)", () => {
    const none = clone();
    none.discs[0].sides = [];
    expect(errorPaths(none)).toContain("$.discs[0].sides");

    const three = clone();
    const base = three.discs[0].sides[0];
    three.discs[0].sides = [base, { ...base, id: "x-1" }, { ...base, id: "x-2" }];
    expect(errorPaths(three)).toContain("$.discs[0].sides");
  });

  // 1.9
  it("refuses a file with another format (1.9)", () => {
    for (const bad of ["gramophantom-catalog/2", "", null, 1]) {
      const file = clone();
      file.format = bad;
      expect(errorPaths(file)).toContain("$.format");
    }
    expect(errorPaths({ discs: [] })).toContain("$.format");
  });

  // 1.10
  it("accepts a null fact as not researched (1.10)", () => {
    const file = clone();
    file.discs[0].issueYear = null;
    file.discs[0].isUSIssue = null;
    file.discs[0].sides[0].sourceUrl = null;
    file.discs[0].sides[0].song.rightsYear = null;
    file.discs[0].sides[0].song.isTraditional = null;
    file.discs[0].sides[0].song.versionRegistration = null;
    expect(validateCatalogFile(file).ok).toBe(true);
  });

  it("rejects input that is not an object, and missing keys", () => {
    for (const bad of [null, undefined, 1, "x", []]) {
      expect(validateCatalogFile(bad).ok).toBe(false);
    }
    const file = clone();
    delete file.discs[0].sides[0].credit;
    expect(errorPaths(file)).toContain("$.discs[0].sides[0].credit");
  });

  it("reports unknown keys as warnings and still accepts the file", () => {
    const file = clone();
    file.discs[0].extra = 1;
    const result = validateCatalogFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.warnings.some((w) => w.includes("$.discs[0].extra"))).toBe(true);
  });

  it("reports the mutated path for every generated invalid file", () => {
    fc.assert(
      fc.property(invalidCatalogFile, ({ file, path }) => {
        const result = validateCatalogFile(file);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path);
      }),
      { numRuns: 200 },
    );
  });
});
