// Song_Page (song-sharing 8.2 to 8.6, 8.8, 8.9, 8.11 to 8.14): loading, refusal and ready text, no AudioContext
// before Play, no storage write before "Make your own from this", and that button at, below and past the cap.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { ApiError } from "../../../src/app/api/index.js";
import { addSong, emptyShelf, SHELF_CAP } from "../../../src/app/audio/shelf";
import { serializeProject } from "../../../src/app/audio/projectSchema";
import { initialProject } from "../../../src/app/lib/projectState";
import { createLocalStore } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/storageKeys";
import { shelfKey, songKey } from "../../../src/app/lib/shelfStore";
import {
  loadSongPage,
  makeYourOwn,
  SONG_LOADING,
  SONG_NEUTRAL_NAME,
  SONG_NOT_SAVED,
  SONG_SHELF_FULL,
  SONG_UNAVAILABLE,
  SongPageScreen,
} from "../../../src/app/screens/SongPage/SongPage";

const record = (id: string, title: string, status: RecordDetail["status"] = "cleared"): RecordDetail => ({
  id,
  artist: "Test Artist",
  title,
  year: 1925,
  style: "Hot Jazz",
  status,
  stems: [
    { kind: "voice", format: "mp3", bytes: 1, url: `/audio/${id}/voice` },
    { kind: "band", format: "mp3", bytes: 1, url: `/audio/${id}/band` },
  ],
  sleeve: {
    title,
    performers: "Test Artist and His Orchestra",
    personnel: ["A. Player"],
    year: 1925,
    label: "Test Label",
    catalogNumber: "1234",
    recorded: "1925-03-02",
    crate: "hot-jazz",
  },
  credit: `Test Artist, ${title} (1925)`,
  archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/" },
});

const project = initialProject("r1", 100);
const wire = JSON.parse(serializeProject(project)) as unknown;

