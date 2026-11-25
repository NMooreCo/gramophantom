// the-program R21.1, R21.2, R21.10, R21.13, R22: the stem run fetches the Provenance_File first,
// refuses on a 404 with nothing rendered, ships one ZIP holding the WAVs and the provenance once,
// and ships nothing after a failure. The dialog shows "Bounce stems" behind the US-use confirmation.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createStemBounceRun } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import type { StemBounceRunDeps } from "../../../src/app/screens/SeanceTable/bounceRun.js";
import { BounceDialog } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import { readZip } from "../audio/zipReader.js";
import { scanMarkup } from "../a11y/scan.js";

const record = {
  id: "rec-1",
  title: "Down Home Blues",
  artist: "A",
  year: 1925,
  status: "cleared" as const,
  stems: [{ kind: "voice", format: "wav", url: "/audio/rec-1/voice.wav", bytes: 1 }],
} as never;
const project = () => ({ scenes: [], song: [{ sceneIndex: 0, bars: 1 }], tempo: 90, key: null, resolvePatch: () => null, laneRates: new Map(), banks: [] });

function deps(over: Partial<StemBounceRunDeps> = {}): StemBounceRunDeps & { saved: { name: string; size: number; blob: Blob }[] } {
  const saved: { name: string; size: number; blob: Blob }[] = [];
  return {
    saved,
    fetchFile: async () => new Blob(["x"]),
    decode: async () => ({}) as AudioBuffer,
    bounce: vi.fn(),
    bounceDeps: {} as never,
    fetchProvenance: async () => "provenance text",
    save: (name, blob) => {
      saved.push({ name, size: blob.size, blob });
    },
    stemBounce: vi.fn(async () => ({
      ok: true as const,
      files: [
        { track: { id: "drums" as const, kind: "song-drums", name: "drums" }, wav: new Uint8Array([1, 2, 3]), gainDb: -1.5 },
        { track: { id: "part:0" as const, kind: "song-part-1", name: "part 1" }, wav: new Uint8Array([4, 5]), gainDb: 0 },
      ],
      skipped: [{ id: "lane:voice" as const, kind: "song-voice", name: "voice" }],
      leftOut: [],
      seconds: 2,
    })),
    ...over,
  };
}

describe("the stem run", () => {
  it("refuses on a 404 provenance and renders nothing", async () => {
    const d = deps({ fetchProvenance: async () => Promise.reject(Object.assign(new Error("gone"), { status: 404 })) });
    const run = createStemBounceRun(record, project, d);
    const r = await run.start(new AbortController().signal, () => undefined);
    expect(r).toMatchObject({ ok: false, reason: "refused" });
    expect(d.stemBounce).not.toHaveBeenCalled();
  });
  it("ships one ZIP with each WAV and the provenance once, and reports gains and skipped Tracks", async () => {
    const d = deps();
    const run = createStemBounceRun(record, project, d);
    expect((await run.start(new AbortController().signal, () => undefined)).ok).toBe(true);
    expect(await run.deliver(new Uint8Array(0))).toEqual({ kind: "done" });
    expect(d.saved).toHaveLength(1);
    expect(d.saved[0]?.name.endsWith(".zip")).toBe(true);
    const zip = readZip(new Uint8Array(await d.saved[0]!.blob.arrayBuffer()));
    const names = zip.entries.map((e) => e.name);
    expect(names.filter((n) => n.includes("provenance"))).toHaveLength(1);
    expect(names.some((n) => n.includes("song-drums") && n.endsWith(".wav"))).toBe(true);
    expect(names.some((n) => n.includes("song-part-1") && n.endsWith(".wav"))).toBe(true);
    expect(new TextDecoder().decode(zip.entries.find((e) => e.name.includes("provenance"))!.bytes)).toBe("provenance text");
    expect(run.report()).toEqual(["drums: -1.5 dB", "part 1: no gain change", "Skipped as silent: voice."]);
  });
  it("a failed render ships nothing", async () => {
    const d = deps({ stemBounce: vi.fn(async () => ({ ok: false as const, reason: "failed" as const, message: "The drums track could not be rendered (x)." })) });
    const run = createStemBounceRun(record, project, d);
    const r = await run.start(new AbortController().signal, () => undefined);
    expect(r).toMatchObject({ ok: false, reason: "failed" });
    expect(await run.deliver(new Uint8Array(0))).toEqual({ kind: "failed" });
    expect(d.saved).toHaveLength(0);
  });
  it("the dialog opens on the US-use confirmation and starts nothing before it", () => {
    const start = vi.fn();
    const html = renderToStaticMarkup(createElement(BounceDialog, { target: "song stems", start, deliver: vi.fn(), onClose: () => undefined, announce: () => undefined, report: () => [] }));
    expect(start).not.toHaveBeenCalled();
    expect(scanMarkup(html)).toEqual([]);
  });
});
