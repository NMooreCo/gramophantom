// mixing-desk task 1.1: runs the Frozen_Reference on fixed fixture Projects and returns the bytes it writes.
// Shared by scripts/capture-bounce-goldens.ts (writes the goldens) and frozen-reference.test.ts (checks them).
// No real AudioContext, no clock, no random: every context is the sample-accurate stand-in from ./standInAudio.ts,
// every stem is a sine, and every record detail and provenance text is a fixed string.
import { createHash } from "node:crypto";

import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import type { PadRef } from "../../../src/app/audio/padStepRow.js";
import type { Patch } from "../../../src/app/audio/patchSchema.js";
import type { SynthPart as ScenePart } from "../../../src/app/audio/rollNotes.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import type { GuestEntry } from "../../../src/app/audio/guestEntry.js";
import type { RecordDetail } from "../../../src/app/api/index.js";
import { createMasterChain } from "../../../src/app/engine/masterChain.js";
import { createOfflineDrumKit } from "../../../src/app/engine/offlineDrums.js";
import type { Voice } from "../../../src/app/engine/stretcher.js";
import { createSynthPart } from "../../../src/app/engine/synthVoices.js";
import { bounce, planBounce } from "./frozen/bounceFrozen.js";
import type { BounceDeps, BounceInput, OfflineContextLike } from "./frozen/bounceFrozen.js";
import { stemBounce } from "./frozen/stemBounceFrozen.js";
import { prepareGuests } from "./frozen/guestBounceFrozen.js";
import type { GuestPrepDeps } from "./frozen/guestBounceFrozen.js";
import { StandInBuffer, StandInContext, STAND_IN_RATE as SR } from "./standInAudio.js";

/** The golden file records a hash of every block of this many bytes, so a failure can name where the bytes first differ. */
export const BLOCK_BYTES = 1024;

export interface FrozenOutput {
  project: string;
  file: string;
  bytes: Uint8Array;
}

export interface FileDigest {
  bytes: number;
  sha256: string;
  /** One 8-hex-digit hash per BLOCK_BYTES of the file, concatenated. */
  blocks: string;
}

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export function digestOf(bytes: Uint8Array): FileDigest {
  let blocks = "";
  for (let at = 0; at < bytes.length; at += BLOCK_BYTES) blocks += sha256Hex(bytes.subarray(at, at + BLOCK_BYTES)).slice(0, 8);
  return { bytes: bytes.length, sha256: sha256Hex(bytes), blocks };
}

/** Byte offset of the start of the first block that differs, or null when the file's blocks and length all agree. */
export function firstDifferingBlockOffset(expected: FileDigest, actual: FileDigest): number | null {
  const n = Math.max(expected.blocks.length, actual.blocks.length) / 8;
  for (let i = 0; i < n; i++) {
    if (expected.blocks.slice(i * 8, i * 8 + 8) !== actual.blocks.slice(i * 8, i * 8 + 8)) return i * BLOCK_BYTES;
  }
  return expected.bytes === actual.bytes ? null : Math.min(expected.bytes, actual.bytes);
}

// ---- stand-in audio ----

function tone(seconds: number, hz: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < data.length; i++) {
    const swell = 0.3 + 0.1 * Math.sin((2 * Math.PI * i) / SR);
    data[i] = swell * Math.sin((2 * Math.PI * hz * i) / SR);
  }
  return new StandInBuffer(1, data.length, SR, [data]) as unknown as AudioBuffer;
}

/** A buffer voice on the stand-in: every start() adds one source, every stop() stops them all. */
function standInBufferVoice(ctx: BaseAudioContext, buffer: AudioBuffer): Voice {
  const c = ctx as unknown as StandInContext;
  const out = c.createGain();
  const sources: ReturnType<StandInContext["createBufferSource"]>[] = [];
  return {
    start(at, offset = 0) {
      const s = c.createBufferSource();
      s.buffer = buffer as unknown as StandInBuffer;
      s.connect(out);
      s.start(at, offset);
      sources.push(s);
    },
    stop(at = 0) {
      for (const s of sources) s.stop(at);
    },
    setRate() {},
    position: () => 0,
    connect(dest) {
      out.connect(dest as unknown);
    },
    dispose() {},
  };
}

export function frozenDeps(): BounceDeps {
  return {
    createContext: (length): OfflineContextLike => new StandInContext(length) as unknown as OfflineContextLike,
    createBufferVoice: standInBufferVoice,
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async () => [],
    createSynthPart,
    createOfflineDrumKit,
    createMasterChain,
  };
}

