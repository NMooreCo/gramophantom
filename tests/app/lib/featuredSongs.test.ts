import { describe, expect, it } from "vitest";
import { FEATURED_SONG_IDS } from "../../../src/app/lib/featuredSongs";
import { SONG_ID_PATTERN } from "../../../src/app/audio/sharedProject";
describe("FEATURED_SONG_IDS", () => {
  it("holds at most 8 unique Song_Id-shaped entries", () => {
    expect(FEATURED_SONG_IDS.length).toBeLessThanOrEqual(8);
    for (const id of FEATURED_SONG_IDS) expect(id).toMatch(SONG_ID_PATTERN);
    expect(new Set(FEATURED_SONG_IDS).size).toBe(FEATURED_SONG_IDS.length);
  });
});
