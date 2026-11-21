import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseHash, recordHash } from "../../../src/app/lib/route.js";

describe("parseHash", () => {
  it("opens a record from #/record/<id>", () => {
    expect(parseHash("#/record/d1-a")).toEqual({ screen: "record", id: "d1-a" });
  });

  it("treats everything else as the shop floor", () => {
    for (const h of ["", "#", "#/", "#/record", "#/record/", "#/record/a/b", "#/record/UPPER", "#/record/%zz", "#/record/-x", "#/other/d1-a", "#/record/d1-a?x=1"]) {
      expect(parseHash(h)).toEqual({ screen: "floor" });
    }
  });

  it("round-trips any well-formed id", () => {
    const id = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,99}$/);
    fc.assert(fc.property(id, (x) => {
        expect(parseHash(recordHash(x))).toEqual({ screen: "record", id: x });
      }),
    );
  });

  it("never throws and never yields an id outside the allowed shape", () => {
    fc.assert(
      fc.property(fc.string(), (h) => {
        const r = parseHash(h);
        if (r.screen === "record") expect(r.id).toMatch(/^[a-z0-9][a-z0-9-]{0,99}$/);
      }),
    );
  });
});
