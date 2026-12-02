// song-sharing task 2.3: songs the starter builders make pass the Identifier_Shape check unchanged.
// Validates: Requirements 11.6, 4.5.
// The builders live in ./starterSongs (shared with the Worker test, tests/worker/starterSongsPost.test.ts).
import { describe, expect, it } from "vitest";
import { parseProjectText, serializeProject } from "../../../src/app/audio/projectSchema";
import { canonicalizeSharedProject } from "../../../src/app/audio/sharedProject";
import { RECORDS, build, identifiers, withoutFreeText } from "./starterSongs";
const CASES = RECORDS.flatMap((r) =>
  [1, 2, 3, 5, 8].flatMap((take) =>
    [false, true].flatMap((userPatch) => [false, true].map((guest) => ({ r, take, userPatch, guest }))),
  ),
);

describe("starter songs are shareable", () => {
  for (const c of CASES) {
    const name = `${c.r.id} take ${c.take}${c.userPatch ? " +user patch" : ""}${c.guest ? " +guest" : ""}`;
    it(name, () => {
      const project = build(c.r.id, c.r.input, c.take, c);
      // The builder's own output is a valid Project.
      const own = parseProjectText(serializeProject(project), c.r.id);
      expect(own.ok).toBe(true);

      const result = canonicalizeSharedProject(project, () => null);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Identifier_Fields keep their values; only Free_Text_Fields may differ.
      expect(identifiers(result.project)).toEqual(identifiers(project));
      expect(withoutFreeText(result.project)).toEqual(withoutFreeText(project));

      // The Canonical_Text is accepted by parseProjectText.
      const parsed = parseProjectText(serializeProject(result.project), c.r.id);
      expect(parsed.ok).toBe(true);
    });
  }

  it("covers guests; a Starter writes no synth part, so it embeds no patch", () => {
    // better-songs R4.2: the Starter writes no synth part, so no Patch is used and none is embedded.
    const withBoth = build(RECORDS[0]!.id, RECORDS[0]!.input, 1, { userPatch: true, guest: true });
    expect(withBoth.patches).toEqual([]);
    expect(withBoth.guests).toHaveLength(1);
  });
});
