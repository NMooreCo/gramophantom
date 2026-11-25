// The synthesized drum kit and its 16-step Sequence. Lives in the lazy engine chunk.
// Tone is passed in (type-only import here), so table.ts stays the only static importer of "tone".
import type * as ToneNS from "tone";
import { voicesAt, STEPS } from "../audio/grid.js";
import type { DrumVoice, Pattern } from "../audio/grid.js";

type ToneModule = typeof ToneNS;

export interface DrumKit {
  /** Plays one voice at an audio-clock time (seconds). Closed hat chokes the open hat. */
  hit(voice: DrumVoice, time: number): void;
  /** Starts at Transport time 0 and loops 16 steps at "16n". Reads the pattern on every step. */
  sequence: ToneNS.Sequence<number>;
  /** Set a level offset in dB for the whole kit (default 0). */
  setLevel(db: number): void;
  dispose(): void;
}

export interface DrumKitOptions {
  /** Called through Tone.Draw at the audible time of each step. */
  onStep?: (step: number) => void;
}

const CLAP_OFFSETS = [0, 0.012, 0.024] as const;

/**
 * Builds the kit and its sequence. Call after Tone.setContext(...).
 * `destination` is where every synth ends up (the shared context's destination or a gain).
 * `getPattern` is read at each step, so a toggle takes effect the next time that step comes round.
 */
export function createDrumKit(
  tone: ToneModule,
  destination: AudioNode | ToneNS.InputNode,
  getPattern: (time?: number) => Pattern,
  options: DrumKitOptions = {},
): DrumKit {
  const out = new tone.Gain(1);
  out.connect(destination);

  const kick = new tone.MembraneSynth({
    pitchDecay: 0.05,
    octaves: 6,
    oscillator: { type: "sine" },
    envelope: { attack: 0.001, decay: 0.32, sustain: 0.01, release: 0.6 },
  }).connect(out);

  const snareHp = new tone.Filter(1800, "highpass").connect(out);
  const snareNoise = new tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
  }).connect(snareHp);
  const snareBody = new tone.MembraneSynth({
    pitchDecay: 0.01,
    octaves: 2,
    envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1 },
    volume: -12,
  }).connect(out);

  const metal = {
    harmonicity: 5.1,
    modulationIndex: 32,
    resonance: 4000,
    octaves: 1.5,
  };
  const closedHat = new tone.MetalSynth({
    ...metal,
    envelope: { attack: 0.001, decay: 0.05, release: 0.01 },
    volume: -22,
  }).connect(out);
  const openHat = new tone.MetalSynth({
    ...metal,
    envelope: { attack: 0.001, decay: 0.35, release: 0.2 },
    volume: -22,
  }).connect(out);

  const clapBp = new tone.Filter(1500, "bandpass").connect(out);
  const clap = new tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.12, sustain: 0 },
  }).connect(clapBp);

  const hit = (voice: DrumVoice, time: number): void => {
    switch (voice) {
      case "kick":
        kick.triggerAttackRelease("C1", "8n", time);
        break;
      case "snare":
        snareNoise.triggerAttackRelease(0.18, time);
        snareBody.triggerAttackRelease("D3", 0.1, time);
        break;
      case "closed-hat":
        openHat.triggerRelease(time); // choke
        closedHat.triggerAttackRelease("C5", 0.05, time);
        break;
      case "open-hat":
        openHat.triggerAttackRelease("C5", 0.35, time);
        break;
      case "clap":
        for (const offset of CLAP_OFFSETS) clap.triggerAttackRelease(0.12, time + offset);
        break;
    }
  };

  const steps = Array.from({ length: STEPS }, (_, i) => i);
  const sequence = new tone.Sequence<number>(
    (time, step) => {
      for (const voice of voicesAt(getPattern(time), step)) hit(voice, time);
      const onStep = options.onStep;
      if (onStep) tone.getDraw().schedule(() => onStep(step), time);
    },
    steps,
    "16n",
  );
  sequence.loop = true;
  sequence.start(0);

  return {
    hit,
    sequence,
    setLevel(db) {
      out.gain.value = tone.dbToGain(db);
    },
    dispose() {
      sequence.dispose();
      for (const node of [
        kick, snareNoise, snareHp, snareBody, closedHat, openHat, clap, clapBp, out,
      ]) {
        node.dispose();
      }
    },
  };
}
