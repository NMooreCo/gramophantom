// mixing-desk task 4.5 (R8.1 to R8.11, R8.15): mixed and dry stems on the stand-in contexts. The two-channel
// stand-in fakes its right channel, so these tests check plumbing (which files, how many channels, how long,
// which strip the file went through), not the pan law or the Room's sound.
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { roomTailSeconds } from "../../../src/app/audio/roomImpulse.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { BOUNCE_SAMPLE_RATE, bounceLimit } from "../../../src/app/engine/bounce.js";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../../src/app/engine/bounce.js";
import { ALL_SILENT_MESSAGE, stemBounce } from "../../../src/app/engine/stemBounce.js";
import type { StemBounceResult } from "../../../src/app/engine/stemBounce.js";
import { depsWithCalls, parseWav } from "./deskBounceHelpers.js";
import type { Call } from "./deskBounceHelpers.js";
import { StandInBuffer } from "./standInAudio.js";

const IDS: MixTrackId[] = ["lane:voice", "lane:band", "drums"];
const hooks = { onProgress: () => undefined };
const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

function tone(seconds: number, hz: number, amp: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * BOUNCE_SAMPLE_RATE));
  for (let i = 0; i < data.length; i++) data[i] = amp * Math.sin((2 * Math.PI * hz * i) / BOUNCE_SAMPLE_RATE);
  return new StandInBuffer(1, data.length, BOUNCE_SAMPLE_RATE, [data]) as unknown as AudioBuffer;
}

function scenes(): SceneSlot[] {
  const scene = emptyScene("A");
  const pattern = scene.pattern.map((row) => [...row]);
  for (const s of [0, 4, 8, 12]) (pattern[0] as boolean[])[s] = true;
  return [{ ...scene, pattern }, null, null, null, null, null, null, null];
}

const SONG: Song = [
  { sceneIndex: 0, bars: 1, overrides: { transition: "riser" } },
  { sceneIndex: 0, bars: 1 },
];

function inputFor(mix: DeskMix | null, dry = false, over: Partial<BounceInput> = {}): BounceInput {
  return {
    target: { kind: "song" },
    song: SONG,
    scenes: scenes(),
    tempo: 120,
    key: null,
    resolvePatch: () => null,
    stems: new Map([["voice", tone(4, 220, 0.3)], ["band", tone(4, 330, 0.3)]]),
    laneRates: new Map(),
    credits,
    ...(mix === null ? {} : { desk: { mix, ids: IDS, ...(dry ? { dry } : {}) } }),
    ...over,
  };
}

async function run(input: BounceInput, calls: Call[] = []): Promise<Extract<StemBounceResult, { ok: true }>> {
  const r = await stemBounce(input, depsWithCalls(calls), hooks);
  if (!r.ok) throw new Error(`refused: ${r.reason} ${r.message}`);
  return r;
}
const ids = (r: Extract<StemBounceResult, { ok: true }>): string[] => r.files.map((f) => f.track.id);
const fileOf = (r: Extract<StemBounceResult, { ok: true }>, id: string) => {
  const f = r.files.find((x) => x.track.id === id);
  if (f === undefined) throw new Error(`no file for ${id}`);
  return f;
};

describe("the default Mix", () => {
  it("writes the same files and bytes with no desk, a default desk, and a default desk with dry on", async () => {
    const none = await run(inputFor(null));
    expect(ids(none)).toEqual(expect.arrayContaining(["lane:voice", "lane:band", "drums", "transitions"]));
    for (const dry of [false, true]) {
      const r = await run(inputFor(DEFAULT_MIX, dry));
      expect(ids(r)).toEqual(ids(none));
      expect(r.skipped).toEqual(none.skipped);
      r.files.forEach((f, i) => {
        expect(f.wav).toEqual(none.files[i]!.wav);
        expect(f.gainDb).toBe(none.files[i]!.gainDb);
      });
    }
  });

  it("ignores the Master_Level and the Room_Choice in every file", async () => {
    const none = await run(inputFor(null));
    const r = await run(inputFor({ ...DEFAULT_MIX, master: 6, room: "dance-hall" }));
    r.files.forEach((f, i) => expect(f.wav).toEqual(none.files[i]!.wav));
  });
});

