// P123: the Song_Id is a pure function of the Canonical_Text, and is safe in a URL and a hash.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import { SONG_ID_PATTERN, canonicalizeSharedProject, songId } from "../../src/app/audio/sharedProject.js";
import { projectFile } from "./generators.js";

const RUNS = { numRuns: 100 };

/** A real Canonical_Text: a generated Project, canonicalized, then serialized. Null when the Project is refused. */
function canonicalText(p: Parameters<typeof canonicalizeSharedProject>[0]): string | null {
  const c = canonicalizeSharedProject(p, () => null);
  return c.ok ? serializeProject(c.project) : null;
}

const texts = (): fc.Arbitrary<string> =>
  fc.oneof(
    projectFile().map((p) => canonicalText(p) ?? serializeProject(p)),
    fc.string(),
    fc.string({ unit: "binary" }),
  );

describe("P123 Song_Id", () => {
  it("P123 Property 1: the same Canonical_Text gives the same id, different text gives a different id", async () => {
    // **Validates: Requirements 3.1, 3.2, 3.3, 11.1**
    await fc.assert(
      fc.asyncProperty(texts(), texts(), async (a, b) => {
        const [a1, a2, b1] = [await songId(a), await songId(a), await songId(b)];
        expect(a2).toBe(a1);
        if (a === b) expect(b1).toBe(a1);
        else expect(b1).not.toBe(a1);
      }),
      RUNS,
    );
  }, 60_000);

  it("P123 Property 1: a canonicalized Project's id is unchanged by canonicalizing again", async () => {
    // **Validates: Requirements 3.1, 3.2, 11.1**
    await fc.assert(
      fc.asyncProperty(projectFile(), async (p) => {
        const once = canonicalizeSharedProject(p, () => null);
        if (!once.ok) return;
        const twice = canonicalizeSharedProject(once.project, () => null);
        expect(twice.ok).toBe(true);
        if (!twice.ok) return;
        expect(await songId(serializeProject(twice.project))).toBe(await songId(serializeProject(once.project)));
      }),
      RUNS,
    );
  }, 60_000);

  it("P123 Property 2: the id is 16 characters of A-Z a-z 0-9 - _ and survives URL and hash encoding", async () => {
    // **Validates: Requirements 3.1, 3.5**
    await fc.assert(
      fc.asyncProperty(texts(), async (t) => {
        const id = await songId(t);
        expect(id).toMatch(SONG_ID_PATTERN);
        expect(encodeURIComponent(id)).toBe(id);
        expect(decodeURIComponent(id)).toBe(id);
      }),
      RUNS,
    );
  }, 60_000);

  it("P123: the id of the empty text is a fixed, well-formed value", async () => {
    // **Validates: Requirements 3.1, 3.2**
    // SHA-256("") = e3b0c44298fc1c14..., whose first 12 bytes in base64url are "47DEQpj8HBSa-_TI".
    expect(await songId("")).toBe("47DEQpj8HBSa-_TI");
  });
});
