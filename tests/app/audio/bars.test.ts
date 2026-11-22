import { describe, expect, it } from "vitest";
import { barSeconds, scheduledPlaybackSeconds, stretchedSeconds } from "../../../src/app/audio/bars";

describe("bars", () => {
  it("barSeconds(120) is 2", () => {
    expect(barSeconds(120)).toBe(2);
  });

  it("stretchedSeconds divides by the rate", () => {
    expect(stretchedSeconds(3, 1.5)).toBe(2);
  });

  it("scheduledPlaybackSeconds is bars x 240 / tempo / rate", () => {
    expect(scheduledPlaybackSeconds(4, 120, 1)).toBe(8);
    expect(scheduledPlaybackSeconds(2, 120, 2)).toBe(2);
  });
});
