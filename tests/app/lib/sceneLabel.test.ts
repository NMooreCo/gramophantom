import { describe, expect, it } from "vitest";
import { sceneLabel } from "../../../src/app/lib/sceneLabel";

describe("sceneLabel", () => {
  it("reads 'Scene A' for the default name, as text and as accessible name", () => {
    expect(sceneLabel("A", "A")).toEqual({ text: "Scene A", accessibleName: "Scene A" });
    expect(sceneLabel("H", "H")).toEqual({ text: "Scene H", accessibleName: "Scene H" });
  });

  it("shows a renamed Scene's name, with the letter once in the accessible name", () => {
    const l = sceneLabel("Verse", "B");
    expect(l).toEqual({ text: "Verse", accessibleName: "Scene B, Verse" });
    expect(l.accessibleName.match(/B/g)).toHaveLength(1);
  });

  it("keeps a name of <b>x</b> as plain text", () => {
    expect(sceneLabel("<b>x</b>", "C")).toEqual({ text: "<b>x</b>", accessibleName: "Scene C, <b>x</b>" });
  });
});
