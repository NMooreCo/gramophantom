import { describe, expect, it } from "vitest";
import { FEATURED_SONG_IDS } from "../../../src/app/lib/featuredSongs";
import { SONG_ID_PATTERN } from "../../../src/app/audio/sharedProject";

describe("FEATURED_SONG_IDS", () => {
  it("is empty at first", () => {
    expect(FEATURED_SONG_IDS).toEqual([]);
  });

  it("holds at most 8 ids", () => {
    expect(FEATURED_SONG_IDS.length).toBeLessThanOrEqual(8);
  });

  it("holds only Song_Id-shaped entries", () => {
    for (const id of FEATURED_SONG_IDS) expect(id).toMatch(SONG_ID_PATTERN);
  });

  it("has no duplicates", () => {
    expect(new Set(FEATURED_SONG_IDS).size).toBe(FEATURED_SONG_IDS.length);
  });
});
