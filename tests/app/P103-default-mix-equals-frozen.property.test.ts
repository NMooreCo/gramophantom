// mixing-desk task 4.8, Property 103: the Default_Mix equals the Frozen_Reference byte for byte.
// **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.10**
//
// For generated small Projects and Songs, the frozen modules (tests/app/engine/frozen/) and the real src path run on the
// same inputs, and the bytes are compared: the full Bounce, each Scene Bounce, each Stem file (dry on and off), the
// skipped-Track list and the Provenance_File. Three real-path variants: `desk` absent, `desk` with DEFAULT_MIX, and a Mix
// that is neutral for every sounding strip. Also: v1, v2 and v3 Projects migrated give DEFAULT_MIX and equal output, and a
// Mix edited and then set back to default equals the frozen output.
// On a difference the error names the file, the first differing byte offset (exact) and the Project.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, DEFAULT_STRIP, isDefaultMix, withStrip } from "../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../src/app/audio/deskModel.js";
import type { GuestEntry } from "../../src/app/audio/guestEntry.js";
import { DRUM_VOICES, STEPS } from "../../src/app/audio/grid.js";
import { resolveMix } from "../../src/app/audio/mixParams.js";
import { soundingStrips } from "../../src/app/audio/mixTracks.js";
import { defaultPadSettings, emptyBank } from "../../src/app/audio/padBank.js";
import type { PadBank } from "../../src/app/audio/padBank.js";
import type { PadRef } from "../../src/app/audio/padStepRow.js";
import type { Patch } from "../../src/app/audio/patchSchema.js";
import { migrateProject } from "../../src/app/audio/projectMigrate.js";
import { PROJECT_SCHEMA_VERSION } from "../../src/app/audio/projectSchema.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import type { RecordDetail } from "../../src/app/api/index.js";
import * as realBounce from "../../src/app/engine/bounce.js";
import { stemBounce as realStemBounce } from "../../src/app/engine/stemBounce.js";
import { prepareGuests as realPrepareGuests } from "../../src/app/screens/SeanceTable/guestBounce.js";
import type { GuestPrepDeps } from "../../src/app/screens/SeanceTable/guestBounce.js";
import { deskMix } from "./desk-generators.js";
import { frozenDeps } from "./engine/frozenRun.js";
import { bounce as frozenBounce, planBounce as frozenPlanBounce } from "./engine/frozen/bounceFrozen.js";
import type { BounceInput } from "./engine/frozen/bounceFrozen.js";
import { prepareGuests as frozenPrepareGuests } from "./engine/frozen/guestBounceFrozen.js";
import { stemBounce as frozenStemBounce } from "./engine/frozen/stemBounceFrozen.js";
import { StandInBuffer, STAND_IN_RATE as SR } from "./engine/standInAudio.js";
import { projectV1, projectV2, projectV3 } from "./desk-generators.js";

const RUNS = 100;
const TEST_TIMEOUT = 600_000;

// ---------------------------------------------------------------------------
// A small Project, as plain data (so a failure can print it).

interface SceneSpec {
  hits: [number, number][];
  part: boolean;
  padSteps: number[];
}
interface SectionSpec {
  scene: number;
  bars: 1 | 2;
  transition: "riser" | "drop" | "tape-stop" | null;
}
interface Fx {
  tempo: number;
  scenes: SceneSpec[];
  song: SectionSpec[];
  kinds: ("voice" | "band")[];
  bank: boolean;
  guests: 0 | 1 | 2;
  failSecondGuest: boolean;
}

const HOST = "frozen-host-record";
const G1 = "frozen-guest-one-aaaa";
const G2 = "frozen-guest-two-bbbb";
const GUESTS: GuestEntry[] = [
  { id: G1, title: "Fixture Guest One", artist: "Guest Artist One", stems: ["voice"] },
  { id: G2, title: "Fixture Guest Two", artist: "Guest Artist Two", stems: ["band"] },
];
/** Every strip any generated Project can have. */
const IDS: MixTrackId[] = ["original", "drums", "lane:voice", "lane:band", "bank:b1", "part:0", `guest:${G1}`, `guest:${G2}`];