describe("Silent_Strips", () => {
  const reasons: [string, DeskMix, string][] = [
    ["muted", withStrip(DEFAULT_MIX, "lane:voice", { mute: true }), "muted"],
    ["level at minus infinity", withStrip(DEFAULT_MIX, "lane:voice", { level: Number.NEGATIVE_INFINITY }), "level at minus infinity"],
    ["solo on another strip", withStrip(DEFAULT_MIX, "lane:band", { solo: true }), "solo on another strip"],
  ];
  for (const dry of [false, true]) {
    for (const [name, mix, text] of reasons) {
      it(`${dry ? "dry" : "mixed"}: ${name} writes no file and lists the Track with its reason`, async () => {
        const r = await run(inputFor(mix, dry));
        const gone = name === "solo on another strip" ? ["lane:voice", "drums"] : ["lane:voice"];
        for (const id of gone) {
          expect(ids(r)).not.toContain(id);
          expect(r.skipped.find((t) => t.id === id)?.reason).toBe(text);
        }
        expect(ids(r)).toContain("lane:band");
        expect(ids(r)).toContain("transitions");
      });
    }
  }

  it("lists a Track that plays nothing without a reason", async () => {
    const r = await run(inputFor(null, false, { stems: new Map([["voice", tone(4, 220, 0.3)]]) }));
    expect(r.skipped.every((t) => t.reason === undefined)).toBe(true);
  });

  it("refuses with the all-silent message when every Track is a Silent_Strip", async () => {
    let mix = DEFAULT_MIX;
    for (const id of IDS) mix = withStrip(mix, id, { mute: true });
    const r = await stemBounce(inputFor(mix, false, { song: [{ sceneIndex: 0, bars: 1 }] }), depsWithCalls([]), hooks);
    expect(r).toEqual({ ok: false, reason: "empty", message: ALL_SILENT_MESSAGE });
  });
});

describe("channels and levels", () => {
  const pan = withStrip(DEFAULT_MIX, "lane:voice", { pan: 50 });

  it("mixed: only the panned Track's file is stereo", async () => {
    const calls: Call[] = [];
    const r = await run(inputFor(pan), calls);
    for (const f of r.files) expect(parseWav(f.wav).channels).toBe(f.track.id === "lane:voice" ? 2 : 1);
    expect(r.files).toHaveLength(calls.length);
    expect(calls.filter((c) => c.channels === 2)).toHaveLength(1);
  });

  it("mixed stereo file has the same INFO fields and a header of 2 channels at 24 bits", async () => {
    const r = await run(inputFor(pan));
    const w = parseWav(fileOf(r, "lane:voice").wav);
    const m = parseWav(fileOf(r, "lane:band").wav);
    expect([w.channels, w.rate, w.bits]).toEqual([2, BOUNCE_SAMPLE_RATE, 24]);
    expect(Object.keys(w.info).sort()).toEqual(Object.keys(m.info).sort());
    expect(w.info.INAM).toBe(`${credits.title} (${fileOf(r, "lane:voice").track.name})`);
  });

  it("dry: every file is mono and equal to the default-mix file, whatever the Level, Pan, Room and Master", async () => {
    const none = await run(inputFor(null));
    const wild = { ...withStrip(withStrip(pan, "lane:band", { level: -9, send: 80 }), "drums", { level: 6 }), master: 6, room: "picture-palace" as const };
    const calls: Call[] = [];
    const r = await run(inputFor(wild, true), calls);
    expect(ids(r)).toEqual(ids(none));
    r.files.forEach((f, i) => expect(f.wav).toEqual(none.files[i]!.wav));
    expect(calls.every((c) => c.channels === undefined)).toBe(true);
  });

  it("dry with a mute: the other files still equal the default-mix files", async () => {
    const none = await run(inputFor(null));
    const r = await run(inputFor(withStrip(withStrip(DEFAULT_MIX, "lane:voice", { mute: true }), "drums", { level: 6 }), true));
    for (const f of r.files) expect(f.wav).toEqual(fileOf(none, f.track.id).wav);
  });

  it("scales a quiet file by no gain and a loud one down only", async () => {
    const loud = { ...withStrip(DEFAULT_MIX, "lane:voice", { pan: 50, level: 6 }) };
    const r = await run(inputFor(loud, false, { stems: new Map([["voice", tone(4, 220, 0.9)], ["band", tone(4, 330, 0.01)]]) }));
    expect(fileOf(r, "lane:voice").gainDb).toBeLessThan(0);
    expect(fileOf(r, "lane:band").gainDb).toBe(0);
    const ceiling = 10 ** (-1 / 20);
    const w = parseWav(fileOf(r, "lane:voice").wav);
    for (const ch of w.samples) expect(ch.reduce((p, v) => Math.max(p, Math.abs(v)), 0)).toBeLessThanOrEqual(ceiling + 1e-6);
  });
});

