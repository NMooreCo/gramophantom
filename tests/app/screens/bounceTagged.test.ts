// song-shelf R10.1, R10.5: a bounce that is given a Song_Tag puts it in every file name
// (song, stems, zip, provenance, scene), and the table passes the Active_Song's tag.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { BounceDeps } from "../../../src/app/engine/bounce";
import { songTag } from "../../../src/app/audio/songTag";
import { bounceFileName } from "../../../src/app/screens/SeanceTable/bounceFileName";
import { createBounceRun, createStemBounceRun } from "../../../src/app/screens/SeanceTable/bounceRun";
import type { BounceRecord, BounceRunDeps, StemBounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun";
import { readZip } from "../audio/zipReader";

const TAG = songTag("Late Night", 3, 40);

const record = {
  id: "r1",
  status: "cleared",
  title: "Some Title",
  artist: "Some Artist",
  year: 1925,
  stems: [{ kind: "voice", format: "wav", bytes: 1, url: "/audio/r1/voice.wav" }],
} as unknown as BounceRecord;

const project = () => ({ scenes: [], song: [], tempo: 90, key: null, resolvePatch: () => null, laneRates: new Map<string, number | null>(), banks: [] });

function baseDeps(saved: { name: string; data: Blob }[]): BounceRunDeps {
  return {
    fetchFile: async () => new Blob(["x"]),
    decode: async () => ({}) as AudioBuffer,
    bounce: async () => ({ ok: true, wav: new Uint8Array([1]), seconds: 1, gainDb: 0 }),
    bounceDeps: {} as BounceDeps,
    fetchProvenance: async () => "provenance text",
    save: (name, data) => {
      saved.push({ name, data });
    },
  };
}

describe("tagged bounce names", () => {
  it("the tag is lower case and ends in the take", () => {
    expect(TAG).toBe("late-night-take-3");
  });

  it("names the song bounce and its provenance with the tag", async () => {
    const saved: { name: string; data: Blob }[] = [];
    const run = createBounceRun(record, { kind: "song" }, project, baseDeps(saved), TAG);
    expect(await run.deliver(new Uint8Array([1]))).toEqual({ kind: "done" });
    expect(saved[0]?.name).toBe(bounceFileName(record, "song", TAG));
    expect(saved[0]?.name).toContain(`song-${TAG}.wav`);
    expect(saved[1]?.name).toContain(`provenance-${TAG}.txt`);
  });

  it("names the scene bounce with the tag", async () => {
    const saved: { name: string; data: Blob }[] = [];
    const run = createBounceRun(record, { kind: "scene", sceneIndex: 2 }, project, baseDeps(saved), TAG);
    await run.deliver(new Uint8Array([1]));
    expect(saved[0]?.name).toContain(`scene-c-${TAG}.wav`);
  });

  it("names the stems zip, each stem and the provenance with the tag", async () => {
    const saved: { name: string; data: Blob }[] = [];
    const d: StemBounceRunDeps = {
      ...baseDeps(saved),
      stemBounce: vi.fn(async () => ({
        ok: true as const,
        files: [{ track: { id: "drums" as const, kind: "song-drums", name: "drums" }, wav: new Uint8Array([1, 2]), gainDb: 0 }],
        skipped: [],
        leftOut: [],
        seconds: 1,
      })),
    };
    const run = createStemBounceRun(record, project, d, TAG);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    expect(await run.deliver(new Uint8Array(0))).toEqual({ kind: "done" });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toContain(`song-stems-${TAG}.zip`);
    const zip = readZip(new Uint8Array(await saved[0]!.data.arrayBuffer()));
    const names = zip.entries.map((e) => e.name);
    expect(names.some((n) => n.includes(`song-drums-${TAG}`) && n.endsWith(".wav"))).toBe(true);
    expect(names.some((n) => n.includes(`provenance-${TAG}`) && n.endsWith(".txt"))).toBe(true);
  });

  it("SeanceTable passes the Active_Song's tag to both runs", () => {
    const src = readFileSync("src/app/screens/SeanceTable/SeanceTable.tsx", "utf8");
    expect(src).toMatch(/realBounceRunDeps\(\),\s*activeSongTag\(\)/);
    expect(src).toMatch(/realStemBounceRunDeps\(\),\s*activeSongTag\(\)/);
    expect(src).toMatch(/songTag\(row\?\.name \?\? "Song 1", row\?\.take \?\? null, 40\)/);
  });
});
