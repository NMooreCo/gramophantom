// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MiniPlayerView, miniPlayerShowing } from "../../../src/app/components/MiniPlayer.js";
import { nowPlaying } from "../../../src/app/lib/nowPlaying.js";

// Validates: Requirements 2.15, 2.16, 2.17

const noop = () => {};
const html = () => renderToStaticMarkup(<MiniPlayerView state={nowPlaying.getState()} onToggle={noop} />);
// The App's class logic, as written in App.tsx.
const screenClass = () => (miniPlayerShowing(nowPlaying.getState()) ? "screen has-miniplayer" : "screen");

afterEach(() => {
  nowPlaying.release("preview");
  nowPlaying.release("turntable");
});

describe("mini player", () => {
  it("is absent with no owner", () => {
    expect(html()).toBe("");
    expect(miniPlayerShowing(nowPlaying.getState())).toBe(false);
    expect(screenClass()).toBe("screen");
  });

  it("shows title, controls and names while playing", () => {
    nowPlaying.claim("preview", "rec-1", { title: "Dipper Mouth Blues" });
    const out = html();
    expect(out).toContain("Dipper Mouth Blues");
    expect(out).toContain('aria-label="Pause Dipper Mouth Blues"');
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain("Open record Dipper Mouth Blues");
    expect(out).toContain("<button");
    expect(screenClass()).toBe("screen has-miniplayer");
  });

  it("still shows while paused, with a play control", () => {
    nowPlaying.claim("turntable", "rec-2", { title: "Some Title" });
    nowPlaying.setState("turntable", "paused");
    const out = html();
    expect(out).toContain('aria-label="Play Some Title"');
    expect(out).toContain('aria-pressed="false"');
    expect(miniPlayerShowing(nowPlaying.getState())).toBe(true);
  });

  it("falls back to a generic name when there is no title", () => {
    nowPlaying.claim("preview", "rec-3");
    const out = html();
    expect(out).toContain("Now playing");
    expect(out).toContain("this record");
  });

  it("disappears when the preview ends (release) and the padding class goes", () => {
    nowPlaying.claim("preview", "rec-1", { title: "X" });
    expect(screenClass()).toBe("screen has-miniplayer");
    nowPlaying.release("preview");
    expect(html()).toBe("");
    expect(miniPlayerShowing(nowPlaying.getState())).toBe(false);
    expect(screenClass()).toBe("screen");
  });

  it("ignores a release from a non-owner", () => {
    nowPlaying.claim("turntable", "rec-1", { title: "X" });
    nowPlaying.release("preview");
    expect(miniPlayerShowing(nowPlaying.getState())).toBe(true);
  });
});