// ---- fixture Projects ----

const TEMPO = 120;
const hooks = { onProgress: () => undefined };
const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player", "Second Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

const patches: Record<string, Patch> = {
  theremin: {
    name: "Fixture Theremin",
    engine: "theremin",
    schemaVersion: 1,
    params: { vibratoRateHz: 5, vibratoDepthCents: 0, portamentoMs: 0, tuneToRecord: 0 },
  },
};

const part = (notes: { pitch: number; step: number; length: number; velocity: number }[]): ScenePart => ({
  patchId: "theremin",
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes,
});

function drums(scene: Scene, hits: readonly (readonly [number, readonly number[]])[]): Scene {
  const pattern = scene.pattern.map((row) => [...row]);
  for (const [voice, steps] of hits) for (const s of steps) (pattern[voice] as boolean[])[s] = true;
  return { ...scene, pattern };
}

function padRow(cells: readonly [number, PadRef][]): (PadRef | null)[] {
  const row: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  for (const [step, ref] of cells) row[step] = ref;
  return row;
}

const slots = (...scenes: Scene[]): SceneSlot[] => [...scenes, ...Array.from({ length: 8 - scenes.length }, () => null)];

function baseInput(over: Partial<BounceInput>): BounceInput {
  return {
    target: { kind: "song" },
    song: [],
    scenes: [],
    tempo: TEMPO,
    key: null,
    resolvePatch: (id) => patches[id] ?? null,
    stems: new Map([["voice", tone(8, 220)], ["band", tone(8, 330)]]),
    laneRates: new Map(),
    credits,
    ...over,
  };
}

/** Scene A: kick and snare, both lanes, a Theremin part. Scene B: hats and clap, a different Theremin line. */
function sectionScenes(): SceneSlot[] {
  const a = drums(emptyScene("A"), [[0, [0, 4, 8, 12]], [1, [4, 12]]]);
  const b = drums(emptyScene("B"), [[2, [0, 2, 4, 6, 8, 10, 12, 14]], [4, [12]]]);
  return slots(
    { ...a, parts: [part([{ pitch: 60, step: 0, length: 4, velocity: 100 }])] },
    { ...b, parts: [part([{ pitch: 67, step: 4, length: 8, velocity: 90 }])] },
  );
}

const sectionsSong: Song = [
  { sceneIndex: 0, bars: 1, overrides: { transition: "riser" } },
  { sceneIndex: 1, bars: 2, overrides: { transition: "drop" } },
  { sceneIndex: 0, bars: 1, overrides: { transition: "tape-stop" } },
];

function padBank(guest?: { a: string; b: string }): PadBank {
  const bank = emptyBank("b1", "Bank A");
  const pads = [...bank.pads];
  pads[0] = { slice: { lane: "voice", start: 0.5, end: 0.9, ...(guest === undefined ? {} : { record: guest.a }) }, settings: defaultPadSettings(), label: "a" };
  pads[1] = { slice: { lane: "band", start: 1, end: 1.3, ...(guest === undefined ? {} : { record: guest.b }) }, settings: defaultPadSettings(), label: "b" };
  return { ...bank, pads };
}

function padScene(): SceneSlot[] {
  const base = drums(emptyScene("A"), [[0, [0, 8]]]);
  return slots({ ...base, padSteps: padRow([[2, { bank: "b1", pad: 0 }], [6, { bank: "b1", pad: 1 }], [10, { bank: "b1", pad: 0 }], [14, { bank: "b1", pad: 1 }]]) });
}

// ---- guest fixtures: fixed record details and provenance texts, no network ----

const HOST = "frozen-host-record";
const G1 = "frozen-guest-one-aaaa";
const G2 = "frozen-guest-two-bbbb";
const CLOSING = "This is our reading of US law, not legal advice.";
const guests: GuestEntry[] = [
  { id: G1, title: "Fixture Guest One", artist: "Guest Artist One", stems: ["voice"] },
  { id: G2, title: "Fixture Guest Two", artist: "Guest Artist Two", stems: ["band"] },
];
const wavStem = (kind: string) => ({ kind, format: "wav", bytes: 10, url: `/audio/${kind}.wav` });
const detail = (id: string, title: string, artist: string, kind: string): RecordDetail =>
  ({
    id,
    title,
    artist,
    year: 1925,
    style: "blues",
    status: "cleared",
    sleeve: { title, performers: artist, personnel: [], year: 1925, label: null, catalogNumber: null, recorded: null, crate: "blues" },
    credit: artist,
    archiveCredit: { text: "UCSB", url: null },
    stems: [wavStem(kind)],
  }) as RecordDetail;
