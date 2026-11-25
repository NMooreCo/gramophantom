import { describe, expect, it } from "vitest";
import { createSpiritsStore, spiritKinds, spiritsFor, spiritsStatusText } from "../../../src/app/lib/useSpirits.js";

const stems = (...kinds: string[]) => ({ stems: kinds.map((kind) => ({ kind, format: "mp3", bytes: 1, url: "/audio/x" })) });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("spiritKinds", () => {
  it("orders voice, band, instruments, dedupes and drops other kinds", () => {
    expect(spiritKinds([{ kind: "instrument-piano" }, { kind: "clean" }, { kind: "band" }, { kind: "voice" }, { kind: "voice" }])).toEqual([
      "voice",
      "band",
      "instrument-piano",
    ]);
    expect(spiritKinds(undefined)).toEqual([]);
  });
});

describe("spirits store", () => {
  it("runs at most 4 requests at once and skips arriving and cached records", async () => {
    let live = 0;
    let peak = 0;
    const calls: string[] = [];
    const store = createSpiritsStore({
      fetchRecord: async (id) => {
        calls.push(id);
        live += 1;
        peak = Math.max(peak, live);
        await tick();
        live -= 1;
        return stems("voice");
      },
    });
    const ids = Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, status: "cleared" }));
    store.enqueueAll([...ids, { id: "soon", status: "arriving" }, ids[0] as { id: string; status: string }]);
    expect(store.getSnapshot().outstanding).toBe(true);
    expect(spiritsStatusText(store.getSnapshot(), true)).toBe("Checking the spirits, 0 of 10");
    expect(spiritsStatusText(store.getSnapshot(), false)).toBeNull();
    for (let i = 0; i < 500 && store.getSnapshot().outstanding; i += 1) await tick();
    expect(peak).toBe(4);
    expect(calls).toHaveLength(10);
    expect(store.getSnapshot().outstanding).toBe(false);
    expect(spiritsFor(store.getSnapshot(), "r3")).toEqual(["voice"]);
  });

  it("a failed request leaves no kinds", async () => {
    const store = createSpiritsStore({ fetchRecord: () => Promise.reject(new Error("no")) });
    store.enqueue({ id: "a", status: "cleared" });
    await tick();
    expect(store.getSnapshot().cache.get("a")).toBe("failed");
    expect(spiritsFor(store.getSnapshot(), "a")).toBeUndefined();
  });
});
