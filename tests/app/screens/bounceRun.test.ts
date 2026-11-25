import { describe, expect, it, vi } from "vitest";
import type { StemInfo } from "../../../src/app/api/index";
import type { BounceDeps, BounceInput } from "../../../src/app/engine/bounce";
import { bounceChoices, bounceOffered, createBounceRun } from "../../../src/app/screens/SeanceTable/bounceRun";
import type { BounceRecord, BounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun";

const stem = (kind: string, format: string, url: string): StemInfo => ({ kind, format, bytes: 1000, url }) as StemInfo;

const stems: StemInfo[] = [
  stem("voice", "wav", "/audio/r1/voice.wav"),
  stem("voice", "mp3", "/audio/r1/voice.mp3"),
  stem("band", "mp3", "/audio/r1/band.mp3"),
  stem("instrument-piano", "wav", "/audio/r1/piano.wav"),
  stem("original", "wav", "/audio/r1/original.wav"),
];

const record: BounceRecord = {
  id: "r1",
  status: "cleared",
  title: "Some Title",
  artist: "Some Artist",
  year: 1925,
  stems,
  sleeve: { personnel: ["A. Player", "B. Player"] },
  archiveCredit: { text: "UCSB Library DAHR", url: "https://adp.library.ucsb.edu/" },
};

const project = {
  scenes: [],
  song: [],
  tempo: 90,
  key: null,
  resolvePatch: () => null,
  laneRates: new Map<string, number | null>(),
};

function fakes(result: Awaited<ReturnType<BounceRunDeps["bounce"]>> = { ok: true, wav: new Uint8Array([1, 2, 3]), seconds: 1, gainDb: 0 }) {
  const fetched: string[] = [];
  const inputs: BounceInput[] = [];
  const saved: { name: string; data: Blob }[] = [];
  const deps: BounceRunDeps = {
    fetchFile: async (url) => {
      fetched.push(url);
      return new Blob([url]);
    },
    decode: async () => ({ duration: 1 }) as unknown as AudioBuffer,
    bounce: async (input) => {
      inputs.push(input);
      return result;
    },
    bounceDeps: {} as BounceDeps,
    fetchProvenance: async () => "provenance text",
    save: (name, data) => {
      saved.push({ name, data });
    },
  };
  return { deps, fetched, inputs, saved };
}

describe("bounceRun", () => {
  it("requests only the offered WAV stems", async () => {
    const f = fakes();
    const run = createBounceRun(record, { kind: "song" }, () => project, f.deps);
    const out = await run.start(new AbortController().signal, () => {});
    expect(out.ok).toBe(true);
    expect([...f.fetched].sort()).toEqual(["/audio/r1/piano.wav", "/audio/r1/voice.wav"]);
    expect([...(f.inputs[0]?.stems.keys() ?? [])].sort()).toEqual(["instrument-piano", "voice"]);
  });

  it("carries the players and the archive credit into the credits", async () => {
    const f = fakes();
    const run = createBounceRun(record, { kind: "scene", sceneIndex: 2 }, () => project, f.deps);
    await run.start(new AbortController().signal, () => {});
    expect(f.inputs[0]?.credits).toEqual({
      title: "Some Title",
      artist: "Some Artist",
      date: "1925",
      players: ["A. Player", "B. Player"],
      archiveCredit: { text: "UCSB Library DAHR", url: "https://adp.library.ucsb.edu/" },
    });
    expect(f.inputs[0]?.target).toEqual({ kind: "scene", sceneIndex: 2 });
  });

  it("delivers the wav and the provenance file after a render", async () => {
    const f = fakes();
    const run = createBounceRun(record, { kind: "scene", sceneIndex: 2 }, () => project, f.deps);
    const out = await run.deliver(new Uint8Array([1, 2, 3]));
    expect(out).toEqual({ kind: "done" });
    expect(f.saved).toHaveLength(2);
    expect(f.saved[0]?.name).toMatch(/\.wav$/);
    expect(f.saved[0]?.name).toContain("scene-c");
    expect(f.saved[0]?.data.type).toBe("audio/wav");
  });

  it("does not render when the abort signal fires while stems load", async () => {
    const f = fakes();
    const controller = new AbortController();
    const bounce = vi.fn(f.deps.bounce);
    const deps: BounceRunDeps = { ...f.deps, bounce, fetchFile: async () => { controller.abort(); return new Blob(); } };
    const out = await createBounceRun(record, { kind: "song" }, () => project, deps).start(controller.signal, () => {});
    expect(out).toMatchObject({ ok: false, reason: "cancelled" });
    expect(bounce).not.toHaveBeenCalled();
  });
});

describe("bounce button visibility", () => {
  it("is shown for a cleared record with a WAV stem", () => {
    expect(bounceOffered(record)).toBe(true);
    expect(bounceChoices(record).map((c) => c.kind)).toEqual(["voice", "instrument-piano"]);
  });

  it("is hidden when the record is not cleared", () => {
    expect(bounceOffered({ ...record, status: "arriving" })).toBe(false);
    expect(bounceOffered({ ...record, status: "locked" })).toBe(false);
  });

  it("is hidden when no WAV stem is offered", () => {
    expect(bounceOffered({ ...record, stems: stems.filter((s) => s.format !== "wav") })).toBe(false);
    expect(bounceOffered({ ...record, stems: [stem("original", "wav", "/audio/r1/original.wav")] })).toBe(false);
    expect(bounceOffered({ ...record, stems: undefined })).toBe(false);
  });
});
