import { describe, expect, it } from "vitest";
import { exportReducer, initialExportState } from "../../../src/app/lib/exportSheet.js";
import type { ExportAction, ExportState, StemChoice } from "../../../src/app/lib/exportSheet.js";
import { retryFile, runExport } from "../../../src/app/screens/ExportSheet/runExport.js";
import type { ExportDeps } from "../../../src/app/screens/ExportSheet/runExport.js";

const choices: StemChoice[] = [
  { kind: "voice", label: "Voice", url: "/audio/r/voice.wav", bytes: 1 },
  { kind: "band", label: "Band", url: "/audio/r/band.wav", bytes: 1 },
];

const err404 = Object.assign(new Error("not found"), { status: 404 });

interface Rig {
  deps: ExportDeps;
  state: () => ExportState;
  provenanceCalls: string[];
  stemCalls: string[];
  saved: { name: string; data: Blob }[];
  act: (a: ExportAction) => void;
}

function rig(opts: { provenance?: () => Promise<string>; stem?: (url: string) => Promise<Blob> } = {}): Rig {
  let state = initialExportState;
  const r: Rig = {
    provenanceCalls: [],
    stemCalls: [],
    saved: [],
    state: () => state,
    act: (a) => {
      state = exportReducer(state, a);
    },
    deps: undefined as unknown as ExportDeps,
  };
  r.deps = {
    record: { id: "r", artist: "Test Artist", title: "Test Title", year: 1925 },
    choices,
    getState: () => state,
    dispatch: r.act,
    fetchProvenance: (id) => {
      r.provenanceCalls.push(id);
      return (opts.provenance ?? (() => Promise.resolve("the provenance text")))();
    },
    fetchStem: (url) => {
      r.stemCalls.push(url);
      return (opts.stem ?? (() => Promise.resolve(new Blob(["wav"]))))(url);
    },
    save: (name, data) => {
      r.saved.push({ name, data });
    },
  };
  return r;
}

function confirmed(r: Rig) {
  r.act({ type: "toggle", kind: "voice" });
  r.act({ type: "toggle", kind: "band" });
  r.act({ type: "start" });
  r.act({ type: "confirm" });
}

describe("runExport", () => {
  it("makes no call before confirm", async () => {
    const r = rig();
    r.act({ type: "toggle", kind: "voice" });
    r.act({ type: "start" });
    await runExport(r.deps);
    expect(r.provenanceCalls).toHaveLength(0);
    expect(r.stemCalls).toHaveLength(0);
    expect(r.saved).toHaveLength(0);
  });

  it("makes zero calls after a decline", async () => {
    const r = rig();
    r.act({ type: "toggle", kind: "voice" });
    r.act({ type: "start" });
    r.act({ type: "decline" });
    await runExport(r.deps);
    expect(r.provenanceCalls).toHaveLength(0);
    expect(r.stemCalls).toHaveLength(0);
    expect(r.saved).toHaveLength(0);
  });

  it("saves provenance first, then each stem in order", async () => {
    const r = rig();
    confirmed(r);
    await runExport(r.deps);
    expect(r.saved.map((s) => s.name.endsWith(".txt"))).toEqual([true, false, false]);
    expect(r.stemCalls).toEqual(choices.map((c) => c.url));
    expect(r.state().phase).toBe("finished");
  });

  it("a 404 on provenance means no saves and no stem requests", async () => {
    const r = rig({ provenance: () => Promise.reject(err404) });
    confirmed(r);
    await runExport(r.deps);
    expect(r.saved).toHaveLength(0);
    expect(r.stemCalls).toHaveLength(0);
    expect(r.state().phase).toBe("refused");
  });

  it("saves the provenance bytes equal to the response text", async () => {
    const text = "Source: https://example.org\nRule: recording-1925 \u00e9";
    const r = rig({ provenance: () => Promise.resolve(text) });
    confirmed(r);
    await runExport(r.deps);
    const first = r.saved[0]!;
    expect(new Uint8Array(await first.data.arrayBuffer())).toEqual(new TextEncoder().encode(text));
  });

  it("a failed stem keeps earlier saves and retry fetches that stem only", async () => {
    let failBand = true;
    const r = rig({
      stem: (url) => (url.includes("band") && failBand ? Promise.reject(new Error("net")) : Promise.resolve(new Blob(["wav"]))),
    });
    confirmed(r);
    await runExport(r.deps);
    expect(r.saved).toHaveLength(2); // provenance + voice
    expect(r.state().files.band).toEqual({ state: "failed", retry: true });

    failBand = false;
    const provBefore = r.provenanceCalls.length;
    const stemsBefore = r.stemCalls.length;
    await retryFile(r.deps, "band");
    expect(r.stemCalls.slice(stemsBefore)).toEqual(["/audio/r/band.wav"]);
    expect(r.provenanceCalls).toHaveLength(provBefore);
    expect(r.saved).toHaveLength(3);
    expect(r.state().files.band).toEqual({ state: "done" });
  });

  it("a 404 on a stem offers no retry", async () => {
    const r = rig({ stem: (url) => (url.includes("band") ? Promise.reject(err404) : Promise.resolve(new Blob(["wav"]))) });
    confirmed(r);
    await runExport(r.deps);
    expect(r.state().files.band).toEqual({ state: "failed", retry: false });
    const calls = r.stemCalls.length;
    await retryFile(r.deps, "band");
    expect(r.stemCalls).toHaveLength(calls);
  });
});
