// Store tests (song-builder task 3.2). Uses a fake StorageLike.
// Requirements: 12.3, 12.5, 17.4
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary";
import {
  PATCHES_KEY,
  PATCHES_SETASIDE_KEY,
  createLocalStore,
  createStore,
  projectKey,
  setAsideKey,
  type StorageLike,
} from "../../../src/app/lib/store";
import { patch, projectFile } from "../generators";

class FakeStorage implements StorageLike {
  data = new Map<string, string>();
  full = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const sampleProject = () => fc.sample(projectFile(), { numRuns: 1, seed: 7 })[0]!;
const samplePatch = () => fc.sample(patch(), { numRuns: 1, seed: 11 })[0]!;

describe("project round trip", () => {
  it("saves and loads any valid project unchanged", () => {
    fc.assert(
      fc.property(projectFile(), (file) => {
        const storage = new FakeStorage();
        const store = createStore(storage);
        expect(store.saveProject(file.recordId, file)).toBe("ok");
        const loaded = store.loadProject(file.recordId);
        expect(loaded.setAside).toBe(false);
        expect(loaded.project).toEqual(JSON.parse(JSON.stringify(file)));
      }),
      { numRuns: 25 },
    );
  });

  it("loads nothing when no project was saved", () => {
    expect(createStore(new FakeStorage()).loadProject("abc")).toEqual({ project: null, setAside: false });
  });
});

describe("a full storage", () => {
  it("returns failed from saveProject and savePatchLibrary without throwing", () => {
    const storage = new FakeStorage();
    storage.full = true;
    const store = createStore(storage);
    const file = sampleProject();
    expect(store.saveProject(file.recordId, file)).toBe("failed");
    expect(store.savePatchLibrary([])).toBe("failed");
  });
});

describe("unreadable projects are set aside", () => {
  it("sets aside corrupt text", () => {
    const storage = new FakeStorage();
    storage.data.set(projectKey("r1"), "{not json");
    const result = createStore(storage).loadProject("r1");
    expect(result).toEqual({ project: null, setAside: true });
    expect(storage.data.get(setAsideKey("r1"))).toBe("{not json");
    expect(storage.data.has(projectKey("r1"))).toBe(false);
  });

  it("sets aside an invalid project", () => {
    const storage = new FakeStorage();
    const raw = JSON.stringify({ format: "gramophantom-project", schemaVersion: 1 });
    storage.data.set(projectKey("r1"), raw);
    const result = createStore(storage).loadProject("r1");
    expect(result).toEqual({ project: null, setAside: true });
    expect(storage.data.get(setAsideKey("r1"))).toBe(raw);
  });

  it("sets aside a project saved under another record id", () => {
    const storage = new FakeStorage();
    const file = { ...sampleProject(), recordId: "other-record" };
    storage.data.set(projectKey("r1"), JSON.stringify(file));
    const result = createStore(storage).loadProject("r1");
    expect(result).toEqual({ project: null, setAside: true });
    expect(storage.data.has(setAsideKey("r1"))).toBe(true);
    expect(storage.data.has(projectKey("r1"))).toBe(false);
  });

  it("still returns null when the set-aside copy cannot be written", () => {
    const storage = new FakeStorage();
    storage.data.set(projectKey("r1"), "garbage");
    storage.full = true;
    expect(createStore(storage).loadProject("r1")).toEqual({ project: null, setAside: true });
  });
});

describe("missing localStorage", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  const expectDead = () => {
    const store = createLocalStore();
    const file = sampleProject();
    expect(store.loadProject("r1")).toEqual({ project: null, setAside: false });
    expect(store.saveProject(file.recordId, file)).toBe("failed");
    expect(store.loadPatchLibrary()).toEqual([]);
    expect(store.savePatchLibrary([])).toBe("failed");
  };

  it("works as an empty store when localStorage is absent", () => {
    Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true });
    expectDead();
  });

  it("works as an empty store when reading localStorage throws", () => {
    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new DOMException("denied", "SecurityError");
      },
      configurable: true,
    });
    expectDead();
  });

  it("createLocalStore(null) is also an empty store", () => {
    const store = createLocalStore(null);
    expect(store.loadPatchLibrary()).toEqual([]);
    expect(store.savePatchLibrary([])).toBe("failed");
  });
});

describe("patch library", () => {
  it("round trips user entries and drops factory entries", () => {
    const storage = new FakeStorage();
    const store = createStore(storage);
    const p = samplePatch();
    const entries: LibraryEntry[] = [
      { id: "mine", patch: p, factory: false },
      { id: "factory-x", patch: p, factory: true },
    ];
    expect(store.savePatchLibrary(entries)).toBe("ok");
    const loaded = store.loadPatchLibrary();
    expect(loaded.map((e) => e.id)).toEqual(["mine"]);
    expect(loaded[0]!.factory).toBe(false);
    expect(loaded[0]!.patch).toEqual(JSON.parse(JSON.stringify(p)));
  });

  it("drops bad entries, duplicate ids and a factory flag in the stored text", () => {
    const storage = new FakeStorage();
    const p = samplePatch();
    storage.data.set(
      PATCHES_KEY,
      JSON.stringify({
        format: "gramophantom-patch-library",
        schemaVersion: 1,
        entries: [
          { id: "good", patch: p, factory: true },
          { id: "bad", patch: { engine: "nope" } },
          { id: "", patch: p },
          { id: "good", patch: p },
          "junk",
        ],
      }),
    );
    const loaded = createStore(storage).loadPatchLibrary();
    expect(loaded.map((e) => e.id)).toEqual(["good"]);
    expect(loaded[0]!.factory).toBe(false);
    expect(storage.data.has(PATCHES_SETASIDE_KEY)).toBe(false);
  });

  it("sets aside an unreadable library", () => {
    for (const raw of ["{oops", JSON.stringify({ format: "other", schemaVersion: 1, entries: [] })]) {
      const storage = new FakeStorage();
      storage.data.set(PATCHES_KEY, raw);
      expect(createStore(storage).loadPatchLibrary()).toEqual([]);
      expect(storage.data.get(PATCHES_SETASIDE_KEY)).toBe(raw);
      expect(storage.data.has(PATCHES_KEY)).toBe(false);
    }
  });

  it("loads empty when nothing was saved", () => {
    expect(createStore(new FakeStorage()).loadPatchLibrary()).toEqual([]);
  });
});