const hit = fc.tuple(fc.integer({ min: 0, max: DRUM_VOICES.length - 1 }), fc.integer({ min: 0, max: STEPS - 1 }));
const sceneSpec: fc.Arbitrary<SceneSpec> = fc.record({
  hits: fc.array(hit, { maxLength: 5 }),
  part: fc.constantFrom(false, false, false, true),
  padSteps: fc.uniqueArray(fc.integer({ min: 0, max: STEPS - 1 }), { maxLength: 4 }),
});
const sectionSpec = (sceneCount: number): fc.Arbitrary<SectionSpec> =>
  fc.record({
    scene: fc.integer({ min: 0, max: sceneCount - 1 }),
    bars: fc.constantFrom<1 | 2>(1, 1, 1, 1, 1, 1, 1, 2),
    transition: fc.constantFrom<SectionSpec["transition"]>(null, null, null, "riser", "drop", "tape-stop"),
  });
const fxArb: fc.Arbitrary<Fx> = fc.integer({ min: 1, max: 2 }).chain((n) =>
  fc.record({
    tempo: fc.integer({ min: 180, max: 240 }),
    scenes: fc.array(sceneSpec, { minLength: n, maxLength: n }),
    song: fc.integer({ min: 1, max: 4 }).chain((k) => fc.array(sectionSpec(n), { minLength: k > 3 ? 2 : 1, maxLength: k > 3 ? 2 : 1 })),
    kinds: fc.subarray(["voice", "band"] as const, { minLength: 0 }).map((k) => [...k]),
    bank: fc.constantFrom(false, true, true),
    guests: fc.constantFrom<0 | 1 | 2>(0, 0, 1, 2),
    failSecondGuest: fc.boolean(),
  }),
);

/** The smallest Project: one Scene, one Section of one Bar, no transition, no bank. For the cases that prove the Mix is the default. */
const leanFx: fc.Arbitrary<Fx> = fxArb.map((fx) => ({
  ...fx,
  scenes: [{ ...(fx.scenes[0] as SceneSpec), part: false, padSteps: [] }],
  song: [{ scene: 0, bars: 1, transition: null }],
  bank: false,
  guests: 0,
}));

// ---------------------------------------------------------------------------
// Fixture builders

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

function tone(seconds: number, hz: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < data.length; i++) data[i] = (0.3 + 0.1 * Math.sin((2 * Math.PI * i) / SR)) * Math.sin((2 * Math.PI * hz * i) / SR);
  return new StandInBuffer(1, data.length, SR, [data]) as unknown as AudioBuffer;
}
const STEMS = { voice: tone(3, 220), band: tone(3, 330) };

function buildScene(spec: SceneSpec, index: number, fx: Fx): Scene {
  const base = emptyScene(String.fromCharCode(65 + index));
  const pattern = base.pattern.map((row) => [...row]);
  for (const [voice, step] of spec.hits) (pattern[voice] as boolean[])[step] = true;
  const padSteps: (PadRef | null)[] = Array.from({ length: STEPS }, () => null);
  if (fx.bank) spec.padSteps.forEach((step, i) => (padSteps[step] = { bank: "b1", pad: i % 2 }));
  return {
    ...base,
    pattern,
    padSteps,
    parts: spec.part ? [{ patchId: "theremin", volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes: [{ pitch: 60, step: 0, length: 4, velocity: 100 }] }] : [],
  };
}

function buildBank(fx: Fx): PadBank {
  const bank = emptyBank("b1", "Bank A");
  const pads = [...bank.pads];
  pads[0] = { slice: { lane: "voice", start: 0.5, end: 0.9, ...(fx.guests >= 1 ? { record: G1 } : {}) }, settings: defaultPadSettings(), label: "a" };
  pads[1] = { slice: { lane: "band", start: 1, end: 1.3, ...(fx.guests >= 2 ? { record: G2 } : {}) }, settings: defaultPadSettings(), label: "b" };
  return { ...bank, pads };
}

