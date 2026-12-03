// song-timing part 5 (R1.10, R2.13, R3.13): Share sends the same Project as the file export, with the table's live
// tempo. After a starter at 118 the stored Project still says 90 (currentProject does not carry the table tempo), so
// the séance hands Share projectWithLiveTempo(currentProject(), state.tempo), as it does for the file.
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { parseProjectText } from "../../../../src/app/audio/projectSchema";
import { clampTempo, projectWithLiveTempo } from "../../../../src/app/lib/projectState";
import { ShareControl, shareProjectText } from "../../../../src/app/screens/SeanceTable/ShareControl";
import { RECORDS, build } from "../../audio/starterSongs";
import { findAll, mount } from "../../components/hookHarness";

/** A starter Take as the séance holds it: built at 118, with the stored Project tempo still at 90. */
const starterAt118 = () => {
  const input = { ...RECORDS[0]!.input, tempo: 118 };
  const file = build("rec-1", input, 1, { userPatch: false, guest: false });
  return { stored: { ...file, tempo: 90 }, tableTempo: file.tempo };
};

describe("Share keeps the live tempo (song-timing 5)", () => {
  it("a share made after a starter at 118 sends tempo 118", async () => {
    const { stored, tableTempo } = starterAt118();
    expect(tableTempo).toBe(118);
    const shareSong = vi.fn(async (_text: string) => ({ id: "AbCdEfGhIjKlMnOp" }));
    const m = mount(ShareControl, {
      projectText: () => shareProjectText(projectWithLiveTempo(stored, tableTempo)),
      api: { shareSong },
      announce: () => undefined,
    });
    const share = findAll(m.tree(), (t, p) => t === "button" && String(p["className"] ?? "").includes("primary"))[0]!;
    await (share.props["onClick"] as () => Promise<void>)();
    expect(shareSong).toHaveBeenCalledTimes(1);
    const sent = parseProjectText(shareSong.mock.calls[0]![0]);
    expect(sent.ok).toBe(true);
    if (sent.ok) expect(sent.project.tempo).toBe(118);
  });

  it("gives the clamped live tempo and leaves every other field as it was", () => {
    const { stored } = starterAt118();
    fc.assert(
      fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), (tempo) => {
        const out = projectWithLiveTempo(stored, tempo);
        expect(out.tempo).toBe(clampTempo(tempo));
        expect({ ...out, tempo: stored.tempo }).toEqual(stored);
      }),
      { numRuns: 100 },
    );
  });

  it("the séance builds the file export and the Share text from the same helper", () => {
    const src = readFileSync("src/app/screens/SeanceTable/SeanceTable.tsx", "utf8");
    expect(src).toMatch(/\(\) => projectWithLiveTempo\(project\.currentProject\(\), state\.tempo\)/);
    expect(src).toMatch(/<ShareControl projectText=\{\(\) => shareProjectText\(projectWithLiveTempo\(project\.currentProject\(\), state\.tempo\)\)\}/);
    expect(src).not.toMatch(/shareProjectText\(project\.currentProject\(\)\)/);
  });
});
