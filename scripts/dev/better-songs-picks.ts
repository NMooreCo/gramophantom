// Dev-only: prints the Starter's picks for three real records (Take 1 and Take 2) as Markdown.
// Run: npx tsx scripts/dev/better-songs-picks.ts   (never shipped; typechecks under tsconfig.cli.json)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { buildStarter, STARTER_DRUMS_LEVEL, STARTER_SCENE_NAMES } from "../../src/app/audio/starter.ts";
import type { StarterLaneInput } from "../../src/app/audio/starter.ts";
import { allPassages, chooseBeatLane, passageTempo, stretchRatio } from "../../src/app/audio/passages.ts";
import type { BeatLane, Passage } from "../../src/app/audio/passages.ts";
import {
  VOICE_PRESENT_FRACTION,
  beatEnergies,
  isVoicedBar,
  loudnessProfile,
  percentile90,
} from "../../src/app/audio/loudness.ts";
import type { BeatEnergies } from "../../src/app/audio/loudness.ts";
import { assignRoles, buildCandidates, hasRoom, qualifyingByRole } from "../../src/app/audio/starterRoles.ts";
import type { RoleCandidate } from "../../src/app/audio/starterRoles.ts";
import { chooseSessionTempo, isWithinTempo, planTempo } from "../../src/app/audio/starterTempo.ts";
import { planForm } from "../../src/app/audio/starterForm.ts";
import type { PassageLength, Role } from "../../src/app/audio/starterForm.ts";
import { mulberry32 } from "../../src/app/audio/prng.ts";

const RECORDS = [
  "columbia-14093-d-down-home-blues",
  "columbia-425-d-cecilia",
  "columbia-380-d-sweet-georgia-brown",
] as const;
const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];
const ROOT = process.cwd();

// ---- Minimal WAV reader: PCM 8/16/24/32-bit int and 32/64-bit float, channels mixed to mono. ----
export interface Wav {
  sampleRate: number;
  samples: Float32Array;
}

export function readWav(buf: Buffer): Wav {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a RIFF/WAVE file");
  }
  let fmt: { tag: number; channels: number; rate: number; bits: number } | null = null;
  let dataStart = -1;
  let dataLen = 0;
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    let size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt ") {
      let tag = buf.readUInt16LE(body);
      if (tag === 0xfffe && size >= 26) tag = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE sub-format
      fmt = { tag, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === "data") {
      dataStart = body;
      if (body + size > buf.length) size = buf.length - body; // streamed or truncated header
      dataLen = size;
      break;
    }
    pos = body + size + (size % 2);
  }
  if (fmt === null || dataStart < 0) throw new Error("missing fmt or data chunk");
  const { tag, channels, rate, bits } = fmt;
  if (channels < 1) throw new Error("no channels");
  const bytes = bits / 8;
  const isFloat = tag === 3;
  if (!(tag === 1 || tag === 3) || (isFloat && bits !== 32 && bits !== 64) || (!isFloat && ![8, 16, 24, 32].includes(bits))) {
    throw new Error(`unsupported WAV format tag ${tag}, ${bits} bits`);
  }
  const frames = Math.floor(dataLen / (bytes * channels));
  const out = new Float32Array(frames);
  const read = (o: number): number => {
    if (isFloat) return bits === 32 ? buf.readFloatLE(o) : buf.readDoubleLE(o);
    if (bits === 8) return (buf.readUInt8(o) - 128) / 128;
    if (bits === 16) return buf.readInt16LE(o) / 32768;
    if (bits === 24) return buf.readIntLE(o, 3) / 8388608;
    return buf.readInt32LE(o) / 2147483648;
  };
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = dataStart + f * bytes * channels;
    for (let c = 0; c < channels; c++) sum += read(base + c * bytes);
    out[f] = sum / channels;
  }
  return { sampleRate: rate, samples: out };
}