function baseInput(fx: Fx, target: BounceInput["target"], song: Song): BounceInput {
  const scenes: SceneSlot[] = [...fx.scenes.map((s, i) => buildScene(s, i, fx)), ...Array.from({ length: 8 - fx.scenes.length }, () => null)];
  return {
    target,
    song,
    scenes,
    tempo: fx.tempo,
    key: null,
    resolvePatch: (id) => patches[id] ?? null,
    stems: new Map(fx.kinds.map((k) => [k, STEMS[k]] as const)),
    laneRates: new Map(),
    credits,
    ...(fx.bank ? { banks: [buildBank(fx)] } : {}),
    ...(fx.bank && fx.guests > 0 ? { guests: GUESTS.slice(0, fx.guests) } : {}),
  };
}
const songOf = (fx: Fx): Song =>
  fx.song.map((s) => ({ sceneIndex: s.scene, bars: s.bars, ...(s.transition === null ? {} : { overrides: { transition: s.transition } }) }));

const CLOSING = "This is our reading of US law, not legal advice.";
function guestDeps(failSecond: boolean): GuestPrepDeps {
  const detail = (id: string): RecordDetail => {
    const kind = id === G1 ? "voice" : "band";
    return {
      id, title: id, artist: "Guest Artist", year: 1925, style: "blues", status: "cleared",
      sleeve: { title: id, performers: "Guest Artist", personnel: [], year: 1925, label: null, catalogNumber: null, recorded: null, crate: "blues" },
      credit: "Guest Artist", archiveCredit: { text: "UCSB", url: null },
      stems: [{ kind, format: "wav", bytes: 10, url: `/audio/${kind}.wav` }],
    } as RecordDetail;
  };
  return {
    fetchRecord: async (id) => detail(id),
    fetchProvenance: async (id) => {
      if (failSecond && id === G2) throw new Error("gone");
      return `Title: ${id}\nRecord: ${id}\n\nPublic domain in the United States as of January 1, 2026. ${CLOSING}\n`;
    },
    fetchFile: async (url) => new Blob([url]),
    decode: async (blob) => tone(2, (await blob.text()).includes("voice") ? 261.63 : 392),
  };
}

// ---------------------------------------------------------------------------
// Running one implementation

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const fileName = (id: string): string => `stem-${id.replace(/[^a-z0-9]+/gi, "-")}.wav`;

/** The code under test: the frozen modules, or the real src modules. */
interface Impl {
  bounce: typeof frozenBounce;
  planBounce: typeof frozenPlanBounce;
  stemBounce: typeof frozenStemBounce;
  prepareGuests: (
    hostId: string,
    guests: readonly GuestEntry[],
    banks: readonly PadBank[],
    events: Parameters<typeof frozenPrepareGuests>[3],
    deps: GuestPrepDeps,
    signal: AbortSignal,
    hostText?: string,
    silent?: ReadonlySet<string>,
  ) => ReturnType<typeof frozenPrepareGuests>;
}

/** One output: the bytes, and the name of the frozen output it must equal. */
type Outputs = Map<string, Uint8Array>;

interface Variant {
  /** "frozen" and "absent" pass no `desk`; the others pass a desk with the Mix this returns (given the sounding strips). */
  label: string;
  desk: null | ((sounding: ReadonlySet<MixTrackId>) => DeskMix);
  /** Also run each Stem file with dry on, and name it `dry:` + the frozen name. */
  dry?: boolean;
}

interface RunOptions {
  /** Only the full Bounce (the migration and set-back cases, which prove the Mix is the default; the renders are in the main property). */
  lean?: boolean;
}