function memoryStorage(failWrites = false): StorageLike & { map: Map<string, string>; sets: string[] } {
  const map = new Map<string, string>();
  const sets: string[] = [];
  return {
    map,
    sets,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failWrites) throw new Error("quota");
      sets.push(k);
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe("loadSongPage", () => {
  const api = (over: Partial<{ project: unknown; records: Record<string, RecordDetail> }> = {}) => ({
    sharedSong: vi.fn(async (id: string) => ({ id, project: over.project ?? wire })),
    record: vi.fn(async (id: string) => {
      const r = (over.records ?? { r1: record("r1", "Cleared Title") })[id];
      if (r === undefined) throw new ApiError("status", "gone", 404);
      return r;
    }),
  });

  it("loads the song then the host record, checking the record id against the Project's own", async () => {
    const a = api();
    const out = await loadSongPage(a, "abc");
    expect(out.host.id).toBe("r1");
    expect(out.guests).toEqual([]);
    expect(a.sharedSong).toHaveBeenCalledWith("abc", undefined);
    expect(a.record).toHaveBeenCalledWith("r1", undefined);
  });

  it("fails on a refused song, a Project that does not parse, a missing record and an arriving record", async () => {
    const refused = { sharedSong: vi.fn().mockRejectedValue(new ApiError("status", "x", 404)), record: vi.fn() };
    await expect(loadSongPage(refused, "abc")).rejects.toBeDefined();
    await expect(loadSongPage(api({ project: { recordId: "r1" } }), "abc")).rejects.toBeDefined();
    await expect(loadSongPage(api({ records: {} }), "abc")).rejects.toBeDefined();
    await expect(loadSongPage(api({ records: { r1: record("r1", "T", "arriving") } }), "abc")).rejects.toBeDefined();
  });
});

describe("the Song_Page text", () => {
  const html = (view: Parameters<typeof SongPageScreen>[0]["view"], note?: string): string =>
    renderToStaticMarkup(createElement(SongPageScreen, note === undefined ? { view } : { view, note }));
  const ready = { kind: "ready" as const, page: { project, host: record("r1", "Cleared Title"), guests: [record("g1", "Guest Title")] } };

  it("shows the loading sentence", () => {
    expect(html({ kind: "loading" })).toContain(SONG_LOADING);
  });

  it("says one thing when unavailable, with a link to the shop floor", () => {
    const h = html({ kind: "unavailable" });
    expect(h).toContain("This song isn&#x27;t available.");
    expect(SONG_UNAVAILABLE).toBe("This song isn't available.");
    expect(h).toContain('href="#/"');
    expect(h).not.toContain("Cleared Title");
  });

  it("shows the heading, credits, archive credit, and a distinct Why it's free link per record", () => {
    const h = html(ready);
    expect(h).toMatch(/<h1[^>]*tabindex="-1"[^>]*>A song from Cleared Title<\/h1>/);
    expect(h).toContain("Test Artist and His Orchestra");
    expect(h).toContain('<p class="sp-credits">Test Artist and His Orchestra · 1925</p>');
    expect(h).not.toContain("A. Player");
    expect(h).toContain('href="https://adp.library.ucsb.edu/"');
    expect(h).toContain("UCSB Library, Discography of American Historical Recordings");
    expect(h).toMatch(/href="#\/record\/r1"[^>]*>Why it(?:&#x27;|’|&rsquo;)s free<span class="sr-only"> for Cleared Title/);
    expect(h).toMatch(/href="#\/record\/g1"[^>]*>Why it(?:&#x27;|’|&rsquo;)s free<span class="sr-only"> for Guest Title/);
    expect(h).toContain("Make your own from this");
    expect(h).toContain("Play");
    expect(h).not.toContain("Test Label");
    expect(h).not.toContain("<img");
  });

  it("shows the Section_Strip with one cell per Section, or the empty sentence for a Project with none", () => {
    expect(html(ready)).toContain("This song has no sections yet.");
    const withSong = { ...project, song: [{ sceneIndex: 0, bars: 8 }, { sceneIndex: 0, bars: 4 }] };
    const h = html({ kind: "ready", page: { project: withSong, host: record("r1", "Cleared Title"), guests: [] } });
    expect(h).not.toContain("This song has no sections yet.");
    expect(h.match(/<li class="sstrip-cell/g)).toHaveLength(2);
    // The control names are the same with the strip present.
    expect(h).toMatch(/class="spt-btn spt-play"[^>]*>Play</);
    expect(h).toMatch(/class="spt-btn spt-stop"[^>]*>Stop</);
    expect(h).toContain("Make your own from this");
    expect(h).toMatch(/>Why it(?:&#x27;|’|&rsquo;)s free</);
  });

  it("gives the page's own controls the 44 px classes and a visible focus outline", () => {
    const h = html(ready);
    expect(h).toMatch(/class="btn btn-brass sp-make"/);
    expect(h).toMatch(/class="btn btn-ghost sp-link"/);
    const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
    const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find((m) => m[1]!.includes(".sp-make") && m[1]!.includes(".sp-link"));
    expect(rule?.[2]).toMatch(/min-width:\s*44px/);
    expect(rule?.[2]).toMatch(/min-height:\s*44px/);
    // These two take their focus ring from the app-wide :focus-visible rule; nothing in songpage.css removes it.
    const base = readFileSync("src/app/styles/base.css", "utf8");
    expect(base).toMatch(/:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--amber\)/);
    expect(css).not.toMatch(/\.(?:sp-make|sp-link)[^{]*\{[^}]*outline:\s*(?:none|0)\b/);
  });

  it("shows the refusal note beside the button", () => {
    expect(html(ready, SONG_SHELF_FULL)).toContain("The shelf is full. Delete a song to make room.");
  });
});

describe("before any gesture", () => {
  const realCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
  let ctor: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    ctor = vi.fn();
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;
  });
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = realCtx;
  });

  it("creates no AudioContext and writes no storage while the page renders", () => {
    const storage = memoryStorage();
    const g = globalThis as { localStorage?: unknown };
    const realStorage = g.localStorage;
    g.localStorage = storage;
    try {
      renderToStaticMarkup(
        createElement(SongPageScreen, { view: { kind: "ready", page: { project, host: record("r1", "T"), guests: [] } } }),
      );
    } finally {
      g.localStorage = realStorage;
    }
    expect(ctor).not.toHaveBeenCalled();
    expect(storage.sets).toEqual([]);
  });
});

describe("Make your own from this", () => {
  it("writes nothing until called, then adds a neutral-named song and makes it the Active_Song", () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage, () => 1000);
    expect(storage.sets).toEqual([]);
    const out = makeYourOwn(store, project, 1000);
    expect(out).toEqual({ ok: true, hostId: "r1", songId: "s1" });
    const shelf = store.loadShelf("r1").shelf;
    expect(shelf.active).toBe("s1");
    expect(shelf.songs.map((s) => s.name)).toEqual([SONG_NEUTRAL_NAME]);
    expect(storage.map.has(songKey("r1", "s1"))).toBe(true);
    expect(storage.map.has(shelfKey("r1"))).toBe(true);
  });

  it("below the cap, the new song becomes active ahead of the existing ones", () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage, () => 1);
    let shelf = emptyShelf("r1");
    for (let i = 0; i < SHELF_CAP - 1; i += 1) {
      const a = addSong(shelf, { name: `Song ${i}`, take: null, form: null, bars: 0, editedAt: 1 });
      if (!a.ok) throw new Error("setup");
      shelf = a.shelf;
      expect(store.createSong(shelf, a.id, project)).toBe("ok");
    }
    const out = makeYourOwn(store, project, 2);
    expect(out.ok).toBe(true);
    const after = store.loadShelf("r1").shelf;
    expect(after.songs).toHaveLength(SHELF_CAP);
    expect(after.active).toBe(out.ok ? out.songId : "");
  });

  it("at the cap, adds nothing and says the shelf is full", () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage, () => 1);
    let shelf = emptyShelf("r1");
    for (let i = 0; i < SHELF_CAP; i += 1) {
      const a = addSong(shelf, { name: `Song ${i}`, take: null, form: null, bars: 0, editedAt: 1 });
      if (!a.ok) throw new Error("setup");
      shelf = a.shelf;
      store.createSong(shelf, a.id, project);
    }
    const before = [...storage.map.entries()];
    const out = makeYourOwn(store, project, 2);
    expect(out).toEqual({ ok: false, message: "The shelf is full. Delete a song to make room." });
    expect([...storage.map.entries()]).toEqual(before);
  });

  it("with a store that cannot write, says so and adds nothing", () => {
    const failing = memoryStorage(true);
    const out = makeYourOwn(createLocalStore(failing, () => 1), project, 2);
    expect(out).toEqual({ ok: false, message: SONG_NOT_SAVED });
    expect(SONG_NOT_SAVED).toBe("This browser would not save the song.");
    expect(failing.map.size).toBe(0);
    expect(makeYourOwn(createLocalStore(null, () => 1), project, 2)).toEqual({ ok: false, message: SONG_NOT_SAVED });
  });
});