// ---- Records ----
interface CatalogSide {
  id: string;
  crate?: string;
}
function crateOf(id: string): string | undefined {
  try {
    const path = join(ROOT, "data", "catalog", "launch-catalog.json");
    if (!existsSync(path)) return undefined;
    const cat = JSON.parse(readFileSync(path, "utf8")) as { discs?: { sides?: CatalogSide[] }[] };
    for (const d of cat.discs ?? []) for (const s of d.sides ?? []) if (s.id === id) return s.crate;
  } catch {
    /* fall through */
  }
  return undefined;
}

interface RealRecord {
  beats: number[];
  medianBpm: number | null;
  stems: { kind: string; wav: Wav }[];
}

/** Returns the real data, or the name of the first missing/unreadable thing. */
function loadReal(id: string): RealRecord | string {
  const dir = join(ROOT, "pipeline", "work", id);
  const statePath = join(dir, "state.json");
  if (!existsSync(statePath)) return `${statePath} is missing`;
  let state: { tempoMap?: { beats?: number[]; medianBpm?: number } };
  try {
    state = JSON.parse(readFileSync(statePath, "utf8")) as typeof state;
  } catch (e) {
    return `${statePath} is unreadable (${String(e)})`;
  }
  const beats = state.tempoMap?.beats;
  if (!Array.isArray(beats) || beats.length < 2) return `${statePath} has no tempoMap.beats`;
  // A record may legitimately have no voice or no instrument stems; only band.wav is required.
  if (!existsSync(join(dir, "band.wav"))) return `${join(dir, "band.wav")} is missing`;
  const names = ["voice.wav", "band.wav", ...readdirSync(dir).filter((n) => /^instrument-.+\.wav$/.test(n)).sort()];
  const stems: RealRecord["stems"] = [];
  for (const n of names) {
    const p = join(dir, n);
    if (!existsSync(p)) continue;
    try {
      stems.push({ kind: n.replace(/\.wav$/, ""), wav: readWav(readFileSync(p)) });
    } catch (e) {
      return `${p} could not be decoded (${String(e)})`;
    }
  }
  return { beats, medianBpm: state.tempoMap?.medianBpm ?? null, stems };
}

/** Clearly labelled fixture: a steady 96 BPM map, a voice with quiet and loud runs, a band, one instrument. */
function fixtureRecord(): RealRecord {
  const rate = 8000;
  const interval = 60 / 96;
  const beats = Array.from({ length: 160 }, (_, i) => 1 + i * interval);
  const dur = beats[beats.length - 1]! + 2;
  const mk = (amp: (t: number) => number, hz: number): Wav => {
    const samples = new Float32Array(Math.floor(dur * rate));
    for (let i = 0; i < samples.length; i++) samples[i] = amp(i / rate) * Math.sin((2 * Math.PI * hz * i) / rate);
    return { sampleRate: rate, samples };
  };
  return {
    beats,
    medianBpm: 96,
    stems: [
      { kind: "voice", wav: mk((t) => (t < 12 ? 0.02 : t < 40 ? 0.3 : t < 55 ? 0.05 : 0.5), 220) },
      { kind: "band", wav: mk(() => 0.25, 330) },
      { kind: "instrument-piano", wav: mk((t) => (t > 30 && t < 50 ? 0.3 : 0), 440) },
    ],
  };
}

// ---- Output helpers ----
const out: string[] = [];
const p = (s = ""): void => {
  out.push(s);
};
const f = (n: number, d = 3): string => (Number.isFinite(n) ? n.toFixed(d) : "n/a");

/** Pairwise overlap of the four Passages: beats and seconds shared (0 when they only touch). */
function overlapLines(passages: readonly (Passage | null)[]): { lines: string[]; count: number } {
  const lines: string[] = [];
  let count = 0;
  for (let i = 0; i < ROLES.length; i++) {
    for (let j = i + 1; j < ROLES.length; j++) {
      const a = passages[i];
      const b = passages[j];
      if (a === null || a === undefined || b === null || b === undefined) {
        lines.push(`${ROLES[i]}/${ROLES[j]}: n/a`);
        continue;
      }
      const beats = Math.max(0, Math.min(a.endBeat, b.endBeat) - Math.max(a.startBeat, b.startBeat));
      const secs = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
      if (beats > 0) count++;
      lines.push(`${ROLES[i]}/${ROLES[j]}: ${beats} beats, ${f(secs, 3)} s`);
    }
  }
  return { lines, count };
}

