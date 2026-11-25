import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/app/api/client.js";
import { exportReducer, initialExportState } from "../../../src/app/lib/exportSheet.js";
import type { ExportAction } from "../../../src/app/lib/exportSheet.js";
import { NOT_ON_TABLE, runExport } from "../../../src/app/screens/ExportSheet/runExport.js";
import { bounceDeliver } from "../../../src/app/screens/SeanceTable/bounceDeliver.js";
import { bounceFileName } from "../../../src/app/screens/SeanceTable/bounceFileName.js";

const record = { id: "r", artist: "Test Artist", title: "Test Title", year: 1925 };
const wav = new Blob(["RIFF"]);

function rig(provenance: () => Promise<string>) {
  const calls: string[] = [];
  const saved: { name: string; data: Blob }[] = [];
  const deps = {
    record,
    target: "song" as const,
    wav,
    fetchProvenance: (id: string) => {
      calls.push(`fetch:${id}`);
      return provenance();
    },
    save: (name: string, data: Blob) => {
      calls.push(`save:${name}`);
      saved.push({ name, data });
    },
  };
  return { deps, calls, saved };
}

describe("bounceDeliver", () => {
  it("fetches provenance first, then saves the WAV, then the provenance", async () => {
    const r = rig(() => Promise.resolve("the provenance text"));
    const out = await bounceDeliver(r.deps);
    expect(out).toEqual({ kind: "done" });
    expect(r.calls[0]).toBe("fetch:r");
    expect(r.saved[0]).toEqual({ name: bounceFileName(record, "song"), data: wav });
    expect(r.saved[1]?.name.endsWith(".txt")).toBe(true);
    expect(r.calls).toHaveLength(3);
  });

  it("refuses on an ApiError 404 and ships nothing", async () => {
    const r = rig(() => Promise.reject(new ApiError("status", "gone", 404)));
    const out = await bounceDeliver(r.deps);
    expect(out).toEqual({ kind: "refused", message: NOT_ON_TABLE });
    expect(r.saved).toHaveLength(0);
  });

  it("refuses on a plain error with status 404", async () => {
    const r = rig(() => Promise.reject(Object.assign(new Error("nf"), { status: 404 })));
    expect((await bounceDeliver(r.deps)).kind).toBe("refused");
    expect(r.saved).toHaveLength(0);
  });

  it("fails on any other error and ships nothing", async () => {
    const r = rig(() => Promise.reject(new Error("network")));
    expect(await bounceDeliver(r.deps)).toEqual({ kind: "failed" });
    expect(r.saved).toHaveLength(0);
  });

  it("calls fetchProvenance exactly once, with the record id", async () => {
    const r = rig(() => Promise.resolve("p"));
    await bounceDeliver(r.deps);
    expect(r.calls.filter((c) => c.startsWith("fetch:"))).toEqual(["fetch:r"]);
  });

  it("delivers the provenance text unchanged", async () => {
    const text = "  odd\r\nspacing \u00e9\t\n\n";
    const r = rig(() => Promise.resolve(text));
    await bounceDeliver(r.deps);
    expect(await r.saved[1]!.data.text()).toBe(text);
  });

  it("fails when the first save throws and does not save the provenance", async () => {
    const r = rig(() => Promise.resolve("p"));
    const saved: string[] = [];
    const out = await bounceDeliver({
      ...r.deps,
      save: (name) => {
        saved.push(name);
        throw new Error("disk full");
      },
    });
    expect(out).toEqual({ kind: "failed" });
    expect(saved).toHaveLength(1);
  });

  it("fails when the provenance save rejects after the WAV was saved", async () => {
    const r = rig(() => Promise.resolve("p"));
    let n = 0;
    const out = await bounceDeliver({
      ...r.deps,
      save: () => (++n === 2 ? Promise.reject(new Error("blocked")) : undefined),
    });
    expect(out).toEqual({ kind: "failed" });
    expect(n).toBe(2);
  });

  it("saves provenance with the same name and bytes runExport does", async () => {
    const text = "line one\nsource: https://example.org\n\u00e9";
    const b = rig(() => Promise.resolve(text));
    await bounceDeliver(b.deps);

    let state = initialExportState;
    const act = (a: ExportAction) => {
      state = exportReducer(state, a);
    };
    act({ type: "toggle", kind: "voice" });
    act({ type: "start" });
    act({ type: "confirm" });
    const exported: { name: string; data: Blob }[] = [];
    await runExport({
      record,
      choices: [],
      getState: () => state,
      dispatch: act,
      fetchProvenance: () => Promise.resolve(text),
      fetchStem: () => Promise.resolve(new Blob([])),
      save: (name, data) => {
        exported.push({ name, data });
      },
    });
    const theirs = exported.find((f) => f.name.endsWith(".txt"));
    const ours = b.saved[1];
    expect(theirs).toBeDefined();
    expect(ours?.name).toBe(theirs?.name);
    expect(ours?.data.type).toBe(theirs?.data.type);
    expect(new Uint8Array(await ours!.data.arrayBuffer())).toEqual(new Uint8Array(await theirs!.data.arrayBuffer()));
  });
});
