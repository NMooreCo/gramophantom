// mixing-desk task 9.3 (Requirements 15.4, 16.5): the desk adds no dependency. package.json's dependencies and
// devDependencies must equal the baseline saved in task 1.2; each difference is named.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Deps = Record<string, string>;
type Section = "dependencies" | "devDependencies";

const read = (...parts: string[]) => JSON.parse(readFileSync(join(process.cwd(), ...parts), "utf8"));
const before = read("tests", "app", "fixtures", "package-deps-before.json") as Record<Section, Deps>;
const now = read("package.json") as Partial<Record<Section, Deps>>;

function diffDeps(section: Section, was: Deps, is: Deps): string[] {
  const problems: string[] = [];
  for (const name of Object.keys(is)) {
    if (!(name in was)) problems.push(`${section}: added ${name}@${is[name]}`);
    else if (was[name] !== is[name]) problems.push(`${section}: ${name} changed ${was[name]} -> ${is[name]}`);
  }
  for (const name of Object.keys(was)) {
    if (!(name in is)) problems.push(`${section}: removed ${name}@${was[name]}`);
  }
  return problems;
}

describe("package.json dependencies are unchanged by the mixing desk", () => {
  for (const section of ["dependencies", "devDependencies"] as const) {
    it(`${section} match the task 1.2 baseline`, () => {
      expect(diffDeps(section, before[section] ?? {}, now[section] ?? {})).toEqual([]);
    });
  }

  it("the diff names an added, a removed and a changed entry", () => {
    const out = diffDeps("dependencies", { a: "1", b: "1" }, { b: "2", c: "1" });
    expect(out).toEqual(["dependencies: b changed 1 -> 2", "dependencies: added c@1", "dependencies: removed a@1"]);
  });
});
