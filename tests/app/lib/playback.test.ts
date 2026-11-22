import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { StemInfo } from "../../../src/app/api/index.js";
import {
  announcement,
  audioPath,
  clock,
  initialPlayback,
  needleIsDown,
  playbackReducer,
  versionsOf,
} from "../../../src/app/lib/playback.js";
import type { PlaybackAction, PlaybackState } from "../../../src/app/lib/playback.js";

const stem = (kind: string, format = "mp3"): StemInfo => ({ kind, format, bytes: 1, url: `/audio/x/${kind}?format=${format}` });
const run = (s: PlaybackState, ...actions: PlaybackAction[]) => actions.reduce(playbackReducer, s);
const fresh = () => initialPlayback(true, ["original"]);

describe("dropping and lifting the needle", () => {
  it("drop loads, the audio arriving starts it, lift stops it, drop resumes without reloading", () => {
    let s = run(fresh(), { type: "drop" });
    expect(s.phase).toBe("loading");
    expect(needleIsDown(s)).toBe(true);
    s = run(s, { type: "loaded", duration: 100 });
    expect(s.phase).toBe("playing");
    s = run(s, { type: "time", seconds: 25 });
    expect(s.progress).toBeCloseTo(0.25);
    s = run(s, { type: "lift" });
    expect(s.phase).toBe("paused");
    expect(needleIsDown(s)).toBe(false);
    s = run(s, { type: "drop" });
    expect(s.phase).toBe("playing");
    expect(s.progress).toBeCloseTo(0.25);
  });

  it("lifting while loading keeps the record stopped when the audio arrives", () => {
    const s = run(fresh(), { type: "drop" }, { type: "lift" }, { type: "loaded", duration: 50 });
    expect(s.phase).toBe("paused");
    expect(s.duration).toBe(50);
  });

  it("dropping again while down changes nothing", () => {
    const loading = run(fresh(), { type: "drop" });
    expect(run(loading, { type: "drop" })).toBe(loading);
    const playing = run(loading, { type: "loaded", duration: 10 });
    expect(run(playing, { type: "drop" })).toBe(playing);
  });

  it("finishing lifts the needle, and a new drop plays from the start", () => {
    let s = run(fresh(), { type: "drop" }, { type: "loaded", duration: 10 }, { type: "finished" });
    expect(s.phase).toBe("ended");
    expect(s.progress).toBe(1);
    expect(needleIsDown(s)).toBe(false);
    s = run(s, { type: "drop" });
    expect(s.phase).toBe("playing");
    expect(s.progress).toBe(0);
  });

  it("a failed load shows an error and a new drop tries again", () => {
    let s = run(fresh(), { type: "drop" }, { type: "failed" });
    expect(s.phase).toBe("error");
    s = run(s, { type: "drop" });
    expect(s.phase).toBe("loading");
  });

  it("audio that reports no length is an error", () => {
    expect(run(fresh(), { type: "drop" }, { type: "loaded", duration: 0 }).phase).toBe("error");
  });
});