const provenanceText = (id: string, title: string): string =>
  `Title: ${title}\nArtist: Fixture\nRecord: ${id}\n\nPublic domain in the United States as of January 1, 2026. ${CLOSING}\n`;

function guestDeps(failProvenance: readonly string[]): GuestPrepDeps {
  return {
    fetchRecord: async (id) => (id === G1 ? detail(G1, "Fixture Guest One", "Guest Artist One", "voice") : detail(G2, "Fixture Guest Two", "Guest Artist Two", "band")),
    fetchProvenance: async (id) => {
      if (failProvenance.includes(id)) throw new Error("gone");
      return provenanceText(id, id === HOST ? "Fixture Host" : id === G1 ? "Fixture Guest One" : "Fixture Guest Two");
    },
    fetchFile: async (url) => new Blob([url]),
    decode: async (blob) => tone(3, (await blob.text()).includes("voice") ? 261.63 : 392),
  };
}

// ---- the run ----

const text = (s: string): Uint8Array => new TextEncoder().encode(s);

async function bounceAndStems(impl: FixtureImpl, project: string, input: BounceInput, withStems: boolean): Promise<FrozenOutput[]> {
  const out: FrozenOutput[] = [];
  const deps = frozenDeps();
  const full = await impl.bounce(input, deps, hooks);
  if (!full.ok) throw new Error(`${project}: frozen bounce refused: ${full.reason}`);
  out.push({ project, file: "bounce.wav", bytes: full.wav });
  if (withStems) {
    const stems = await impl.stemBounce(input, deps, hooks);
    if (!stems.ok) throw new Error(`${project}: frozen stem bounce refused: ${stems.reason}`);
    for (const f of stems.files) out.push({ project, file: `stem-${f.track.id.replace(/[^a-z0-9]+/gi, "-")}.wav`, bytes: f.wav });
  }
  return out;
}

/** The code under test: the frozen modules, or the real src modules (mixing-desk task 4.1). */
export interface FixtureImpl {
  bounce: typeof bounce;
  planBounce: typeof planBounce;
  stemBounce: typeof stemBounce;
  prepareGuests: typeof prepareGuests;
}
const FROZEN_IMPL: FixtureImpl = { bounce, planBounce, stemBounce, prepareGuests };

/** Runs the frozen Bounce, Scene Bounce and Stem_Bounce on every fixture Project, in a fixed order. */
export const runFrozenFixtures = (): Promise<FrozenOutput[]> => runFixtures(FROZEN_IMPL);

/** The same fixture Projects, run through any implementation. */
export async function runFixtures(impl: FixtureImpl): Promise<FrozenOutput[]> {
  const out: FrozenOutput[] = [];

  // 1. A Song with several Sections: the full Bounce and every Stem file.
  const scenes = sectionScenes();
  out.push(...(await bounceAndStems(impl, "song-sections", baseInput({ song: sectionsSong, scenes }), true)));

  // 2. A Scene Bounce, one per Scene.
  for (const index of [0, 1]) {
    out.push(...(await bounceAndStems(impl, `scene-${index}`, baseInput({ target: { kind: "scene", sceneIndex: index }, scenes }), false)));
  }

  // 3. A Song with a Pad_Bank.
  const bank = padBank();
  out.push(...(await bounceAndStems(impl, "song-pad-bank", baseInput({ song: [{ sceneIndex: 0, bars: 2 }], scenes: padScene(), banks: [bank] }), true)));

  // 4. A Song with a Guest_Record: all guests available, then one guest whose provenance cannot be fetched.
  const guestBank = padBank({ a: G1, b: G2 });
  for (const [project, failing] of [["song-guest", [] as string[]], ["song-guest-one-missing", [G2]]] as const) {
    const input = baseInput({ song: [{ sceneIndex: 0, bars: 2 }], scenes: padScene(), banks: [guestBank], guests });
    const prep = await impl.prepareGuests(HOST, guests, [guestBank], impl.planBounce(input).schedule.events, guestDeps(failing), new AbortController().signal);
    if (!prep.ok) throw new Error(`${project}: frozen guest preparation failed: ${prep.reason}`);
    const withGuests: BounceInput = { ...input, guestStems: prep.guestStems, unavailableGuests: prep.unavailable };
    out.push(...(await bounceAndStems(impl, project, withGuests, true)));
    out.push({ project, file: "provenance.txt", bytes: text(prep.text) });
  }
  return out;
}
