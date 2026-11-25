// Feature: mixing-desk, Property 99: Live and offline node parameters agree
// **Validates: Requirements 5.1, 5.11**
// The live desk (createDeskGraph + apply) and the offline desk (buildOfflineDesk) both read only resolveMix and
// stripNodePlan, so every parameter value each one sets must be equal, exactly (Object.is), for every strip and
// the master. Recording stand-in contexts only; no real AudioContext.
import fc from "fast-check";
import { describe, it } from "vitest";
import type { MixTrackId } from "../../src/app/audio/deskModel.js";
import { resolveMix } from "../../src/app/audio/mixParams.js";
import { createDeskGraph } from "../../src/app/engine/deskGraph.js";
import { buildOfflineDesk } from "../../src/app/engine/deskOffline.js";
import { deskMix, deskMixFor, mixTrackId } from "./desk-generators.js";

// ---- Offline recording stand-in -------------------------------------------------------------------------------
class OParam {
  value = 1;
}
class ONode {
  readonly outs: ONode[] = [];
  connect<T>(node: T): T {
    this.outs.push(node as unknown as ONode);
    return node;
  }
}
class OGain extends ONode {
  readonly gain = new OParam();
}
class OMerger extends ONode {}
class OConvolver extends ONode {
  normalize = true;
  buffer: unknown = null;
}
class OContext {
  readonly sampleRate = 48000;
  readonly convolvers: OConvolver[] = [];
  createGain(): OGain {
    return new OGain();
  }
  createChannelMerger(): OMerger {
    return new OMerger();
  }
  createConvolver(): OConvolver {
    const c = new OConvolver();
    this.convolvers.push(c);
    return c;
  }
  createBuffer(channels: number, length: number): { copyToChannel(): void; channels: number; length: number } {
    return { copyToChannel() {}, channels, length };
  }
}

// ---- Live recording stand-in ----------------------------------------------------------------------------------
class LParam {
  value = 1;
  cancelScheduledValues(): LParam {
    return this;
  }
  setValueAtTime(): LParam {
    return this;
  }
  linearRampToValueAtTime(): LParam {
    return this;
  }
}
class LNode {
  connect<T>(node: T): T {
    return node;
  }
  disconnect(): void {}
}
class LGain extends LNode {
  readonly gain = new LParam();
}
class LContext {
  sampleRate = 48000;
  currentTime = 0;
  createGain(): LGain {
    return new LGain();
  }
  createChannelMerger(): LNode {
    return new LNode();
  }
  createConvolver(): LNode & { normalize: boolean; buffer: unknown } {
    return Object.assign(new LNode(), { normalize: true, buffer: null as unknown });
  }
  createBuffer(channels: number, length: number): { copyToChannel(): void; channels: number; length: number } {
    return { copyToChannel() {}, channels, length };
  }
}

interface Values {
  level: number;
  panLeft: number;
  panRight: number;
  send: number;
}

/** Read what the offline desk set for one id, from the nodes it built. */
function offlineValues(desk: ReturnType<typeof buildOfflineDesk>, id: MixTrackId, dest: ONode, sum: ONode): Values | null {
  const head = desk.input(id) as unknown as ONode | null;
  if (head === null) return null; // Silent_Strip: no source is built
  const v: Values = { level: 1, panLeft: 1, panRight: 1, send: 0 }; // (a) no node = neutral
  if (head === dest || head === sum) return v; // the strip needed no node of its own
  if (!(head instanceof OGain)) throw new Error("strip head is not a gain");
  v.level = head.gain.value;
  for (const out of head.outs) {
    if (!(out instanceof OGain)) continue;
    if (out.outs[0] instanceof OMerger) {
      // the two pan gains are the first two gains the head connects to, left then right
      if (v.panLeft === 1 && v.panRight === 1 && head.outs.indexOf(out) === 0) {
        v.panLeft = out.gain.value;
        const right = head.outs[1];
        if (!(right instanceof OGain)) throw new Error("pan-right missing");
        v.panRight = right.gain.value;
      }
    } else if (out.outs[0] instanceof OConvolver) {
      v.send = out.gain.value;
    }
  }
  return v;
}

describe("Property 99: live and offline node parameters agree", () => {
  it("sets exactly equal values for every strip, the master and the room return", () => {
    const arb = fc
      .uniqueArray(mixTrackId(), { maxLength: 10 })
      .chain((ids) => fc.tuple(fc.constant(ids), fc.oneof(deskMixFor(ids), deskMix())));
    fc.assert(
      fc.property(arb, ([ids, mix]) => {
        const params = resolveMix(mix, ids);

        // Offline: every id sounds.
        const octx = new OContext();
        const dest = new OGain();
        const offline = buildOfflineDesk(octx as unknown as BaseAudioContext, dest as unknown as AudioNode, {
          params,
          sounding: new Set(ids),
          dry: false,
          applyMaster: true,
        });
        const sum = offline.input("transitions") as unknown as ONode;
        const offlineById = new Map<string, Values | null>();
        for (const id of ids) offlineById.set(id, offlineValues(offline, id, dest, sum));
        // (a) no master node = master 1
        const offlineMaster = sum === dest ? 1 : (sum as OGain).gain.value;

        // Live: head(id) for every id, then apply.
        const lctx = new LContext();
        const live = createDeskGraph(lctx as unknown as AudioContext, new LNode() as unknown as AudioNode, {
          meterClock: { add: () => () => {} },
          setTimer: () => 0,
          clearTimer: () => {},
        });
        for (const id of ids) live.head(id);
        live.apply(params);
        const snap = live.snapshot();
        const liveVal = (key: string, neutral: number): number => snap.get(key) ?? neutral; // (a)

        if (!Object.is(liveVal("master", 1), offlineMaster)) {
          throw new Error(`master: live ${liveVal("master", 1)} offline ${offlineMaster}`);
        }
        for (const p of params.strips) {
          const off = offlineById.get(p.id);
          if (off === undefined) throw new Error(`no offline result for ${p.id}`);
          const liveLevel = liveVal(`level:${p.id}`, 1);
          if (off === null) {
            // (b) Silent_Strip: offline builds no source (level 0, nothing else); live ramps level to 0.
            if (p.silent === null) throw new Error(`${p.id}: offline null for an audible strip`);
            if (!Object.is(liveLevel, 0)) throw new Error(`${p.id}: silent, live level ${liveLevel}, offline 0`);
            continue;
          }
          if (p.silent !== null) throw new Error(`${p.id}: offline built a source for a silent strip`);
          const checks: [string, number, number][] = [
            ["level", liveLevel, off.level],
            ["pan-left", liveVal(`pan-left:${p.id}`, 1), off.panLeft],
            ["pan-right", liveVal(`pan-right:${p.id}`, 1), off.panRight],
            ["send", liveVal(`send:${p.id}`, 0), off.send],
          ];
          for (const [name, l, o] of checks) {
            if (!Object.is(l, o)) throw new Error(`${p.id} ${name}: live ${l} offline ${o}`);
          }
        }

        // (c) room return: compare only when the offline convolver exists. Offline connects it to the sum
        // with no return gain (neutral 1); live must hold a return gain of 1 for that Room.
        if (octx.convolvers.length > 0) {
          if (params.room === "off") throw new Error("offline convolver with Room off");
          const ret = liveVal(`return:${params.room}`, 1);
          if (!Object.is(ret, 1)) throw new Error(`return:${params.room}: live ${ret} offline 1`);
        }
        live.dispose();
      }),
      { numRuns: 300 },
    );
  });
});