async function run(impl: Impl, fx: Fx, variant: Variant, opts: RunOptions = {}): Promise<Outputs> {
  const out: Outputs = new Map();
  const deps = frozenDeps();
  const song = songOf(fx);
  const withDesk = (input: BounceInput, mix: DeskMix | null, dry: boolean): BounceInput =>
    mix === null ? input : ({ ...input, desk: { mix, ids: IDS, ...(dry ? { dry } : {}) } } as BounceInput);

  // Guests, then the Mix (the sounding strips depend on which guests are available).
  let extra: Partial<BounceInput> = {};
  const songInput = baseInput(fx, { kind: "song" }, song);
  const prep = async (silent?: ReadonlySet<string>) =>
    impl.prepareGuests(HOST, GUESTS.slice(0, fx.guests), songInput.banks ?? [], impl.planBounce(songInput).schedule.events, guestDeps(fx.failSecondGuest), new AbortController().signal, undefined, silent);
  const useGuests = fx.bank && fx.guests > 0;
  let prepared = useGuests ? await prep() : null;
  if (prepared !== null && !prepared.ok) throw new Error(`guest preparation failed: ${prepared.reason}`);
  const unavailable = prepared?.ok === true ? prepared.unavailable : new Set<string>();
  // A strip sounds if any Bounce below plays it: the Song, or any Scene on its own.
  const targets: BounceInput[] = [{ ...songInput, ...(prepared?.ok === true ? { unavailableGuests: unavailable } : {}) }];
  for (let i = 0; i < fx.scenes.length; i++) targets.push({ ...baseInput(fx, { kind: "scene", sceneIndex: i }, []), ...(prepared?.ok === true ? { unavailableGuests: unavailable } : {}) });
  const sounding = new Set<MixTrackId>();
  for (const t of targets) {
    const planned = impl.planBounce(t);
    for (const id of soundingStrips(planned.schedule.events, planned.laneKinds, t.banks ?? [], unavailable)) sounding.add(id);
  }
  const mix = variant.desk === null ? null : variant.desk(sounding);
  if (useGuests && mix !== null) {
    const silent = new Set(resolveMix(mix, IDS).strips.filter((s) => s.silent !== null && s.id.startsWith("guest:")).map((s) => s.id.slice(6)));
    prepared = await prep(silent);
    if (!prepared.ok) throw new Error(`guest preparation failed: ${prepared.reason}`);
  }
  if (prepared?.ok === true) {
    extra = { guestStems: prepared.guestStems, unavailableGuests: prepared.unavailable };
    out.set("provenance.txt", text(prepared.text));
  }

  const refused = (r: { reason: string; message: string }): Uint8Array => text(`REFUSED ${r.reason}: ${r.message}`);

  const full = await impl.bounce(withDesk({ ...songInput, ...extra }, mix, false), deps, hooks);
  out.set("bounce.wav", full.ok ? full.wav : refused(full));

  if (opts.lean !== true) {
    for (let i = 0; i < fx.scenes.length; i++) {
      const r = await impl.bounce(withDesk({ ...baseInput(fx, { kind: "scene", sceneIndex: i }, []), ...extra }, mix, false), deps, hooks);
      out.set(`scene-${i}.wav`, r.ok ? r.wav : refused(r));
    }
  }

  if (opts.lean === true) return out;
  const dryModes = variant.dry === true ? [false, true] : [false];
  for (const dry of dryModes) {
    const prefix = dry ? "dry:" : "";
    const stems = await impl.stemBounce(withDesk({ ...songInput, ...extra }, mix, dry), deps, hooks);
    if (!stems.ok) {
      out.set(`${prefix}stems`, refused(stems));
      continue;
    }
    for (const f of stems.files) out.set(`${prefix}${fileName(f.track.id)}`, f.wav);
    out.set(`${prefix}skipped`, text(JSON.stringify(stems.skipped)));
    out.set(`${prefix}left-out`, text(JSON.stringify(stems.leftOut)));
  }
  return out;
}

const FROZEN: Impl = {
  bounce: frozenBounce,
  planBounce: frozenPlanBounce,
  stemBounce: frozenStemBounce,
  // The frozen preparation has no `silent` parameter; the Frozen_Reference never has a silent strip.
  prepareGuests: (host, guests, banks, events, deps, signal, hostText) => frozenPrepareGuests(host, guests, banks, events, deps, signal, hostText),
};
const REAL: Impl = {
  bounce: realBounce.bounce as unknown as Impl["bounce"],
  planBounce: realBounce.planBounce as unknown as Impl["planBounce"],
  stemBounce: realStemBounce as unknown as Impl["stemBounce"],
  prepareGuests: realPrepareGuests as unknown as Impl["prepareGuests"],
};

/** Exact offset of the first differing byte, or null when the bytes are equal (a shorter file differs where it ends). */
export function firstDifference(a: Uint8Array, b: Uint8Array): number | null {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? null : n;
}

