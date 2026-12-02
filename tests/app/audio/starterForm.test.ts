import { describe, expect, it } from "vitest";
import { planForm, type PassageLength, type Role } from "../../../src/app/audio/starterForm";

function lengths(intro: PassageLength, verse: PassageLength, chorus: PassageLength, brk: PassageLength) {
  return { intro, verse, chorus, break: brk } as Record<Role, PassageLength>;
}

describe("planForm", () => {
  it("default form: Passages 4,8,8,4 give Intro, Verse, Chorus, Break, Verse, Chorus", () => {
    expect(planForm(lengths(4, 8, 8, 4), false).sections).toEqual([
      ["intro", 4],
      ["verse", 8],
      ["chorus", 8],
      ["break", 4],
      ["verse", 8],
      ["chorus", 8],
    ]);
  });

  it("an 8-Bar Intro and Break give 8-Bar Sections", () => {
    expect(planForm(lengths(8, 8, 8, 8), false).sections).toEqual([
      ["intro", 8],
      ["verse", 8],
      ["chorus", 8],
      ["break", 8],
      ["verse", 8],
      ["chorus", 8],
    ]);
  });

  it("blues form: 12-Bar Verse and Chorus give 12-Bar Verses and Choruses", () => {
    expect(planForm(lengths(4, 12, 12, 4), true).sections).toEqual([
      ["intro", 4],
      ["verse", 12],
      ["chorus", 12],
      ["break", 4],
      ["verse", 12],
      ["chorus", 12],
    ]);
  });

  it("blues with misaligned Passages falls back to the default form", () => {
    const expected = [
      ["intro", 4],
      ["verse", 12],
      ["chorus", 8],
      ["break", 4],
      ["verse", 12],
      ["chorus", 8],
    ];
    expect(planForm(lengths(4, 12, 8, 4), true).sections).toEqual(expected);
    expect(planForm(lengths(4, 8, 12, 4), true).sections).toEqual([
      ["intro", 4],
      ["verse", 8],
      ["chorus", 12],
      ["break", 4],
      ["verse", 8],
      ["chorus", 12],
    ]);
  });
});
