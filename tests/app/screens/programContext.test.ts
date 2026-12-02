import { describe, expect, it } from "vitest";
import { emptyBank } from "../../../src/app/audio/padBank";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { LaneModel } from "../../../src/app/lib/seance";
import { programContextOf } from "../../../src/app/screens/SeanceTable/programContext";

const track = {} as never;
const lanes: LaneModel[] = [
  { type: "stem", kind: "voice", label: "Voice", track },
  { type: "withheld", kind: "band", label: "Band" },
  { type: "reference", kind: "original", label: "The record", track } as unknown as LaneModel,
];
const project = { scenes: [emptyScene("A"), null], banks: [emptyBank("bank-1", "Bank A")] };

// The literal Table built before the lift.
const oldLiteral = (p: typeof project, ls: readonly LaneModel[]) => ({
  scenes: p.scenes,
  banks: p.banks,
  lanes: ls.filter((l) => l.kind !== "original").map((l) => ({ kind: l.kind, label: l.label, greyed: l.type === "withheld" })),
  hasOriginal: ls.some((l) => l.kind === "original" && l.type !== "withheld"),
});

describe("programContextOf", () => {
  it("returns what the old literal produced", () => {
    expect(programContextOf(project, lanes)).toEqual(oldLiteral(project, lanes));
  });

  it("drops the original from lanes, greys withheld ones, and notes the original", () => {
    const ctx = programContextOf(project, lanes);
    expect(ctx.lanes).toEqual([
      { kind: "voice", label: "Voice", greyed: false },
      { kind: "band", label: "Band", greyed: true },
    ]);
    expect(ctx.hasOriginal).toBe(true);
    expect(ctx.scenes).toBe(project.scenes);
    expect(ctx.banks).toBe(project.banks);
  });

  it("has no original when it is withheld or absent", () => {
    expect(programContextOf(project, [{ type: "withheld", kind: "original", label: "x" }]).hasOriginal).toBe(false);
    expect(programContextOf(project, []).hasOriginal).toBe(false);
  });
});
