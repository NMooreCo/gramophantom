// Declarations for signalsmith-stretch 1.3.2, which ships no types.
// Names come from node_modules/signalsmith-stretch/README.md and SignalsmithStretch.mjs.
// Every method the worklet exposes is wrapped by the factory so that it returns a Promise
// (including latency()); setUpdateInterval is added on the main thread.
// scripts/spike/signalsmith-stretch.d.ts is a separate copy for the spike tsconfig, which does
// not include src/, so the two never share a program.
declare module "signalsmith-stretch" {
  export interface StretchSchedule {
    output?: number;
    active?: boolean;
    input?: number;
    rate?: number;
    semitones?: number;
    tonalityHz?: number;
    formantSemitones?: number;
    formantCompensation?: boolean;
    formantBaseHz?: number;
    loopStart?: number;
    loopEnd?: number;
  }

  export interface StretchNode extends AudioWorkletNode {
    /** Current position in the input buffers, in seconds. Updated by the worklet's time messages. */
    inputTime: number;
    start(
      when?: number | StretchSchedule,
      offset?: number,
      duration?: number,
      rate?: number,
      semitones?: number,
    ): Promise<StretchSchedule>;
    stop(when?: number): Promise<StretchSchedule>;
    schedule(change: StretchSchedule, adjustPrevious?: boolean): Promise<StretchSchedule>;
    /** One typed array per channel, equal length. A second argument is a transfer list. */
    addBuffers(buffers: Float32Array[], transfer?: Transferable[]): Promise<number>;
    dropBuffers(toSeconds?: number): Promise<{ start: number; end: number }>;
    latency(): Promise<number>;
    configure(config: {
      blockMs?: number | null;
      intervalMs?: number;
      splitComputation?: boolean;
      preset?: string;
    }): Promise<void>;
    setUpdateInterval(seconds: number, callback?: (inputTime: number) => void): Promise<void>;
  }

  const SignalsmithStretch: (context: BaseAudioContext, options?: AudioWorkletNodeOptions) => Promise<StretchNode>;
  export default SignalsmithStretch;
}