/** Throws with the file, the first differing byte offset and the Project when the real outputs differ from the frozen ones. */
function expectSame(label: string, project: unknown, frozen: Outputs, real: Outputs): void {
  const where = `Project ${JSON.stringify(project)}`;
  for (const [name, bytes] of real) {
    const frozenName = name.startsWith("dry:") ? name.slice(4) : name;
    const want = frozen.get(frozenName);
    if (want === undefined) throw new Error(`P103 [${label}]: file ${name} has no frozen counterpart. ${where}`);
    const at = firstDifference(want, bytes);
    if (at !== null) throw new Error(`P103 [${label}]: file ${name} first differs at byte ${at} (frozen ${want.length} bytes, real ${bytes.length} bytes). ${where}`);
  }
  for (const name of frozen.keys()) {
    if (!real.has(name)) throw new Error(`P103 [${label}]: the real path wrote no file ${name}. ${where}`);
  }
}

// ---------------------------------------------------------------------------
// Variants

/** One strip's settings, drawn at random; only used on strips that never sound, or as a send under Room off. */
const noiseStrip = fc.record({
  level: fc.constantFrom(Number.NEGATIVE_INFINITY, -60, -12, -0.5, 0, 3, 6),
  pan: fc.integer({ min: -100, max: 100 }),
  send: fc.integer({ min: 0, max: 100 }),
  mute: fc.boolean(),
});
type Noise = { strips: { level: number; pan: number; send: number; mute: boolean }[]; room: DeskMix["room"] };
const noiseArb: fc.Arbitrary<Noise> = fc.record({
  strips: fc.array(noiseStrip, { minLength: IDS.length, maxLength: IDS.length }),
  room: fc.constantFrom<DeskMix["room"]>("off", "parlour", "dance-hall", "picture-palace"),
});

/**
 * A Mix with no audible effect: strips that never sound take any setting except solo (a solo would silence the others);
 * a sounding strip keeps the defaults, except its send when the Room is off (a send does nothing then). Master_Level 0.
 */
function neutralMix(noise: Noise, sounding: ReadonlySet<MixTrackId>): DeskMix {
  let mix: DeskMix = { ...DEFAULT_MIX, room: noise.room };
  IDS.forEach((id, i) => {
    const n = noise.strips[i] as Noise["strips"][number];
    if (!sounding.has(id)) mix = withStrip(mix, id, { level: n.level, pan: n.pan, send: n.send, mute: n.mute });
    else if (noise.room === "off") mix = withStrip(mix, id, { send: n.send });
  });
  return mix;
}

const ABSENT: Variant = { label: "desk absent", desk: null };
const DEFAULT_DESK: Variant = { label: "desk with DEFAULT_MIX", desk: () => DEFAULT_MIX, dry: true };
const neutralVariant = (noise: Noise): Variant => ({ label: "desk with a neutral Mix", desk: (sounding) => neutralMix(noise, sounding), dry: true });

/** Shown with a failure: the variant's Mix is part of the counterexample through `noise`. */
const run100 = { numRuns: RUNS, endOnFailure: false };

