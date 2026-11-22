// Generates small WAV fixtures for the manual browser checks (spec record-shop, task 14.1).
// Run: npx tsx scripts/make-fixture-stems.ts
// Writes into .cloudflare/fixtures/ (git-ignored). Everything is synthetic: no real audio, no real
// stems. All files are stereo, 16-bit PCM, 44,100 Hz and at most 10 seconds long.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SAMPLE_RATE = 44100;
export const CHANNELS = 2;
export const MAX_SECONDS = 10;

type Samples = Float32Array;

/** Encodes mono samples as a stereo (duplicated), 16-bit PCM WAV file. */
export function encodeWav(mono: Samples, sampleRate = SAMPLE_RATE): Buffer {
  const frames = mono.length;
  const dataBytes = frames * CHANNELS * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * CHANNELS * 2, 28);
  buf.writeUInt16LE(CHANNELS * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, mono[i] ?? 0)) * 32767);
    for (let c = 0; c < CHANNELS; c++) {
      buf.writeInt16LE(v, o);
      o += 2;
    }
  }
  return buf;
}

/** A 120 BPM click track: a short decaying 1 kHz burst on every beat. 8 seconds = 16 beats = 4 bars. */
export function clickTrack(bpm = 120, seconds = 8, sampleRate = SAMPLE_RATE): Samples {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  const beat = (60 / bpm) * sampleRate;
  const clickLen = Math.round(0.03 * sampleRate);
  for (let b = 0; b * beat < out.length; b++) {
    const start = Math.round(b * beat);
    // The first beat of each bar is higher, so the bar line can be heard.
    const hz = b % 4 === 0 ? 1500 : 1000;
    for (let i = 0; i < clickLen && start + i < out.length; i++) {
      out[start + i] = 0.8 * Math.exp(-i / (clickLen / 5)) * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    }
  }
  return out;
}

/** A steady sine with short fades at both ends. */
export function sine(hz = 440, seconds = 8, sampleRate = SAMPLE_RATE): Samples {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  const fade = Math.round(0.01 * sampleRate);
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fade, (out.length - 1 - i) / fade);
    out[i] = 0.5 * edge * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  }
  return out;
}

/** Eight different tones, 0.5 s each, so each of the 8 pads has its own pitch. 4 seconds in all. */
export const PHRASE_TONES_HZ = [262, 294, 330, 349, 392, 440, 494, 523] as const;
export function phrase(sampleRate = SAMPLE_RATE): Samples {
  const each = Math.round(0.5 * sampleRate);
  const out = new Float32Array(each * PHRASE_TONES_HZ.length);
  const fade = Math.round(0.01 * sampleRate);
  PHRASE_TONES_HZ.forEach((hz, n) => {
    for (let i = 0; i < each; i++) {
      const edge = Math.min(1, i / fade, (each - 1 - i) / fade);
      out[n * each + i] = 0.5 * edge * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    }
  });
  return out;
}

export const FIXTURES: readonly { file: string; make: () => Samples }[] = [
  { file: "band-click-120bpm.wav", make: () => clickTrack(120, 8) },
  { file: "voice-sine-440hz.wav", make: () => sine(440, 8) },
  { file: "phrase-eight-tones.wav", make: () => phrase() },
];

function main(): void {
  const dir = join(process.cwd(), ".cloudflare", "fixtures");
  mkdirSync(dir, { recursive: true });
  for (const f of FIXTURES) {
    const samples = f.make();
    if (samples.length / SAMPLE_RATE > MAX_SECONDS) throw new Error(`${f.file} is longer than ${MAX_SECONDS} s`);
    const wav = encodeWav(samples);
    writeFileSync(join(dir, f.file), wav);
    console.log(`${f.file}  ${(samples.length / SAMPLE_RATE).toFixed(1)} s  ${wav.length} bytes`);
  }
}

if (process.argv[1] !== undefined && /make-fixture-stems\.ts$/.test(process.argv[1].replaceAll("\\", "/"))) main();