function report(id: string, rec: RealRecord, source: "real" | "fixture"): void {
  const style = crateOf(id);
  p(`## ${id}`);
  p();
  p(`- Data: **${source}**${source === "fixture" ? " (FIXTURE beat map and stems, not the record)" : ""}`);
  p(`- recordStyle (crate): ${style ?? "(none found)"}`);
  p(`- Beat map: ${rec.beats.length} beats, median BPM in state: ${rec.medianBpm ?? "n/a"}`);

  // Energies, timed per stem and in total.
  const energies = new Map<string, BeatEnergies>();
  const durations = new Map<string, number>();
  let totalMs = 0;
  for (const s of rec.stems) {
    const t0 = performance.now();
    energies.set(s.kind, beatEnergies(s.wav.samples, s.wav.sampleRate, rec.beats));
    const ms = performance.now() - t0;
    totalMs += ms;
    durations.set(s.kind, s.wav.samples.length / s.wav.sampleRate);
    p(`- beatEnergies(${s.kind}): ${f(ms, 1)} ms (${f(durations.get(s.kind)!, 1)} s of audio, ${s.wav.sampleRate} Hz)`);
  }
  p(`- **beatEnergies total for the record: ${f(totalMs, 1)} ms** (measureLoudness-equivalent)`);

  const voice = energies.get("voice");
  if (voice !== undefined) {
    const prof = loudnessProfile(voice);
    const p90 = percentile90(prof);
    const voiced = prof.filter((r) => isVoicedBar(r, p90)).length;
    p(
      `- Voice Bar RMS: p90 ${f(p90, 5)}, quietest ${f(Math.min(...prof), 5)}, loudest ${f(Math.max(...prof), 5)}; ` +
        `threshold (VOICE_PRESENT_FRACTION ${VOICE_PRESENT_FRACTION}) = ${f(VOICE_PRESENT_FRACTION * p90, 5)}; ` +
        `voiced bars ${voiced}/${prof.length} = ${f((100 * voiced) / Math.max(1, prof.length), 1)}%`,
    );
  } else {
    p("- No voice stem.");
  }
  p(`- STARTER_DRUMS_LEVEL ${STARTER_DRUMS_LEVEL} dB = gain ratio ${f(10 ** (STARTER_DRUMS_LEVEL / 20), 4)}`);
  p();

  const lanes: StarterLaneInput[] = rec.stems.map((s) => ({
    kind: s.kind,
    greyed: false,
    beats: rec.beats,
    durationSeconds: durations.get(s.kind)!,
    energies: energies.get(s.kind),
    slices: null,
  }));
  const beatLanes: BeatLane[] = lanes.map((l) => ({ kind: l.kind, beats: rec.beats, durationSeconds: l.durationSeconds! }));
  const lane = chooseBeatLane(beatLanes);
  let room: boolean | null = null;
  if (lane === null) {
    p("Beat_Lane: none usable; buildStarter takes the fallback path.");
    p();
  } else {
    const blues = style === "blues";
    const passages = allPassages(lane, blues);
    p(`Beat_Lane: **${lane.kind}**, ${passages.length} candidate Passages (blues 12-Bar allowed: ${blues}).`);
    p();
    // Direct pipeline (Take 1 seed is not the buildStarter seed, so this is only a cross-check of the parts).
    const unfiltered = buildCandidates(passages, {
      voice,
      band: energies.get("band"),
      instruments: rec.stems.filter((s) => s.kind.startsWith("instrument-")).map((s) => energies.get(s.kind)!),
    });
    const sessionTempo = chooseSessionTempo(lane, qualifyingByRole(unfiltered, voice !== undefined));
    const cand: RoleCandidate[] = unfiltered.map((c) => ({ ...c, withinTempo: isWithinTempo(lane, c.passage, sessionTempo) }));
    room = hasRoom(cand);
    const picked = assignRoles(cand, voice !== undefined, mulberry32(1));
    const all = cand.map((c) => c.passage);
    const tp = planTempo(lane, picked, { intro: all, verse: all, chorus: all, break: all }, sessionTempo);
    const lens = {} as Record<Role, PassageLength>;
    for (const r of ROLES) lens[r] = tp.passages[r].lengthBars;
    const form = planForm(lens, blues);
    const nWithin = cand.filter((c) => c.withinTempo).length;
    p(`Parts cross-check (seed 1): Session_Tempo ${tp.sessionTempo}, form ${form.sections.map(([r, b]) => `${r}:${b}`).join(" ")}.`);
    p(`- withinTempo candidates: ${nWithin}/${cand.length}; mustStretch: ${ROLES.filter((r) => tp.mustStretch[r]).join(", ") || "none"}.`);
    p(`- **hasRoom: ${room}**`);
    p();
  }

  for (const take of [1, 2]) {
    const input = {
      recordKey: null,
      tempo: 90,
      phrase: null,
      stems: rec.stems.map((s) => ({ kind: s.kind, greyed: false })),
      lanes,
      ...(style !== undefined ? { recordStyle: style } : {}),
      take,
      recordId: id,
    };
    const t0 = performance.now();
    const st = buildStarter(input);
    const buildMs = performance.now() - t0;
    p(`### Take ${take} (${st.fallback ? "FALLBACK" : "planned"}, Session_Tempo ${st.tempo} BPM, built in ${f(buildMs, 1)} ms)`);
    p();
    p("| Role | start s | end s | Bars | own BPM (span) | Session BPM | Stretch_Ratio | mustStretch | loop period ms | bar length ms | drift ms | drift % |");
    p("|---|---|---|---|---|---|---|---|---|---|---|---|");
    const takePassages: (Passage | null)[] = [];
    ROLES.forEach((role, i) => {
      const scene = st.scenes[i];
      const ph = scene?.phrase ?? null;
      const section = st.song.find((s) => s.sceneIndex === i);
      const name = STARTER_SCENE_NAMES[i] ?? role;
      if (ph === null || section === undefined) {
        takePassages[i] = null;
        p(`| ${name} | - | - | - | - | ${st.tempo} | - | - | - | - | - | - |`);
        return;
      }
      const pass = lane === null ? undefined : allPassages(lane, style === "blues").find(
        (x) => Math.abs(x.start - ph.start) < 1e-9 && Math.abs(x.end - ph.end) < 1e-9,
      );
      takePassages[i] = pass ?? null;
      const own = lane !== null && pass !== undefined ? passageTempo(lane, pass) : NaN;
      const ratio = stretchRatio(own, st.tempo);
      const mustStretch = scene !== undefined && Object.values(scene.lanes).some((l) => l.locked);
      const loopMs = (ph.end - ph.start) * 1000;
      const barMs = (section.bars * 4 * 60 * 1000) / st.tempo;
      const drift = loopMs - barMs;
      p(
        `| ${name} | ${f(ph.start)} | ${f(ph.end)} | ${section.bars} | ${f(own, 2)} | ${st.tempo} | ${f(ratio, 4)} | ${mustStretch} | ` +
          `${f(loopMs, 1)} | ${f(barMs, 1)} | ${f(drift, 1)} | ${f((100 * drift) / barMs, 2)} |`,
      );
    });
    p();
    const ov = overlapLines(takePassages);
    p(`Pairwise overlap (Take ${take}, ${ov.count} overlapping pair(s), hasRoom ${room ?? "n/a"}): ${ov.lines.join("; ")}`);
    p();
  }
}

p("# better-songs picks");
p();
p(`Generated by scripts/dev/better-songs-picks.ts. Run from ${ROOT}.`);
p();
for (const id of RECORDS) {
  const real = loadReal(id);
  if (typeof real === "string") {
    p(`> NOTICE: ${real}. Using a FIXTURE beat map and stems for ${id}.`);
    p();
    report(id, fixtureRecord(), "fixture");
  } else {
    report(id, real, "real");
  }
}
console.log(out.join("\n"));
