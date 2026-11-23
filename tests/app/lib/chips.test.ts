import { describe, expect, it } from "vitest";
import {
  allPressed,
  listRecords,
  matchesChips,
  pressChip,
  type ChipRecord,
  type ChipState,
} from "../../../src/app/lib/chips.js";

const NONE: ChipState = { crate: null, stems: [] };
const rec = (id: string, crate: string, kinds: string[] | undefined): ChipRecord => ({ id, crate, kinds });

const records = [
  rec("a", "blues", ["voice", "band"]),
  rec("b", "blues", ["band"]),
  rec("c", "hot-jazz", ["band", "instrument-piano"]),
  rec("d", "hot-jazz", ["voice"]),
  rec("e", "old-time", []),
  rec("f", "old-time", undefined),
  rec("g", "old-time", ["something-else"]),
];
const ids = (s: ChipState) => listRecords(records, s).map((r) => r.id);

describe("chips", () => {
  it("All lists every record", () => {
    expect(ids(NONE)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });

  it("a crate chip lists that crate", () => {
    expect(ids({ crate: "blues", stems: [] })).toEqual(["a", "b"]);
  });

  it("voice, band and instrumental chips", () => {
    expect(ids({ crate: null, stems: ["voice"] })).toEqual(["a", "d"]);
    expect(ids({ crate: null, stems: ["band"] })).toEqual(["a", "b", "c"]);
    expect(ids({ crate: null, stems: ["instrumental"] })).toEqual(["b", "c"]);
  });

  it("stem chips combine with each other and with a crate", () => {
    expect(ids({ crate: null, stems: ["voice", "band"] })).toEqual(["a"]);
    expect(ids({ crate: "hot-jazz", stems: ["band"] })).toEqual(["c"]);
  });

  it("a record with unknown, empty or unrecognised kinds matches no stem chip", () => {
    for (const chip of ["voice", "band", "instrumental"] as const) {
      for (const id of ["e", "f", "g"]) {
        const r = records.find((x) => x.id === id)!;
        expect(matchesChips(r, { crate: null, stems: [chip] })).toBe(false);
      }
    }
  });

  it("a crate is exclusive: pressing another replaces it", () => {
    const s1 = pressChip(NONE, { type: "crate", key: "blues" });
    const s2 = pressChip(s1, { type: "crate", key: "hot-jazz" });
    expect(s2.crate).toBe("hot-jazz");
  });

  it("stem chips are independent of each other and of the crate", () => {
    let s = pressChip(NONE, { type: "crate", key: "blues" });
    s = pressChip(s, { type: "stem", chip: "voice" });
    s = pressChip(s, { type: "stem", chip: "band" });
    expect(s).toEqual({ crate: "blues", stems: ["voice", "band"] });
    s = pressChip(s, { type: "stem", chip: "voice" });
    expect(s).toEqual({ crate: "blues", stems: ["band"] });
  });

  it("pressing a pressed chip unpresses it", () => {
    const c = pressChip(pressChip(NONE, { type: "crate", key: "blues" }), { type: "crate", key: "blues" });
    expect(c).toEqual(NONE);
    const s = pressChip(pressChip(NONE, { type: "stem", chip: "band" }), { type: "stem", chip: "band" });
    expect(s).toEqual(NONE);
  });

  it("All clears everything", () => {
    const s: ChipState = { crate: "blues", stems: ["voice", "band"] };
    expect(pressChip(s, { type: "all" })).toEqual(NONE);
  });

  it("All is pressed exactly when nothing else is", () => {
    expect(allPressed(NONE)).toBe(true);
    expect(allPressed({ crate: "blues", stems: [] })).toBe(false);
    expect(allPressed({ crate: null, stems: ["voice"] })).toBe(false);
  });
});