describe("phases follow the media element", () => {
  it("drop goes straight to playing when the element can already play, else to loading", () => {
    expect(run(fresh(), { type: "drop", canPlay: true }).phase).toBe("playing");
    expect(run(fresh(), { type: "drop", canPlay: false }).phase).toBe("loading");
    expect(run(fresh(), { type: "drop" }).phase).toBe("loading");
    const failed = run(fresh(), { type: "drop" }, { type: "failed" });
    expect(run(failed, { type: "drop", canPlay: true }).phase).toBe("playing");
    const ended = run(fresh(), { type: "drop" }, { type: "loaded", duration: 10 }, { type: "finished" });
    expect(run(ended, { type: "drop", canPlay: true })).toMatchObject({ phase: "playing", progress: 0 });
  });

  it("drop after a lift with no length known waits for the element unless it can play", () => {
    const lifted = run(fresh(), { type: "drop" }, { type: "lift" });
    expect(run(lifted, { type: "drop" }).phase).toBe("loading");
    expect(run(lifted, { type: "drop", canPlay: true }).phase).toBe("playing");
  });

  it("canplay records the length and leaves the needle where it was", () => {
    const loading = run(fresh(), { type: "drop" });
    expect(run(loading, { type: "canplay", duration: 42 })).toMatchObject({ phase: "loading", duration: 42 });
    const paused = run(loading, { type: "lift" });
    expect(run(paused, { type: "canplay", duration: 42 })).toMatchObject({ phase: "paused", duration: 42 });
    const idle = fresh();
    expect(run(idle, { type: "canplay", duration: 42 }).phase).toBe("idle");
  });

  it("canplay without a usable length changes nothing", () => {
    const loading = run(fresh(), { type: "drop" });
    expect(run(loading, { type: "canplay" })).toBe(loading);
    expect(run(loading, { type: "canplay", duration: 0 })).toBe(loading);
    expect(run(loading, { type: "canplay", duration: Number.NaN })).toBe(loading);
    expect(run(loading, { type: "canplay", duration: Number.POSITIVE_INFINITY })).toBe(loading);
  });

  it("playing moves loading to playing and is ignored in every other phase", () => {
    const loading = run(fresh(), { type: "drop" });
    expect(run(loading, { type: "playing" }).phase).toBe("playing");
    const idle = fresh();
    expect(run(idle, { type: "playing" })).toBe(idle);
    const paused = run(loading, { type: "lift" });
    expect(run(paused, { type: "playing" })).toBe(paused);
    const failed = run(loading, { type: "failed" });
    expect(run(failed, { type: "playing" })).toBe(failed);
    const ended = run(loading, { type: "loaded", duration: 5 }, { type: "finished" });
    expect(run(ended, { type: "playing" })).toBe(ended);
  });

  it("waiting returns a playing record to loading, keeping progress, and is ignored otherwise", () => {
    const playing = run(fresh(), { type: "drop" }, { type: "loaded", duration: 100 }, { type: "time", seconds: 40 });
    const waiting = run(playing, { type: "waiting" });
    expect(waiting).toMatchObject({ phase: "loading", duration: 100 });
    expect(waiting.progress).toBeCloseTo(0.4);
    expect(needleIsDown(waiting)).toBe(true);
    expect(run(waiting, { type: "playing" }).phase).toBe("playing");
    const idle = fresh();
    expect(run(idle, { type: "waiting" })).toBe(idle);
    const paused = run(playing, { type: "lift" });
    expect(run(paused, { type: "waiting" })).toBe(paused);
  });

  it("lift keeps progress, from playing and from loading", () => {
    const playing = run(fresh(), { type: "drop" }, { type: "loaded", duration: 100 }, { type: "time", seconds: 60 });
    const lifted = run(playing, { type: "lift" });
    expect(lifted.phase).toBe("paused");
    expect(lifted.progress).toBeCloseTo(0.6);
    const buffering = run(playing, { type: "waiting" }, { type: "lift" });
    expect(buffering.phase).toBe("paused");
    expect(buffering.progress).toBeCloseTo(0.6);
    const idle = fresh();
    expect(run(idle, { type: "lift" })).toBe(idle);
  });

  it("switching version while the needle is down returns to loading, even when buffering", () => {
    const both = initialPlayback(true, ["clean", "dust"]);
    const buffering = run(both, { type: "drop" }, { type: "loaded", duration: 90 }, { type: "waiting" });
    expect(run(buffering, { type: "version", version: "dust" })).toMatchObject({
      version: "dust",
      phase: "loading",
      progress: 0,
      duration: 0,
    });
    const paused = run(both, { type: "drop" }, { type: "lift" });
    expect(run(paused, { type: "version", version: "dust" }).phase).toBe("idle");
  });

  it("a sealed record ignores the new actions too", () => {
    const sealed = initialPlayback(false, ["original"]);
    expect(run(sealed, { type: "drop", canPlay: true })).toBe(sealed);
    expect(run(sealed, { type: "playing" })).toBe(sealed);
    expect(run(sealed, { type: "waiting" })).toBe(sealed);
  });
});

describe("a sealed record", () => {
  it("cannot be dropped on, whatever is sent", () => {
    const sealed = initialPlayback(false, ["original"]);
    expect(run(sealed, { type: "drop" })).toBe(sealed);
    expect(announcement(sealed)).toMatch(/sealed/i);
  });
});

