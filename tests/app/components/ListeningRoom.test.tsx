import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../src/app/api/client.js";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { ListeningRoom, ListeningRoomView, loadEntries } from "../../../src/app/screens/ShopFloor/ListeningRoom.js";

const ID_A = "AAAAAAAAAAAAAAAA";
const ID_B = "BBBBBBBBBBBBBBBB";
const ID_C = "CCCCCCCCCCCCCCCC";

const detail = (id: string, title: string, status: "cleared" | "arriving" = "cleared"): RecordDetail =>
  ({
    id,
    artist: "An Artist",
    title,
    year: 1925,
    style: "Blues",
    status,
    sleeve: { title, performers: "", personnel: [], year: 1925, label: null, catalogNumber: "1234", recorded: null, crate: "blues" },
  }) as unknown as RecordDetail;

const fakeApi = (songs: Record<string, unknown>, records: Record<string, RecordDetail>) => ({
  sharedSong: vi.fn(async (id: string) => {
    if (!(id in songs)) throw new ApiError("status", "gone", 404);
    return { id, project: songs[id] };
  }),
  record: vi.fn(async (id: string) => {
    const r = records[id];
    if (r === undefined) throw new ApiError("status", "gone", 404);
    return r;
  }),
});

describe("ListeningRoom", () => {
  it("hides when empty: renders nothing and issues no request", () => {
    const api = fakeApi({}, {});
    expect(renderToStaticMarkup(createElement(ListeningRoom, { ids: [], api }))).toBe("");
    expect(api.sharedSong).not.toHaveBeenCalled();
    expect(api.record).not.toHaveBeenCalled();
  });

  it("renders nothing while loading", () => {
    const api = fakeApi({}, {});
    expect(renderToStaticMarkup(createElement(ListeningRoom, { ids: [ID_A], api }))).toBe("");
  });

  it("renders nothing when every id fails", async () => {
    const api = fakeApi({ [ID_B]: { recordId: "gone" }, [ID_C]: {} }, {});
    const entries = await loadEntries([ID_A, ID_B, ID_C], api);
    expect(entries).toEqual([]);
    expect(renderToStaticMarkup(createElement(ListeningRoomView, { phase: "none", entries }))).toBe("");
  });

  it("shows only entries whose song and record both load, in list order, each linking to the song", async () => {
    const api = fakeApi(
      { [ID_A]: { recordId: "r1" }, [ID_B]: { recordId: "r2" }, [ID_C]: { recordId: "r3" } },
      { r1: detail("r1", "First Tune"), r3: detail("r3", "Third Tune"), r2: detail("r2", "Sealed Tune", "arriving") },
    );
    const entries = await loadEntries([ID_A, ID_B, ID_C], api);
    expect(entries.map((e) => e.id)).toEqual([ID_A, ID_C]);
    const html = renderToStaticMarkup(createElement(ListeningRoomView, { phase: "ready", entries }));
    expect(html).toContain(`href="#/song/${ID_A}"`);
    expect(html).toContain(`href="#/song/${ID_C}"`);
    expect(html).not.toContain(ID_B);
    expect(html).toContain("Made in the shop from First Tune");
    expect(html.indexOf("First Tune")).toBeLessThan(html.indexOf("Third Tune"));
    expect(html).not.toContain("<button");
  });
});
