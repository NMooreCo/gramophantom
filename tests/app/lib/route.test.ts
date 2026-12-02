import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { exportHash, parseHash, recordHash, seanceHash, songHash } from "../../../src/app/lib/route.js";

describe("the shared song route", () => {
  const id = "AbC_-123456789xyz".slice(0, 16);

  it("opens from #/song/<id> and round-trips", () => {
    expect(id).toHaveLength(16);
    expect(parseHash(`#/song/${id}`)).toEqual({ screen: "song", id });
    expect(parseHash(songHash(id))).toEqual({ screen: "song", id });
  });

  it("reads a percent-encoded id", () => {
    expect(parseHash(`#/song/${id.replace("A", "%41")}`)).toEqual({ screen: "song", id });
  });

  it("treats malformed song links as the shop floor", () => {
    for (const h of [
      `#/song/${id.slice(0, 15)}`, `#/song/${id}x`, `#/song/${id.slice(0, 15)}!`, `#/song/${id.slice(0, 15)}%2F`,
      "#/song/%zz", "#/song/", "#/song", `#/song/${id}/`, `#/song/${id}/x`, `#/song/${id}?x=1`,
    ]) {
      expect(parseHash(h)).toEqual({ screen: "floor" });
    }
  });

  it("round-trips any Song_Id-shaped id", () => {
    fc.assert(fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{16}$/), (x) => {
      expect(parseHash(songHash(x))).toEqual({ screen: "song", id: x });
    }));
  });

  it("leaves record routes unchanged", () => {
    expect(parseHash("#/record/d1-a")).toEqual({ screen: "record", id: "d1-a" });
    expect(parseHash("#/record/d1-a/seance")).toEqual({ screen: "seance", id: "d1-a" });
    expect(parseHash("#/record/d1-a/export")).toEqual({ screen: "export", id: "d1-a" });
  });
});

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

describe("the séance table route", () => {
  it("opens from #/record/<id>/seance and round-trips", () => {
    expect(parseHash("#/record/d1-a/seance")).toEqual({ screen: "seance", id: "d1-a" });
    expect(parseHash(seanceHash("d1-a"))).toEqual({ screen: "seance", id: "d1-a" });
  });

  it("treats malformed séance links as the shop floor", () => {
    for (const h of ["#/record//seance", "#/record/UPPER/seance", "#/record/d1-a/seance/x", "#/record/d1-a/seances", "#/record/d1-a/seance?x=1"]) {
      expect(parseHash(h)).toEqual({ screen: "floor" });
    }
  });
});


describe("the export sheet route", () => {
  it("opens from #/record/<id>/export and round-trips", () => {
    expect(parseHash("#/record/x/export")).toEqual({ screen: "export", id: "x" });
    expect(parseHash(exportHash("d1-a"))).toEqual({ screen: "export", id: "d1-a" });
  });

  it("treats malformed export links as the shop floor", () => {
    for (const h of ["#/record//export", "#/record/UPPER/export", "#/record/-x/export", "#/record/%zz/export", "#/record/d1-a/export/x", "#/record/d1-a/exports", "#/record/d1-a/export?x=1"]) {
      expect(parseHash(h)).toEqual({ screen: "floor" });
    }
  });

  it("round-trips any well-formed id", () => {
    const id = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,99}$/);
    fc.assert(fc.property(id, (x) => {
        expect(parseHash(exportHash(x))).toEqual({ screen: "export", id: x });
      }),
    );
  });
});
