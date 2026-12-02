import { describe, expect, it } from "vitest";
import { songPlayerOptionsOf } from "../../../src/app/screens/SeanceTable/songPlayerOptions.js";
import type { SongPlayerLive } from "../../../src/app/screens/SeanceTable/songPlayerOptions.js";

const live = {
  current: {
    song: [],
    scenes: [],
    applyNow: () => undefined,
    table: {} as SongPlayerLive["table"],
    voiceLane: "voice",
    bandLane: null,
    laneKinds: ["voice", "band"],
    bankIds: ["a"],
  } as SongPlayerLive,
};

describe("songPlayerOptionsOf", () => {
  const options = songPlayerOptionsOf(live, () => undefined);

  it("returns the player's options and nothing else", () => {
    expect(Object.keys(options).sort()).toEqual(
      ["announce", "applyNow", "band", "dropMutes", "getScenes", "getSong", "table", "voiceLane"].sort(),
    );
  });

  it("passes no Intro or Ending", () => {
    const keys = Object.keys(options).map((k) => k.toLowerCase());
    expect(keys.some((k) => k.includes("intro") || k.includes("ending"))).toBe(false);
  });

  it("reads the live values at call time", () => {
    expect(options.voiceLane?.()).toBe("voice");
    expect([...(options.dropMutes?.().lanes ?? [])]).toEqual(["band"]);
    live.current = { ...live.current, voiceLane: null };
    expect(options.voiceLane?.()).toBeNull();
  });
});