describe("the Room tail per file", () => {
  const room = (r: "parlour" | "dance-hall" | "picture-palace"): DeskMix => ({ ...withStrip(DEFAULT_MIX, "lane:voice", { send: 50 }), room: r });

  it("extends only the file with an audible send, by roomTailSeconds", async () => {
    const calls: Call[] = [];
    const r = await run(inputFor(room("dance-hall")), calls);
    const seconds = r.seconds;
    const voice = parseWav(fileOf(r, "lane:voice").wav);
    expect(voice.channels).toBe(2);
    expect(voice.frames).toBe(Math.ceil((seconds + roomTailSeconds("dance-hall")) * BOUNCE_SAMPLE_RATE));
    for (const id of ["lane:band", "drums", "transitions"]) {
      const w = parseWav(fileOf(r, id).wav);
      expect(w.channels).toBe(1);
      expect(w.frames).toBe(Math.ceil(seconds * BOUNCE_SAMPLE_RATE));
    }
  });

  it("adds no tail in dry mode, or with the Room off", async () => {
    const dry = await run(inputFor(room("parlour"), true));
    const off = await run(inputFor({ ...room("parlour"), room: "off" }));
    for (const r of [dry, off]) for (const f of r.files) expect(parseWav(f.wav).frames).toBe(Math.ceil(r.seconds * BOUNCE_SAMPLE_RATE));
  });

  const long = (bars: number): Song => Array.from({ length: bars }, () => ({ sceneIndex: 0, bars: 1 }));

  it("refuses the whole archive when one file plus its tail passes 600 s, before rendering any file", async () => {
    // 299 one-bar Sections at 120 bpm are 598 s; the longest Room adds 3.6 s to the voice file only.
    const calls: Call[] = [];
    const r = await stemBounce(inputFor(room("picture-palace"), false, { song: long(299) }), depsWithCalls(calls), hooks);
    expect(r).toEqual({ ok: false, reason: "too-long", message: bounceLimit(598 + roomTailSeconds("picture-palace")).message });
    expect(calls).toHaveLength(0);
  });
});

describe("a failed file", () => {
  it("names its Track, ships no files, and stops", async () => {
    let n = 0;
    const base = depsWithCalls([]);
    const deps: BounceDeps = {
      ...base,
      createContext: (length, rate, channels): OfflineContextLike => {
        if (++n === 2) throw new Error("out of memory");
        return base.createContext(length, rate, channels);
      },
    };
    const r = await stemBounce(inputFor(withStrip(DEFAULT_MIX, "lane:voice", { pan: 50 })), deps, hooks);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("failed");
    expect(r.message).toMatch(/^The .+ track could not be rendered \(out of memory\)\. Nothing was saved/);
    expect("files" in r).toBe(false);
    expect(n).toBe(2);
  });
});
