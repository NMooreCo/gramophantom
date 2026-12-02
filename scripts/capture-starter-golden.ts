// Captures Take 1 of the starter as a golden fixture (song-shelf task 1.1; re-captured by better-songs 11.3
// against the planner). Fixed inputs only: no clock, no random.
// Run with `npx tsx scripts/capture-starter-golden.ts`. Writes tests/app/fixtures/starter-take1-golden.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { buildStarter } from "../src/app/audio/starter.ts";
import type { StarterInput } from "../src/app/audio/starter.ts";

const voice = { kind: "voice", greyed: false };
const band = { kind: "band", greyed: false };
const original = { kind: "original", greyed: false };
const cornet = { kind: "instrument-cornet", greyed: false };
const piano = { kind: "instrument-piano", greyed: false };

// better-songs 11.3: deterministic beat-mapped lanes so the golden covers the planner path.
function beatsAt(bpm: number, count: number, first = 0.4): number[] {
  const step = 60 / bpm;
  return Array.from({ length: count }, (_, i) => Math.round((first + i * step) * 1e6) / 1e6);
}
function energiesFor(count: number, base: number, swing: number): number[] {
  // count - 1 beat intervals; a fixed sawtooth with a louder middle, no random.
  return Array.from({ length: count - 1 }, (_, i) => {
    const bar = Math.floor(i / 4);
    return Math.round((base + swing * ((bar * 7) % 5) + 0.01 * (i % 4)) * 1e6) / 1e6;
  });
}
function mapped(kind: string, bpm: number, count: number, base: number, swing: number, first = 0.4) {
  const beats = beatsAt(bpm, count, first);
  return {
    kind,
    greyed: false,
    beats,
    durationSeconds: Math.round(((beats[beats.length - 1] ?? 0) + 1) * 1e3) / 1e3,
    energies: energiesFor(count, base, swing),
    slices: null,
    rms: base,
  };
}

