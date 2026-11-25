// The offline Mixing_Desk (mixing-desk R3.4, R3.5, R4.7, R4.9, R4.10, R5.1, R6.5, R8.2).
// Builds only the nodes a non-neutral strip needs, from `stripNodePlan` and `resolveMix`; nothing else decides a value.
// Pan is two gains into a two-input ChannelMergerNode, never a StereoPannerNode.
import type { MixTrackId } from "../audio/deskModel.js";
import { stripNodePlan } from "../audio/mixParams.js";
import type { MixParams } from "../audio/mixParams.js";
import { roomBuffers } from "./roomCache.js";

export interface OfflineDeskPlan {
  /** From `resolveMix` over every strip the Program shows. */
  params: MixParams;
  /** The strips that have a source in this render. */
  sounding: ReadonlySet<MixTrackId>;
  /** Dry stems: no Level, Pan, Room or master; only Silent_Strips are skipped. */
  dry: boolean;
  /** False for a stem render: the master level is not applied to stems. */
  applyMaster: boolean;
}

export interface OfflineDesk {
  /** The node a source connects to, or null for a Silent_Strip (build no source). "transitions" is the sum. */
  input(id: MixTrackId | "transitions"): AudioNode | null;
}

export function buildOfflineDesk(ctx: BaseAudioContext, dest: AudioNode, plan: OfflineDeskPlan): OfflineDesk {
  const byId = new Map(plan.params.strips.map((s) => [s.id as string, s]));
  if (plan.dry) {
    return { input: (id) => (byId.get(id)?.silent != null && plan.sounding.has(id as MixTrackId) ? null : dest) };
  }

  let sum: AudioNode = dest;
  if (plan.applyMaster && plan.params.master !== 1) {
    const g = ctx.createGain();
    g.gain.value = plan.params.master;
    g.connect(dest);
    sum = g;
  }

  let convolver: ConvolverNode | null = null;
  const audibleSend = plan.params.strips.some((s) => plan.sounding.has(s.id) && s.silent === null && s.send > 0);
  if (audibleSend && plan.params.room !== "off") {
    const impulse = roomBuffers(plan.params.room, ctx.sampleRate);
    const buffer = ctx.createBuffer(2, impulse.left.length, ctx.sampleRate);
    buffer.copyToChannel(impulse.left as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(impulse.right as Float32Array<ArrayBuffer>, 1);
    convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = buffer;
    convolver.connect(sum);
  }

  const heads = new Map<string, AudioNode>();
  const build = (id: string): AudioNode => {
    const p = byId.get(id);
    if (p === undefined || !plan.sounding.has(id as MixTrackId)) return sum;
    const nodes = stripNodePlan(p);
    const sendValue = convolver === null ? null : nodes.send;
    if (nodes.level === null && nodes.pan === null && sendValue === null) return sum;
    // The head is the Level gain, or a unity gain when Pan or a send needs a node to branch from.
    const head = ctx.createGain();
    if (nodes.level !== null) head.gain.value = nodes.level;
    if (nodes.pan === null) {
      head.connect(sum);
    } else {
      const left = ctx.createGain();
      const right = ctx.createGain();
      left.gain.value = nodes.pan[0];
      right.gain.value = nodes.pan[1];
      const merger = ctx.createChannelMerger(2);
      head.connect(left);
      head.connect(right);
      left.connect(merger, 0, 0);
      right.connect(merger, 0, 1);
      merger.connect(sum);
    }
    if (sendValue !== null && convolver !== null) {
      const send = ctx.createGain();
      send.gain.value = sendValue;
      head.connect(send);
      send.connect(convolver);
    }
    return head;
  };

  return {
    input(id) {
      if (id === "transitions") return sum;
      const p = byId.get(id);
      if (p?.silent != null && plan.sounding.has(id)) return null;
      let node = heads.get(id);
      if (node === undefined) {
        node = build(id);
        heads.set(id, node);
      }
      return node;
    },
  };
}