describe("the clean / with dust switch", () => {
  it("is offered only when the API lists both a clean and a dust stem", () => {
    expect(versionsOf(undefined)).toEqual(["original"]);
    expect(versionsOf([])).toEqual(["original"]);
    expect(versionsOf([stem("original")])).toEqual(["original"]);
    expect(versionsOf([stem("original"), stem("clean")])).toEqual(["original"]);
    expect(versionsOf([stem("dust"), stem("voice")])).toEqual(["original"]);
    expect(versionsOf([stem("original"), stem("clean"), stem("dust")])).toEqual(["clean", "dust"]);
  });

  it("ignores a version the record does not offer", () => {
    const s = fresh();
    expect(run(s, { type: "version", version: "dust" })).toBe(s);
  });

  it("switching while playing reloads the other take from the top; while up it waits", () => {
    const both = initialPlayback(true, ["clean", "dust"]);
    const playing = run(both, { type: "drop" }, { type: "loaded", duration: 90 }, { type: "time", seconds: 30 });
    const swapped = run(playing, { type: "version", version: "dust" });
    expect(swapped).toMatchObject({ version: "dust", phase: "loading", progress: 0, duration: 0 });
    const up = run(both, { type: "drop" }, { type: "loaded", duration: 90 }, { type: "lift" }, { type: "version", version: "dust" });
    expect(up).toMatchObject({ version: "dust", phase: "idle", progress: 0, duration: 0 });
  });
});

describe("audioPath", () => {
  it("plays /audio/:id/original for the original, whatever the stems say", () => {
    expect(audioPath("d1-a", "original", undefined)).toBe("/audio/d1-a/original");
    expect(audioPath("d1-a", "original", [stem("original", "wav")])).toBe("/audio/d1-a/original");
  });

  it("takes clean and dust from the API's own urls, preferring mp3", () => {
    const stems = [stem("dust", "wav"), stem("dust", "mp3"), stem("clean", "wav")];
    expect(audioPath("d1-a", "dust", stems)).toBe("/audio/x/dust?format=mp3");
    expect(audioPath("d1-a", "clean", stems)).toBe("/audio/x/clean?format=wav");
    expect(audioPath("d1-a", "clean", [])).toBeNull();
  });
});

describe("state invariants", () => {
  const action: fc.Arbitrary<PlaybackAction> = fc.oneof(
    fc.constant<PlaybackAction>({ type: "drop" }),
    fc.constant<PlaybackAction>({ type: "lift" }),
    fc.constant<PlaybackAction>({ type: "finished" }),
    fc.constant<PlaybackAction>({ type: "failed" }),
    fc.constant<PlaybackAction>({ type: "playing" }),
    fc.constant<PlaybackAction>({ type: "waiting" }),
    fc.boolean().map((canPlay): PlaybackAction => ({ type: "drop", canPlay })),
    fc.double({ noNaN: false }).map((duration): PlaybackAction => ({ type: "canplay", duration })),
    fc.double({ noNaN: false }).map((duration): PlaybackAction => ({ type: "loaded", duration })),
    fc.double({ noNaN: false }).map((seconds): PlaybackAction => ({ type: "time", seconds })),
    fc.constantFrom<PlaybackAction>({ type: "version", version: "clean" }, { type: "version", version: "dust" }),
  );

  it("progress stays within 0 to 1, and a sealed record never leaves idle", () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
        let s = initialPlayback(true, ["clean", "dust"]);
        let sealed = initialPlayback(false, ["original"]);
        for (const a of actions) {
          s = playbackReducer(s, a);
          sealed = playbackReducer(sealed, a);
          expect(s.progress).toBeGreaterThanOrEqual(0);
          expect(s.progress).toBeLessThanOrEqual(1);
          expect(needleIsDown(sealed)).toBe(false);
        }
      }),
    );
  });
});

describe("clock and announcement", () => {
  it("formats seconds as minutes and seconds", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(83.9)).toBe("1:23");
    expect(clock(600)).toBe("10:00");
    expect(clock(-5)).toBe("0:00");
    expect(clock(Number.NaN)).toBe("0:00");
  });

  it("says needle up or down in every phase", () => {
    for (const phase of ["idle", "loading", "playing", "paused", "ended", "error"] as const) {
      expect(announcement({ ...fresh(), phase })).toMatch(/needle|record/i);
    }
    expect(announcement({ ...fresh(), phase: "playing" })).toMatch(/needle down/i);
    expect(announcement({ ...fresh(), phase: "paused" })).toMatch(/needle up/i);
  });
});
