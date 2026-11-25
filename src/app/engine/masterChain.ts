/**
 * Master bus shared by live playback and the offline bounce.
 * A compressor for glue, then a final gain. The compressor is not a
 * brickwall limiter: the -1 dBFS ceiling is guaranteed by the attenuate-only
 * peak guard over the rendered buffer (audio/level.ts), not by this chain.
 * Built on BaseAudioContext so an AudioContext and an OfflineAudioContext
 * run the same code with the same numbers.
 */

export const MASTER_CHAIN_SETTINGS = {
  /** dBFS above which the compressor starts reducing gain. */
  threshold: -10,
  /** dB over which the curve eases into compression. */
  knee: 8,
  ratio: 4,
  /** Seconds. */
  attack: 0.005,
  /** Seconds. */
  release: 0.25,
  /** Linear gain of the final stage. */
  outputGain: 1,
} as const;

export interface MasterChain {
  /** Connect every voice here. */
  readonly input: AudioNode;
  /** Connect this to the destination (or leave it for an offline render). */
  readonly output: AudioNode;
  readonly compressor: DynamicsCompressorNode;
  readonly gain: GainNode;
  /** Disconnect the chain's own nodes. */
  dispose(): void;
}

export function createMasterChain(ctx: BaseAudioContext): MasterChain {
  const s = MASTER_CHAIN_SETTINGS;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = s.threshold;
  compressor.knee.value = s.knee;
  compressor.ratio.value = s.ratio;
  compressor.attack.value = s.attack;
  compressor.release.value = s.release;
  const gain = ctx.createGain();
  gain.gain.value = s.outputGain;
  compressor.connect(gain);
  return {
    input: compressor,
    output: gain,
    compressor,
    gain,
    dispose() {
      compressor.disconnect();
      gain.disconnect();
    },
  };
}
