// Plain Web Audio drum kit for the offline bounce. Works on any BaseAudioContext.
// It never imports or calls Tone, so a bounce cannot rebind the live table's Tone context.
// Noise comes from a seeded generator, so two renders of the same pattern match sample for sample.
import { voicesAt, stepSeconds, STEPS } from "../audio/grid.js";
import type { DrumVoice, Pattern } from "../audio/grid.js";

export interface OfflineDrumKit {
  /** Plays one voice starting at an absolute context time (seconds). Closed hat chokes open hats. */
  hit(voice: DrumVoice, time: number): void;
  /** Schedules every hit of one 16-step bar. Step n lands at startTime + n * (60 / (tempo * 4)). */
  scheduleBar(pattern: Pattern, startTime: number, tempo: number): void;
  /** Whole-kit level offset in dB (default 0). */
  setLevel(db: number): void;
  dispose(): void;
}

const NOISE_SECONDS = 1;
const NOISE_SEED = 0x6d2b79f5;
const CLAP_OFFSETS = [0, 0.012, 0.024] as const;
const CHOKE_SECONDS = 0.008;
const FLOOR = 0.001;

/** Deterministic white noise in [-1, 1] from a 32-bit LCG (Numerical Recipes constants). */
export function fillNoise(target: Float32Array, seed: number = NOISE_SEED): void {
  let state = seed >>> 0;
  for (let i = 0; i < target.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    target[i] = (state / 0x80000000) - 1;
  }
}

function makeNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  fillNoise(buffer.getChannelData(0));
  return buffer;
}

/** Builds the kit. `destination` is where every voice ends up. */
export function createOfflineDrumKit(
  ctx: BaseAudioContext,
  destination: AudioNode,
): OfflineDrumKit {
  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(destination);
  const noise = makeNoiseBuffer(ctx);
  const live = new Set<AudioNode>();
  /** One choke gain per open hat, with the window in which it sounds. */
  const openHats: { choke: GainNode; start: number; end: number }[] = [];

  const track = (source: AudioScheduledSourceNode, nodes: AudioNode[]): void => {
    live.add(source);
    source.onended = () => {
      live.delete(source);
      for (const n of nodes) n.disconnect();
      source.disconnect();
    };
  };

  /** Gain envelope: silent at `time`, ramps up over `attack`, then decays to silence by `time + length`. */
  const envelope = (
    gain: AudioParam, time: number, peak: number, attack: number, length: number,
  ): void => {
    gain.setValueAtTime(0, time);
    gain.linearRampToValueAtTime(peak, time + attack);
    gain.exponentialRampToValueAtTime(FLOOR * peak, time + length);
    gain.linearRampToValueAtTime(0, time + length + 0.005);
  };

  const noiseBurst = (
    time: number, type: BiquadFilterType, frequency: number, q: number,
    peak: number, length: number, target: AudioNode,
  ): void => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    envelope(gain.gain, time, peak, 0.001, length);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(target);
    track(src, [filter, gain]);
    src.start(time, 0);
    src.stop(time + length + 0.02);
  };

  const kick = (time: number): void => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(190, time);
    osc.frequency.exponentialRampToValueAtTime(40, time + 0.06);
    const gain = ctx.createGain();
    envelope(gain.gain, time, 0.9, 0.002, 0.4);
    osc.connect(gain);
    gain.connect(out);
    track(osc, [gain]);
    osc.start(time);
    osc.stop(time + 0.45);
  };

  const snare = (time: number): void => {
    noiseBurst(time, "highpass", 1800, 0.7, 0.5, 0.18, out);
    const body = ctx.createOscillator();
    body.type = "triangle";
    body.frequency.setValueAtTime(220, time);
    body.frequency.exponentialRampToValueAtTime(150, time + 0.05);
    const gain = ctx.createGain();
    envelope(gain.gain, time, 0.3, 0.001, 0.1);
    body.connect(gain);
    gain.connect(out);
    track(body, [gain]);
    body.start(time);
    body.stop(time + 0.12);
  };

  const hat = (time: number, length: number, open: boolean): void => {
    if (!open) {
      for (const h of openHats) {
        if (h.start <= time && time < h.end) {
          h.choke.gain.setValueAtTime(1, time);
          h.choke.gain.linearRampToValueAtTime(0, time + CHOKE_SECONDS);
        }
      }
    }
    let target: AudioNode = out;
    if (open) {
      const choke = ctx.createGain();
      choke.gain.value = 1;
      choke.connect(out);
      openHats.push({ choke, start: time, end: time + length });
      target = choke;
    }
    noiseBurst(time, "highpass", 7000, 0.7, 0.18, length, target);
  };

  const clap = (time: number): void => {
    for (const offset of CLAP_OFFSETS) {
      noiseBurst(time + offset, "bandpass", 1500, 1.2, 0.45, 0.12, out);
    }
  };

  const hit = (voice: DrumVoice, time: number): void => {
    if (!Number.isFinite(time) || time < 0) return;
    switch (voice) {
      case "kick": kick(time); break;
      case "snare": snare(time); break;
      case "closed-hat": hat(time, 0.05, false); break;
      case "open-hat": hat(time, 0.35, true); break;
      case "clap": clap(time); break;
    }
  };

  const scheduleBar = (pattern: Pattern, startTime: number, tempo: number): void => {
    if (!Number.isFinite(tempo) || tempo <= 0 || !Number.isFinite(startTime)) return;
    const step = stepSeconds(tempo);
    for (let s = 0; s < STEPS; s++) {
      for (const voice of voicesAt(pattern, s)) hit(voice, startTime + s * step);
    }
  };

  return {
    hit,
    scheduleBar,
    setLevel(db) {
      out.gain.value = 10 ** (db / 20);
    },
    dispose() {
      for (const source of live) {
        try { (source as AudioScheduledSourceNode).stop(); } catch { /* not started or already stopped */ }
      }
      for (const h of openHats) h.choke.disconnect();
      openHats.length = 0;
      out.disconnect();
    },
  };
}
