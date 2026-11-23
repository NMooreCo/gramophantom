// Task 11.3: an export outlives its sheet (Requirement 7.8). All I/O is injected.
import { afterEach, describe, expect, it } from "vitest";
import { clearRuns, dispatchRun, getRunView, isRunning, startRun } from "../../../src/app/lib/exportRun.js";
import type { RunIo } from "../../../src/app/lib/exportRun.js";
import type { StemChoice } from "../../../src/app/lib/exportSheet.js";

const record = { id: "r-1", artist: "Test Artist", title: "Test Title", year: 1925 };
const offered: StemChoice[] = [
  { kind: "voice", label: "Voice", url: "/audio/r-1/voice.wav", bytes: 1000 },
  { kind: "band", label: "Band", url: "/audio/r-1/band.wav", bytes: 1000 },
];

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

afterEach(() => clearRuns());

describe("exportRun", () => {
  it("keeps running with no sheet open, then finishes and keeps the files delivered", async () => {
    const gate = deferred<Blob>();
    const saved: string[] = [];
    const said: string[] = [];
    const io: RunIo = {
      fetchProvenance: async () => "provenance text",
      fetchStem: (url, progress) => {
        progress?.(0.5);
        return url.endsWith("voice.wav") ? gate.promise : Promise.resolve(new Blob(["b"]));
      },
      save: (name) => {
        saved.push(name);
      },
      announce: (m) => said.push(m),
    };
    dispatchRun(record.id, { type: "toggle", kind: "voice" });
    dispatchRun(record.id, { type: "toggle", kind: "band" });
    dispatchRun(record.id, { type: "start" });
    const run = startRun(record, offered, io);

    // No sheet is subscribed here: the sheet is closed. The controller still holds the progress.
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(isRunning(record.id)).toBe(true);
    expect(getRunView(record.id).state.files["voice"]).toEqual({ state: "working" });
    expect(getRunView(record.id).state.files["provenance"]).toEqual({ state: "done" });
    expect(getRunView(record.id).progress["voice"]).toBe(0.5);
    expect(saved).toHaveLength(1);

    gate.resolve(new Blob(["v"]));
    await run;
    expect(isRunning(record.id)).toBe(false);
    expect(getRunView(record.id).state.phase).toBe("finished");
    expect(saved).toHaveLength(3);
    expect(said.some((m) => m.includes("3 of 3 files done"))).toBe(true);
  });

  it("clearRuns drops every record's export", () => {
    dispatchRun(record.id, { type: "toggle", kind: "voice" });
    expect(getRunView(record.id).state.selected).toEqual(["voice"]);
    clearRuns();
    expect(getRunView(record.id).state.selected).toEqual([]);
  });

  it("starts no download until the confirmation is showing", async () => {
    let calls = 0;
    const io: RunIo = {
      fetchProvenance: async () => (calls++, ""),
      fetchStem: async () => (calls++, new Blob()),
      save: () => {},
      announce: () => {},
    };
    await startRun(record, offered, io);
    expect(calls).toBe(0);
  });
});
