import { afterEach, describe, expect, it, vi } from "vitest";
import { nowPlaying } from "../../../src/app/lib/nowPlaying.js";

afterEach(() => {
  nowPlaying.stop();
});

describe("nowPlaying", () => {
  it("starts idle", () => {
    expect(nowPlaying.getState().owner).toBeNull();
  });

  it("claim sets the owner, record and title", () => {
    nowPlaying.claim("preview", "r1", { title: "Down Home Blues" });
    expect(nowPlaying.getState()).toEqual({
      owner: "preview",
      recordId: "r1",
      title: "Down Home Blues",
      state: "playing",
    });
  });

  it("claim stops the previous owner", () => {
    const stop = vi.fn();
    nowPlaying.claim("preview", "r1", { stop });
    nowPlaying.claim("turntable", "r2");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(nowPlaying.getState().owner).toBe("turntable");
  });

  it("claim does not stop a claim for the same owner and record", () => {
    const stop = vi.fn();
    nowPlaying.claim("preview", "r1", { stop });
    nowPlaying.claim("preview", "r1");
    expect(stop).not.toHaveBeenCalled();
  });

  it("a stopping owner that throws does not block the new claim", () => {
    nowPlaying.claim("preview", "r1", {
      stop: () => {
        throw new Error("boom");
      },
    });
    nowPlaying.claim("turntable", "r2");
    expect(nowPlaying.getState().owner).toBe("turntable");
  });

  it("release only works for the current owner and does not call stop", () => {
    const stop = vi.fn();
    nowPlaying.claim("preview", "r1", { stop });
    nowPlaying.release("turntable");
    expect(nowPlaying.getState().owner).toBe("preview");
    nowPlaying.release("preview");
    expect(nowPlaying.getState().owner).toBeNull();
    expect(stop).not.toHaveBeenCalled();
  });

  it("stop calls the owner's stop and goes idle", () => {
    const stop = vi.fn();
    nowPlaying.claim("preview", "r1", { stop });
    nowPlaying.stop();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(nowPlaying.getState().owner).toBeNull();
  });

  it("toggle calls the owner's toggle; setState tracks paused", () => {
    const toggle = vi.fn();
    nowPlaying.claim("turntable", "r1", { toggle });
    nowPlaying.toggle();
    expect(toggle).toHaveBeenCalledTimes(1);
    nowPlaying.setState("turntable", "paused");
    expect(nowPlaying.getState().state).toBe("paused");
    nowPlaying.setState("preview", "playing");
    expect(nowPlaying.getState().state).toBe("paused");
  });

  it("notifies subscribers until they unsubscribe", () => {
    const l = vi.fn();
    const off = nowPlaying.subscribe(l);
    nowPlaying.claim("preview", "r1");
    expect(l).toHaveBeenCalledTimes(1);
    off();
    nowPlaying.stop();
    expect(l).toHaveBeenCalledTimes(1);
  });
});