const INPUTS: readonly { name: string; input: StarterInput }[] = [
  {
    name: "planner-blues-band-voice-beat-mapped-96",
    input: {
      recordKey: { tonic: 7, mode: "major", cents: 0 },
      tempo: 96,
      phrase: { start: 18.4, end: 20 },
      stems: [voice, band, original],
      lanes: [mapped("band", 96, 130, 0.2, 0.05), mapped("voice", 96, 130, 0.1, 0.08), mapped("original", 96, 130, 0.3, 0.02)],
      recordStyle: "blues",
      recordId: "golden-rec-blues",
    },
  },
  {
    name: "planner-dance-band-instrument-beat-mapped-120",
    input: {
      recordKey: null,
      tempo: 120,
      phrase: null,
      stems: [voice, band, cornet],
      lanes: [mapped("band", 120, 160, 0.25, 0.04, 0.2), mapped("instrument-cornet", 120, 160, 0.15, 0.06, 0.2)],
      recordStyle: "dance-band",
      recordId: "golden-rec-dance",
    },
  },
  {
    name: "planner-reference-only-beat-mapped-no-id-84",
    input: {
      recordKey: { tonic: 2, mode: "minor", cents: 10 },
      tempo: 84,
      phrase: { start: 3, end: 5 },
      stems: [original],
      lanes: [mapped("original", 84, 120, 0.3, 0.03)],
    },
  },
  {
    name: "fallback-beat-map-too-short-to-plan-92",
    input: {
      recordKey: null,
      tempo: 92,
      phrase: null,
      stems: [voice, band],
      lanes: [mapped("band", 92, 6, 0.2, 0.05)],
      recordStyle: "hot-jazz",
      recordId: "golden-rec-short",
    },
  },
  {
    name: "fallback-stem-tempo-and-duration-no-beats-100",
    input: {
      recordKey: null,
      tempo: 100,
      phrase: null,
      stems: [{ ...voice, tempoBpm: 104 }, { ...band, tempoBpm: 100 }],
      lanes: [{ kind: "band", greyed: false, durationSeconds: 70, slices: null }],
      recordId: "golden-rec-fallback",
    },
  },
  {
    name: "blues-g-major-phrase-all-stems-92",
    input: { recordKey: { tonic: 7, mode: "major", cents: 0 }, tempo: 92, phrase: { start: 18.4, end: 20 }, stems: [voice, band, cornet, original], recordStyle: "blues" },
  },
  {
    name: "dance-band-a-minor-phrase-voice-band-60",
    input: { recordKey: { tonic: 9, mode: "minor", cents: 0 }, tempo: 60, phrase: { start: 4, end: 6.5 }, stems: [voice, band], recordStyle: "dance-band" },
  },
  {
    name: "stage-and-parlor-no-key-no-phrase-180",
    input: { recordKey: null, tempo: 180, phrase: null, stems: [voice, band, cornet], recordStyle: "stage-and-parlor" },
  },
  {
    name: "hot-jazz-d-major-phrase-greyed-band-92",
    input: { recordKey: { tonic: 2, mode: "major", cents: 0 }, tempo: 92, phrase: { start: 10, end: 12 }, stems: [voice, { kind: "band", greyed: true }, original], recordStyle: "hot-jazz" },
  },
  {
    name: "no-crate-no-key-no-phrase-voice-band-92",
    input: { recordKey: null, tempo: 92, phrase: null, stems: [voice, band] },
  },
  {
    name: "blues-no-key-phrase-greyed-voice-60",
    input: { recordKey: null, tempo: 60, phrase: { start: 1.5, end: 3 }, stems: [{ kind: "voice", greyed: true }, band, original], recordStyle: "blues" },
  },
  {
    name: "dance-band-key-cents-greyed-reference-180",
    input: { recordKey: { tonic: 3, mode: "major", cents: -20 }, tempo: 180, phrase: { start: 30, end: 33 }, stems: [voice, band, { kind: "original", greyed: true }], recordStyle: "dance-band" },
  },
  {
    name: "stage-and-parlor-all-greyed-92",
    input: {
      recordKey: { tonic: 5, mode: "minor", cents: 15 },
      tempo: 92,
      phrase: { start: 2, end: 4 },
      stems: [{ kind: "voice", greyed: true }, { kind: "band", greyed: true }, { kind: "original", greyed: true }],
      recordStyle: "stage-and-parlor",
    },
  },
  {
    name: "hot-jazz-key-phrase-greyed-piano-180",
    input: { recordKey: { tonic: 10, mode: "major", cents: 25 }, tempo: 180, phrase: { start: 6, end: 9 }, stems: [voice, band, piano, { kind: "instrument-tuba", greyed: true }], recordStyle: "hot-jazz" },
  },
  {
    name: "no-crate-key-phrase-only-reference-60",
    input: { recordKey: { tonic: 0, mode: "minor", cents: 0 }, tempo: 60, phrase: { start: 0, end: 2 }, stems: [original] },
  },
  {
    name: "blues-no-stems-92",
    input: { recordKey: { tonic: 4, mode: "major", cents: 0 }, tempo: 92, phrase: { start: 5, end: 7 }, stems: [], recordStyle: "blues" },
  },
  {
    name: "no-crate-key-no-phrase-all-stems-180",
    input: { recordKey: { tonic: 11, mode: "minor", cents: -10 }, tempo: 180, phrase: null, stems: [voice, band, cornet, piano, original] },
  },
];

const golden = {
  format: "gramophantom-starter-take1-golden",
  note: "Output of buildStarter(input) with the better-songs planner (task 11.3): beat-mapped cases cover the planner path, the rest the fallback path. Take 1 must stay byte for byte equal.",
  cases: INPUTS.map(({ name, input }) => ({ name, input, starter: buildStarter(input) })),
};

mkdirSync("tests/app/fixtures", { recursive: true });
writeFileSync("tests/app/fixtures/starter-take1-golden.json", `${JSON.stringify(golden, null, 2)}\n`, "utf8");
console.log(`wrote ${golden.cases.length} cases`);
