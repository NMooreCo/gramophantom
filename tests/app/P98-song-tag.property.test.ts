// Feature: song-shelf, Property 98: Song_Tags are safe, short and distinct by take.
// **Validates: Requirements 10.1, 10.2, 10.3, 10.6**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { KIND_MAX, bounceKind, songTag } from "../../src/app/audio/songTag";
import { exportFileName } from "../../src/app/lib/fileName";
import { bounceDeliver } from "../../src/app/screens/SeanceTable/bounceDeliver";

const RUNS = { numRuns: 200 };

const names = fc.oneof(
  fc.string({ maxLength: 120 }),
  fc.string({ unit: "binary", maxLength: 120 }),
  fc.string({ unit: "grapheme", maxLength: 80 }),
  fc.constantFrom("", "   ", "---", "Ünïcödé", "日本語の曲", "a\u0000b\u001fc", "CON", "x".repeat(200)),
);
const takes = fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 9999 }));
const tracks = fc.stringMatching(/^[a-z0-9]{1,14}$/);
const bases = fc.oneof(
  fc.constantFrom("song", "song-stems", "provenance", "scene-a"),
  tracks.map((t) => `song-${t}`),
);

describe("P98: Song_Tag", () => {
  it("makes a kind that is short, safe, keeps the base and passes exportFileName unchanged", () => {
    fc.assert(
      fc.property(names, takes, bases, (name, take, base) => {
        const max = KIND_MAX - base.length - 1;
        const tag = songTag(name, take, max);
        const kind = bounceKind(base, tag);
        expect(kind.length).toBeLessThanOrEqual(KIND_MAX);
        expect(kind.startsWith(`${base}-`)).toBe(true);
        expect(kind.slice(base.length + 1)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        const file = exportFileName({ artist: "A", title: "T", year: "1925", kind }, ".wav");
        expect(file.endsWith(` - ${kind}.wav`)).toBe(true);
        if (take !== null) expect(kind.endsWith(`-take-${take}`)).toBe(true);
      }),
      RUNS,
    );
  });

  it("is pure and gives different tags for different takes on one name", () => {
    fc.assert(
      fc.property(names, takes, takes, bases, (name, a, b, base) => {
        const max = KIND_MAX - base.length - 1;
        expect(songTag(name, a, max)).toBe(songTag(name, a, max));
        if (a !== b) {
          expect(songTag(name, a, max)).not.toBe(songTag(name, b, max));
          expect(bounceKind(base, songTag(name, a, max))).not.toBe(bounceKind(base, songTag(name, b, max)));
        }
      }),
      RUNS,
    );
  });

  it("uses 'song' when the name reduces to nothing", () => {
    expect(songTag("", null, 40)).toBe("song");
    expect(songTag("!!! ---", 3, 40)).toBe("song-take-3");
  });

  it("leaves the Provenance_File text and the bounce audio unchanged by a tag", async () => {
    const record = { id: "r", artist: "Test Artist", title: "Test Title", year: 1925 };
    await fc.assert(
      fc.asyncProperty(names, takes, fc.string({ maxLength: 200 }), async (name, take, text) => {
        const run = async (tag: string | undefined) => {
          const saved: { name: string; data: Blob }[] = [];
          const out = await bounceDeliver({
            record,
            target: "song",
            wav: new Blob(["RIFF-audio"]),
            fetchProvenance: () => Promise.resolve(text),
            save: (n, data) => {
              saved.push({ name: n, data });
            },
            songTag: tag,
          });
          expect(out).toEqual({ kind: "done" });
          return { wav: await saved[0]!.data.text(), prov: await saved[1]!.data.text(), names: saved.map((s) => s.name) };
        };
        const plain = await run(undefined);
        const tagged = await run(songTag(name, take, 40));
        expect(tagged.prov).toBe(plain.prov);
        expect(tagged.prov).toBe(text);
        expect(tagged.wav).toBe(plain.wav);
        expect(tagged.names).toHaveLength(2);
      }),
      RUNS,
    );
  });
});