describe("P103: the Default_Mix equals the Frozen_Reference byte for byte", () => {
  it(
    "writes the frozen bytes with desk absent, with DEFAULT_MIX, and with a Mix neutral for the sounding strips",
    async () => {
      // Generator coverage: each run is compared (there is no fc.pre) and counts once per feature, from data the render uses.
      const counts = { runs: 0, synth: 0, padSteps: 0, bank: 0, guests0: 0, guests1: 0, guests2: 0, riser: 0, drop: 0, tapeStop: 0, twoSections: 0 };
      await fc.assert(
        fc.asyncProperty(fxArb, noiseArb, async (fx, noise) => {
          const frozen = await run(FROZEN, fx, ABSENT);
          for (const variant of [ABSENT, DEFAULT_DESK, neutralVariant(noise)]) {
            expectSame(variant.label, { fx, noise: variant.label === "desk with a neutral Mix" ? noise : undefined }, frozen, await run(REAL, fx, variant));
          }
          // Guests and Pad steps reach the render only through a Pad_Bank (buildScene, baseInput).
          const borrowed = fx.bank ? fx.guests : 0;
          const overrides = songOf(fx).map((s) => s.overrides?.transition);
          counts.runs += 1;
          if (fx.scenes.some((s) => s.part)) counts.synth += 1;
          if (fx.bank && fx.scenes.some((s) => s.padSteps.length > 0)) counts.padSteps += 1;
          if (fx.bank) counts.bank += 1;
          if (borrowed === 0) counts.guests0 += 1;
          if (borrowed === 1) counts.guests1 += 1;
          if (borrowed === 2) counts.guests2 += 1;
          if (overrides.includes("riser")) counts.riser += 1;
          if (overrides.includes("drop")) counts.drop += 1;
          if (overrides.includes("tape-stop")) counts.tapeStop += 1;
          if (fx.song.length === 2) counts.twoSections += 1;
        }),
        run100,
      );
      process.stderr.write("P103 coverage " + JSON.stringify(counts) + "\n");
      const floor = Math.ceil(0.05 * counts.runs);
      for (const [name, n] of Object.entries(counts)) if (name !== "runs") expect(n, `P103 coverage: ${name}`).toBeGreaterThanOrEqual(floor);
    },
    TEST_TIMEOUT,
  );

  it(
    "a Mix edited and then set back to default writes the frozen bytes",
    async () => {
      await fc.assert(
        fc.asyncProperty(leanFx, deskMix(6), async (fx, edited) => {
          // Edit every strip back to its defaults one at a time (the Reset strip gesture), then Master_Level and Room.
          let back = edited;
          for (const s of edited.strips) back = withStrip(back, s.id, DEFAULT_STRIP);
          back = { ...back, master: 0, room: "off" };
          expect(isDefaultMix(back)).toBe(true);
          expect(back).toEqual(DEFAULT_MIX);
          const frozen = await run(FROZEN, fx, ABSENT, { lean: true });
          expectSame("a Mix set back to default", fx, frozen, await run(REAL, fx, { label: "set back", desk: () => back }, { lean: true }));
        }),
        run100,
      );
    },
    TEST_TIMEOUT,
  );

  // A Project from the migration: the Mix is DEFAULT_MIX and the drum pattern of its first Scene renders to the frozen bytes.
  const migrated = (name: string, arb: fc.Arbitrary<Parameters<typeof migrateProject>[0]>) =>
    it(
      `a version ${name} Project migrated by migrateProject has DEFAULT_MIX and writes the frozen bytes`,
      async () => {
        await fc.assert(
          fc.asyncProperty(arb, async (project) => {
            const p = migrateProject(project);
            expect(p.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
            expect(p.mix).toEqual(DEFAULT_MIX);
            const first = p.scenes.find((s) => s !== null) ?? null;
            const hits: [number, number][] = [];
            first?.pattern.forEach((row, voice) => row.forEach((on, step) => on && hits.length < 5 && hits.push([voice, step])));
            const fx: Fx = {
              tempo: Math.min(240, Math.max(180, p.tempo)),
              scenes: [{ hits, part: false, padSteps: [] }],
              song: [{ scene: 0, bars: 1, transition: null }],
              kinds: ["voice", "band"],
              bank: false,
              guests: 0,
              failSecondGuest: false,
            };
            const frozen = await run(FROZEN, fx, ABSENT, { lean: true });
            expectSame(`version ${name} Project after migration`, { recordId: p.recordId, fx }, frozen, await run(REAL, fx, { label: "migrated", desk: () => p.mix }, { lean: true }));
          }),
          run100,
        );
      },
      TEST_TIMEOUT,
    );
  migrated("1", projectV1());
  migrated("2", projectV2());
  migrated("3", projectV3());

  it("reports the file, the exact first differing byte and the Project on a difference", () => {
    expect(firstDifference(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBeNull();
    expect(firstDifference(new Uint8Array([1, 2, 3]), new Uint8Array([1, 9, 3]))).toBe(1);
    expect(firstDifference(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))).toBe(2);
    const frozen: Outputs = new Map([["bounce.wav", new Uint8Array([5, 6, 7, 8])]]);
    const real: Outputs = new Map([["bounce.wav", new Uint8Array([5, 6, 7, 0])]]);
    expect(() => expectSame("x", { name: "the-project" }, frozen, real)).toThrow(/file bounce\.wav first differs at byte 3.*"name":"the-project"/);
  });
});
