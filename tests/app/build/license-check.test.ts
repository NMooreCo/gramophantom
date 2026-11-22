import { describe, expect, it } from "vitest";
import {
  applyExceptions,
  findBannedLicenses,
  type LicenseFinding,
  type LicenseNode,
} from "../../../scripts/check-licenses";

function treeOf(license: unknown, extra: Partial<LicenseNode> = {}): LicenseNode {
  return {
    name: "root",
    dependencies: { pkg: { name: "pkg", version: "1.0.0", license, ...extra } },
  };
}

function missingLicenseTree(): LicenseNode {
  return { name: "root", dependencies: { pkg: { name: "pkg", version: "1.0.0" } } };
}

describe("findBannedLicenses", () => {
  it.each([
    ["GPL-3.0", "banned"],
    ["LGPL-2.1", "banned"],
    ["AGPL-3.0", "banned"],
    ["(MIT OR GPL-3.0)", "banned"],
    ["", "empty"],
  ])("reports license %j as %s", (license, reason) => {
    const found = findBannedLicenses(treeOf(license));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "pkg", version: "1.0.0", license, reason });
  });

  it("reports a missing license", () => {
    const found = findBannedLicenses(missingLicenseTree());
    expect(found).toEqual([{ name: "pkg", version: "1.0.0", license: "", reason: "missing" }]);
  });

  it.each(["MIT", "BSD-3-Clause", "0BSD", "ISC", "Apache-2.0"])("passes %s", (license) => {
    expect(findBannedLicenses(treeOf(license))).toEqual([]);
  });

  it("finds nested packages", () => {
    const tree: LicenseNode = {
      name: "root",
      dependencies: {
        a: { name: "a", version: "1.0.0", license: "MIT", dependencies: { b: { name: "b", version: "2.0.0", license: "GPL-3.0" } } },
      },
    };
    expect(findBannedLicenses(tree).map((f) => f.name)).toEqual(["b"]);
  });
});

describe("applyExceptions", () => {
  const finding = (name: string, license: string): LicenseFinding => ({ name, version: "1.0.0", license, reason: "banned" });
  const exceptions = { sharp: { license: "Apache-2.0 AND LGPL-3.0-or-later", reason: "dev tooling" } };

  it("allows an exact-match exception", () => {
    const result = applyExceptions([finding("sharp", "Apache-2.0 AND LGPL-3.0-or-later")], exceptions);
    expect(result.failing).toEqual([]);
    expect(result.allowed).toHaveLength(1);
    expect(result.allowed[0]).toMatchObject({ name: "sharp", exceptionReason: "dev tooling" });
  });

  it("flags the package again when its license string changes", () => {
    const result = applyExceptions([finding("sharp", "GPL-3.0")], exceptions);
    expect(result.allowed).toEqual([]);
    expect(result.failing).toHaveLength(1);
  });

  it("keeps other packages failing", () => {
    const other = finding("other", "Apache-2.0 AND LGPL-3.0-or-later");
    const result = applyExceptions([other, finding("sharp", "Apache-2.0 AND LGPL-3.0-or-later")], exceptions);
    expect(result.failing).toEqual([other]);
    expect(result.allowed.map((a) => a.name)).toEqual(["sharp"]);
  });
});
