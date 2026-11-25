// One-off (song-shelf task 1.1): captures Take 1 of the starter as a golden fixture, before any edit
// to src/app/audio/starter.ts. Fixed inputs only: no clock, no random.
// Run with `npx tsx scripts/capture-starter-golden.ts`. Writes tests/app/fixtures/starter-take1-golden.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { buildStarter } from "../src/app/audio/starter.ts";
import type { StarterInput } from "../src/app/audio/starter.ts";

const voice = { kind: "voice", greyed: false };
const band = { kind: "band", greyed: false };
const original = { kind: "original", greyed: false };
const cornet = { kind: "instrument-cornet", greyed: false };
const piano = { kind: "instrument-piano", greyed: false };

const INPUTS: readonly { name: string; input: StarterInput }[] = [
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
  note: "Output of buildStarter(input) before song-shelf changed starter.ts. Take 1 must stay byte for byte equal.",
  cases: INPUTS.map(({ name, input }) => ({ name, input, starter: buildStarter(input) })),
};

mkdirSync("tests/app/fixtures", { recursive: true });
writeFileSync("tests/app/fixtures/starter-take1-golden.json", `${JSON.stringify(golden, null, 2)}\n`, "utf8");
console.log(`wrote ${golden.cases.length} cases`);
