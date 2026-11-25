// paramsFor: the one entry point from a Patch and a note to VoiceParams. Pure.

import type { Patch } from "../patchSchema.js";
import { detune } from "./detune.js";
import type { RecordKey } from "../recordKey.js";
import { etherPadParams } from "./etherPad.js";
import { musicBoxParams } from "./musicBox.js";
import { parlourOrganParams } from "./parlourOrgan.js";
import { samplerParams, samplerRoot } from "./sampler.js";
import { thereminParams } from "./theremin.js";
import { uprightBassParams } from "./uprightBass.js";
import type { EngineKind, VoiceParams } from "./types.js";

export type { EngineKind, VoiceParams } from "./types.js";
export { samplerRoot } from "./sampler.js";

/** Thrown for an Engine_Kind whose parameter function is not built yet; the Engine catches it. */
export class EngineNotBuiltError extends Error {
  readonly kind: EngineKind;
  constructor(kind: EngineKind) {
    super(`The "${kind}" engine is not built yet.`);
    this.name = "EngineNotBuiltError";
    this.kind = kind;
  }
}

/**
 * Voice numbers for `note` on `patch`. When the patch's tuneToRecord is 1,
 * every frequency (or the Sampler's rate ratio) is detuned once by `key.cents`
 * (0 when there is no key); when it is 0, the key's cents are ignored. The
 * Sampler's root is the key's tonic in octave 4, else C4.
 */
export function paramsFor(kind: EngineKind, patch: Patch, note: number, key: RecordKey | null): VoiceParams {
  let voice: VoiceParams;
  switch (kind) {
    case "sampler":
      voice = samplerParams(patch.params, note, samplerRoot(key));
      break;
    case "theremin":
      voice = thereminParams(patch.params, note);
      break;
    case "music-box":
      voice = musicBoxParams(patch.params, note);
      break;
    case "parlour-organ":
      voice = parlourOrganParams(patch.params, note);
      break;
    case "ether-pad":
      voice = etherPadParams(patch.params, note);
      break;
    case "upright-bass":
      voice = uprightBassParams(patch.params, note);
      break;
    default:
      throw new EngineNotBuiltError(kind);
  }
  if (patch.params["tuneToRecord"] === 1) {
    voice = { ...voice, freqs: voice.freqs.map((f) => detune(f, key?.cents ?? 0)) };
  }
  return voice;
}
