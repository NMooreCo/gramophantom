// Spirit synth voices (Requirements 4.1, 4.2, 5.2, 5.9, 9.1-9.3).
// Plain Web Audio on any BaseAudioContext (live or offline), no Tone. Every
// frequency, ratio and gain comes from a VoiceParams built by paramsFor; the
// Engine only applies those numbers and scales by velocity / 127.

import type { Patch } from "../audio/patchSchema.js";
import type { RecordKey } from "../audio/recordKey.js";
import { EngineNotBuiltError, paramsFor } from "../audio/synthParams/index.js";
import type { VoiceParams } from "../audio/synthParams/types.js";

export const MAX_VOICES = 8;
/** Smallest attack and release the Engine will ramp over, in seconds. */
export const MIN_ATTACK_S = 0.003;
export const MIN_RELEASE_S = 0.01;
/** releaseAll ramps to silence within this many seconds. */
export const RELEASE_ALL_S = 0.1;
/** Sources are stopped no later than this after releaseAll. */
export const RETIRE_S = 0.5;

/** Ether pad: the LFO moves the cutoff by this fraction of it, either side. */
export const PAD_SWEEP_FRACTION = 0.5;
/** Upright bass pluck: burst length (s), noise level against the body gain, and PRNG seed. */
export const PLUCK_BURST_S = 0.03;
export const PLUCK_NOISE_LEVEL = 0.5;
const NOISE_SEED = 0x9e3779b9;

const ENGINES: ReadonlySet<string> = new Set([
  "sampler",
  "theremin",
  "music-box",
  "parlour-organ",
  "ether-pad",
  "upright-bass",
]);

/** mulberry32: a small seeded PRNG, so live and offline noise match. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type NoteRefusal = "no-phrase" | "engine-unavailable";
export type NoteResult = { ok: true } | { ok: false; reason: NoteRefusal };

export interface SynthPartDeps {
  /** The part's current Patch, or null when it has none. */
  getPatch: () => Patch | null;
  /** The record's key, or null when unknown. */
  key: () => RecordKey | null;
  /** The Sampler's source buffer for a `source` code (0 = phrase, 1..8 = pad slice). */
  getSource: (sourceCode: number) => AudioBuffer | null;
}

export interface SynthPart {
  noteOn(note: number, velocity: number, time: number): NoteResult;
  noteOff(note: number, time: number): void;
  releaseAll(time: number): void;
  setVolume(volume: number): void;
  activeCount(): number;
  dispose(): void;
}

interface Voice {
  id: number;
  note: number;
  gain: GainNode;
  nodes: AudioNode[];
  sources: (AudioScheduledSourceNode)[];
  /** Move pitch to a new target over `glideSec` (monophonic legato). */
  glideTo: (params: VoiceParams, time: number) => void;
  releaseSec: number;
  released: boolean;
}

function cancelHold(param: AudioParam, time: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === "function") {
    p.cancelAndHoldAtTime(time);
  } else {
    param.cancelScheduledValues(time);
  }
}

function releaseVoice(voice: Voice, time: number, seconds: number): number {
  if (voice.released) return time;
  voice.released = true;
  const rel = Math.max(MIN_RELEASE_S, seconds);
  const g = voice.gain.gain;
  cancelHold(g, time);
  g.linearRampToValueAtTime(0, time + rel);
  const stopAt = time + rel + 0.01;
  for (const s of voice.sources) {
    try {
      s.stop(stopAt);
    } catch {
      // already stopped
    }
  }
  return stopAt;
}

function retire(voice: Voice): void {
  for (const n of voice.nodes) {
    try {
      n.disconnect();
    } catch {
      // already disconnected
    }
  }
}

export function createSynthPart(ctx: BaseAudioContext, destination: AudioNode, deps: SynthPartDeps): SynthPart {
  const out = ctx.createGain();
  out.connect(destination);
  const voices = new Map<number, Voice>(); // insertion order = age
  let nextId = 1;
  let disposed = false;
  const noiseCache = new Map<number, AudioBuffer>();

  function applyEnvelope(g: AudioParam, time: number, params: VoiceParams, peak: number): void {
    const attack = Math.max(MIN_ATTACK_S, params.times.attack);
    const decay = Math.max(0, params.times.decay);
    g.setValueAtTime(0, time);
    g.linearRampToValueAtTime(peak, time + attack);
    if (decay > 0 && params.times.sustain < 1) {
      g.linearRampToValueAtTime(peak * params.times.sustain, time + attack + decay);
    }
  }

  function addLfo(target: AudioParam, rateHz: number, cents: number, time: number, voice: Voice): void {
    if (!(cents > 0) || !(rateHz > 0)) return;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rateHz;
    const depth = ctx.createGain();
    depth.gain.value = cents;
    lfo.connect(depth);
    depth.connect(target);
    lfo.start(time);
    voice.sources.push(lfo);
    voice.nodes.push(lfo, depth);
  }

  function dropVoice(v: Voice): void {
    voices.delete(v.id);
    retire(v);
  }

  function buildSampler(
    params: VoiceParams,
    velocity: number,
    time: number,
    note: number,
  ): Voice | "no-phrase" {
    const x = params.extra;
    const buffer = deps.getSource(x["source"] ?? 0);
    if (buffer === null || buffer.length === 0) return "no-phrase";
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const ratio = params.freqs[0] ?? 1;
    src.playbackRate.value = ratio;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = x["cutoffHz"] ?? 18000;
    filter.Q.value = x["resonanceDb"] ?? 0;
    const gain = ctx.createGain();
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    const peak = (params.gains[0] ?? 1) * (velocity / 127);
    applyEnvelope(gain.gain, time, params, peak);

    const voice: Voice = {
      id: nextId++,
      note,
      gain,
      nodes: [src, filter, gain],
      sources: [src],
      glideTo: (p, t) => {
        const target = p.freqs[0] ?? 1;
        const glide = p.extra["glideSec"] ?? 0;
        cancelHold(src.playbackRate, t);
        src.playbackRate.setTargetAtTime(target, t, Math.max(0.001, glide / 3));
      },
      releaseSec: params.times.release,
      released: false,
    };
    // Warble: wow and flutter on detune, in cents.
    addLfo(src.detune, x["wowHz"] ?? 0, x["wowCents"] ?? 0, time, voice);
    addLfo(src.detune, x["flutterHz"] ?? 0, x["flutterCents"] ?? 0, time, voice);

    const start = Math.min(Math.max(0, x["startSec"] ?? 0), buffer.duration);
    const rawEnd = x["endSec"] ?? 0;
    const end = rawEnd > start ? Math.min(rawEnd, buffer.duration) : buffer.duration;
    if ((x["loop"] ?? 0) === 1) {
      src.loop = true;
      src.loopStart = start;
      src.loopEnd = end;
      src.start(time, start);
    } else {
      src.start(time, start, end - start);
    }
    src.onended = () => {
      if (voices.get(voice.id) === voice) dropVoice(voice);
      else retire(voice);
    };
    return voice;
  }

  function buildTheremin(params: VoiceParams, velocity: number, time: number, note: number): Voice {
    const x = params.extra;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const freq = params.freqs[0] ?? 440;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(out);
    applyEnvelope(gain.gain, time, params, (params.gains[0] ?? 1) * (velocity / 127));
    const voice: Voice = {
      id: nextId++,
      note,
      gain,
      nodes: [osc, gain],
      sources: [osc],
      glideTo: (p, t) => {
        const target = p.freqs[0] ?? freq;
        const glide = p.extra["portamentoSec"] ?? 0;
        cancelHold(osc.frequency, t);
        osc.frequency.setTargetAtTime(target, t, Math.max(0.001, glide / 3));
      },
      releaseSec: params.times.release,
      released: false,
    };
    addLfo(osc.detune, x["vibratoRateHz"] ?? 0, x["vibratoDepthCents"] ?? 0, time, voice);
    osc.start(time);
    osc.onended = () => {
      if (voices.get(voice.id) === voice) dropVoice(voice);
      else retire(voice);
    };
    return voice;
  }

  function finishOnEnd(voice: Voice, src: AudioScheduledSourceNode): void {
    src.onended = () => {
      if (voices.get(voice.id) === voice) dropVoice(voice);
      else retire(voice);
    };
  }

  /** Stop a self-ending voice (sustain 0) once its decay has run out. */
  function stopAfterDecay(voice: Voice, params: VoiceParams, time: number): void {
    if (!(params.times.decay > 0) || params.times.sustain > 0) return;
    const attack = Math.max(MIN_ATTACK_S, params.times.attack);
    const stopAt = time + attack + params.times.decay + 0.02;
    for (const s of voice.sources) {
      try {
        s.stop(stopAt);
      } catch {
        // already stopped
      }
    }
  }

  function newOsc(type: OscillatorType, freq: number, time: number, voice: Voice): OscillatorNode {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.start(time);
    voice.sources.push(osc);
    voice.nodes.push(osc);
    return osc;
  }

  function emptyVoice(note: number, gain: GainNode, params: VoiceParams): Voice {
    return {
      id: nextId++,
      note,
      gain,
      nodes: [gain],
      sources: [],
      glideTo: () => {},
      releaseSec: params.times.release,
      released: false,
    };
  }

  function noiseBuffer(): AudioBuffer {
    const key = ctx.sampleRate;
    const cached = noiseCache.get(key);
    if (cached) return cached;
    const length = Math.max(1, Math.round(ctx.sampleRate * PLUCK_BURST_S));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    const rand = seededRandom(NOISE_SEED);
    for (let i = 0; i < length; i++) {
      // Linear fade so the burst has no click at its end.
      data[i] = (rand() * 2 - 1) * (1 - i / length);
    }
    noiseCache.set(key, buf);
    return buf;
  }

  function buildMusicBox(params: VoiceParams, velocity: number, time: number, note: number): Voice {
    const gain = ctx.createGain();
    gain.connect(out);
    const voice = emptyVoice(note, gain, params);
    const carrier = newOsc("sine", params.freqs[0] ?? 440, time, voice);
    const modulator = newOsc("sine", params.freqs[1] ?? 440, time, voice);
    const fm = ctx.createGain();
    fm.gain.value = params.gains[1] ?? 0; // Hz of frequency deviation
    modulator.connect(fm);
    fm.connect(carrier.frequency);
    carrier.connect(gain);
    voice.nodes.push(fm);
    applyEnvelope(gain.gain, time, params, (params.gains[0] ?? 1) * (velocity / 127));
    stopAfterDecay(voice, params, time);
    finishOnEnd(voice, carrier);
    return voice;
  }

  function buildOrgan(params: VoiceParams, velocity: number, time: number, note: number): Voice {
    const gain = ctx.createGain();
    gain.connect(out);
    const voice = emptyVoice(note, gain, params);
    let first: OscillatorNode | null = null;
    params.freqs.forEach((f, i) => {
      const osc = newOsc("sine", f, time, voice);
      const g = ctx.createGain();
      g.gain.value = params.gains[i] ?? 0;
      osc.connect(g);
      g.connect(gain);
      voice.nodes.push(g);
      first ??= osc;
    });
    applyEnvelope(gain.gain, time, params, velocity / 127);
    if (first) finishOnEnd(voice, first);
    return voice;
  }

  function buildEtherPad(params: VoiceParams, velocity: number, time: number, note: number): Voice {
    const x = params.extra;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = x["cutoffHz"] ?? 18000;
    filter.connect(gain);
    gain.connect(out);
    const voice = emptyVoice(note, gain, params);
    voice.nodes.push(filter);
    let first: OscillatorNode | null = null;
    params.freqs.forEach((f, i) => {
      const osc = newOsc("sawtooth", f, time, voice);
      const g = ctx.createGain();
      g.gain.value = params.gains[i] ?? 0;
      osc.connect(g);
      g.connect(filter);
      voice.nodes.push(g);
      first ??= osc;
    });
    // Slow sweep of the cutoff: depth is a fixed fraction of the cutoff.
    addLfo(filter.frequency, x["sweepRateHz"] ?? 0, (x["cutoffHz"] ?? 0) * PAD_SWEEP_FRACTION, time, voice);
    applyEnvelope(gain.gain, time, params, velocity / 127);
    if (first) finishOnEnd(voice, first);
    return voice;
  }

  function buildUprightBass(params: VoiceParams, velocity: number, time: number, note: number): Voice {
    const x = params.extra;
    const gain = ctx.createGain();
    gain.connect(out);
    const voice = emptyVoice(note, gain, params);
    const body = newOsc("sine", params.freqs[0] ?? 55, time, voice);
    const sub = newOsc("sine", params.freqs[1] ?? 27.5, time, voice);
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = params.gains[0] ?? 1;
    const subGain = ctx.createGain();
    subGain.gain.value = params.gains[1] ?? 0;
    body.connect(bodyGain);
    sub.connect(subGain);
    bodyGain.connect(gain);
    subGain.connect(gain);
    // The pluck: a short seeded noise burst through a low-pass filter.
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer();
    const pluck = ctx.createBiquadFilter();
    pluck.type = "lowpass";
    pluck.frequency.value = x["pluckCutoffHz"] ?? 2000;
    const pluckGain = ctx.createGain();
    pluckGain.gain.value = (params.gains[0] ?? 1) * PLUCK_NOISE_LEVEL;
    noise.connect(pluck);
    pluck.connect(pluckGain);
    pluckGain.connect(gain);
    noise.start(time);
    voice.sources.push(noise);
    voice.nodes.push(bodyGain, subGain, noise, pluck, pluckGain);
    applyEnvelope(gain.gain, time, params, velocity / 127);
    stopAfterDecay(voice, params, time);
    finishOnEnd(voice, body);
    return voice;
  }

  function noteOn(note: number, velocity: number, time: number): NoteResult {
    if (disposed) return { ok: false, reason: "engine-unavailable" };
    const patch = deps.getPatch();
    if (patch === null) return { ok: false, reason: "engine-unavailable" };
    let params: VoiceParams;
    try {
      params = paramsFor(patch.engine, patch, note, deps.key());
    } catch (e) {
      if (e instanceof EngineNotBuiltError) return { ok: false, reason: "engine-unavailable" };
      throw e;
    }
    const engine = patch.engine;
    if (!ENGINES.has(engine)) return { ok: false, reason: "engine-unavailable" };

    // Monophonic legato: a glide time on a held voice slides it to the new pitch.
    const glide =
      engine === "sampler" ? (params.extra["glideSec"] ?? 0) : engine === "theremin" ? (params.extra["portamentoSec"] ?? 0) : 0;
    if (glide > 0) {
      for (const v of voices.values()) {
        if (!v.released) {
          v.glideTo(params, time);
          v.note = note;
          return { ok: true };
        }
      }
    }

    let built: Voice | "no-phrase";
    switch (engine) {
      case "sampler":
        built = buildSampler(params, velocity, time, note);
        break;
      case "theremin":
        built = buildTheremin(params, velocity, time, note);
        break;
      case "music-box":
        built = buildMusicBox(params, velocity, time, note);
        break;
      case "parlour-organ":
        built = buildOrgan(params, velocity, time, note);
        break;
      case "ether-pad":
        built = buildEtherPad(params, velocity, time, note);
        break;
      default:
        built = buildUprightBass(params, velocity, time, note);
    }
    if (built === "no-phrase") return { ok: false, reason: "no-phrase" };

    voices.set(built.id, built);
    // Cap at 8 sounding voices: the oldest still-sounding one is released with a ramp.
    let sounding = 0;
    for (const v of voices.values()) if (!v.released) sounding++;
    if (sounding > MAX_VOICES) {
      for (const v of voices.values()) {
        if (!v.released) {
          releaseVoice(v, time, Math.max(MIN_RELEASE_S, v.releaseSec));
          break;
        }
      }
    }
    return { ok: true };
  }

  function noteOff(note: number, time: number): void {
    for (const v of voices.values()) {
      if (v.note === note && !v.released) {
        releaseVoice(v, time, v.releaseSec);
        return;
      }
    }
  }

  function releaseAll(time: number): void {
    for (const v of voices.values()) {
      releaseVoice(v, time, Math.min(RELEASE_ALL_S, Math.max(MIN_RELEASE_S, v.releaseSec)));
    }
    // Sources are stopped at time + <= 0.11 s; the onended handler disconnects them.
    // Nodes of voices that never fire onended are disconnected by dispose().
  }

  function setVolume(volume: number): void {
    const v = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0));
    cancelHold(out.gain, ctx.currentTime);
    out.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
  }

  function dispose(): void {
    if (disposed) return;
    releaseAll(ctx.currentTime);
    disposed = true;
    // releaseAll already scheduled every source's stop (within 0.11 s, under RETIRE_S);
    // each voice disconnects itself on ended. The output node goes after the ramp.
    voices.clear();
    out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
    out.gain.linearRampToValueAtTime(0, ctx.currentTime + RETIRE_S);
    // Leave the output node connected only until the ramp has finished.
    setTimeout(() => {
      try {
        out.disconnect();
      } catch {
        // already disconnected
      }
    }, RETIRE_S * 1000);
  }

  return {
    noteOn,
    noteOff,
    releaseAll,
    setVolume,
    activeCount: () => {
      let n = 0;
      for (const v of voices.values()) if (!v.released) n++;
      return n;
    },
    dispose,
  };
}
