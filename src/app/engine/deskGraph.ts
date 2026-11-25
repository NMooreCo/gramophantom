// The live Mixing_Desk graph (mixing-desk R2.13, R3.4 to R3.9, R4.7, R4.9 to R4.11, R5.7, R11.7, R11.12, R15.5 to R15.7).
// Same topology as the offline desk (deskOffline.ts) for the parts that exist, and every node is set to a value
// read from `stripNodePlan` over `resolveMix`'s output, so the live and offline values can be compared exactly.
//
//   source -> head (Level gain, or unity) -+-> sum                         (Pan 0, never panned so far)
//                                          +-> panLeft / panRight -> ChannelMerger(2) -> sum   (a pan tail exists)
//                                          +-> send gain -> roomBus -> convolver(room) -> return(room) -> sum
//   sum = deskOut, a gain whose value is Master_Level, connected to `out`.
//
// Test hook (read every value the graph sets): `deps.onSet` is called for each parameter set, with the key, the
// target value and whether it was set directly (a new node) or ramped. `snapshot()` returns the current target of
// every parameter that has a node. Keys: `level:<id>`, `pan-left:<id>`, `pan-right:<id>`, `send:<id>`, `master`,
// `return:<room>`. A parameter without a node is at its neutral value (1 for level, pan gains and master, 0 for send).
// Nothing in this module reads a clock: ramps use `ctx.currentTime`, and the Room disconnect uses `deps.setTimer`.
import type { MixTrackId, RoomChoice } from "../audio/deskModel.js";
import { stripNodePlan } from "../audio/mixParams.js";
import type { MixParams } from "../audio/mixParams.js";
import type { RoomName } from "../audio/roomImpulse.js";
import { METER_WINDOW } from "./meterClock.js";
import type { MeterClock, MeterSink } from "./meterClock.js";
import { roomBuffers } from "./roomCache.js";

/** Length of every parameter move, in seconds (480 samples at 48 kHz). */
export const DESK_RAMP_S = 0.01;
/** Crossfade between two Rooms, and the fade to `off`, in seconds. */
export const ROOM_FADE_S = 0.05;
/** The old Room is disconnected this long after its fade starts, in ms. */
export const ROOM_DISCONNECT_MS = 60;

export interface DeskSet {
  key: string;
  value: number;
  /** "direct": a new node took the value. "ramp": cancel, hold, then a linear ramp. */
  how: "direct" | "ramp";
}

export interface DeskDeps {
  /** Meters register here. The graph never disposes it. */
  meterClock: Pick<MeterClock, "add"> & Partial<Pick<MeterClock, "clear">>;
  /** setTimeout stand-in; returns a handle for `clearTimer`. */
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** Test hook: every parameter set. */
  onSet?(set: DeskSet): void;
  /** Called when `notice` changes. */
  onNotice?(notice: string | null): void;
}

export interface DeskGraph {
  /** The node a source for `id` connects to. A unity gain, created on first call and kept. */
  head(id: MixTrackId): AudioNode;
  /** deskOut: the sum in front of the tape stage / master chain. Riser and transition nodes connect here. */
  readonly sum: AudioNode;
  /** Apply Mix_Params. Sets only the parameters whose value changed (R15.7). */
  apply(params: MixParams): void;
  /** Sticky for the visit: from now on analysers can exist. */
  activate(): void;
  /** Meter a strip (after Level, before Pan) or the master (the sum). Returns the stop function. One sink per key. */
  watch(id: MixTrackId | "master", sink: MeterSink): () => void;
  /** "Clear over" (R11.9): resets the meter's held over mark and level. */
  clearOver(id: MixTrackId | "master"): void;
  /** Text for the Mix_Panel when a Room could not be built, else null. The stored Room choice is never changed. */
  readonly notice: string | null;
  /** Test hook: the current target of every parameter that has a node. */
  snapshot(): ReadonlyMap<string, number>;
  dispose(): void;
}

interface PanTail {
  left: GainNode;
  right: GainNode;
  merger: ChannelMergerNode;
}

interface Strip {
  head: GainNode;
  pan: PanTail | null;
  send: GainNode | null;
}

interface RoomEntry {
  convolver: ConvolverNode;
  ret: GainNode;
  connected: boolean;
  timer: unknown;
}

interface Watch {
  sink: MeterSink;
  stop: (() => void) | null;
}

export function createDeskGraph(ctx: AudioContext, out: AudioNode, deps: DeskDeps): DeskGraph {
  const values = new Map<string, number>();
  const strips = new Map<string, Strip>();
  const rooms = new Map<RoomName, RoomEntry>();
  const watches = new Map<string, Watch>();
  let bus: GainNode | null = null;
  let activeRoom: RoomName | null = null;
  let requestedRoom: RoomChoice = "off";
  let active = false;
  let disposed = false;
  let notice: string | null = null;

  const sum = ctx.createGain();
  sum.connect(out);
  values.set("master", 1);

  function setNotice(next: string | null): void {
    if (next === notice) return;
    notice = next;
    deps.onNotice?.(next);
  }

  /** A node that already exists: cancel, hold, ramp. */
  function move(param: AudioParam, target: number, seconds: number): void {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + seconds);
  }

  /** Move an existing node's parameter if its value changed. */
  function ramp(key: string, param: AudioParam, target: number, seconds = DESK_RAMP_S): void {
    if (values.get(key) === target) return;
    values.set(key, target);
    move(param, target, seconds);
    deps.onSet?.({ key, value: target, how: "ramp" });
  }

  /** A new node takes its value directly. */
  function direct(key: string, param: AudioParam, target: number): void {
    values.set(key, target);
    param.value = target;
    deps.onSet?.({ key, value: target, how: "direct" });
  }

  function ensureStrip(id: string): Strip {
    let s = strips.get(id);
    if (s === undefined) {
      const head = ctx.createGain();
      head.connect(sum);
      values.set(`level:${id}`, 1);
      s = { head, pan: null, send: null };
      strips.set(id, s);
    }
    return s;
  }

  function ensurePan(id: string, s: Strip, pan: readonly [number, number]): PanTail {
    if (s.pan !== null) return s.pan;
    const left = ctx.createGain();
    const right = ctx.createGain();
    direct(`pan-left:${id}`, left.gain, pan[0]);
    direct(`pan-right:${id}`, right.gain, pan[1]);
    const merger = ctx.createChannelMerger(2);
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(sum);
    s.head.connect(left);
    s.head.connect(right);
    s.head.disconnect(sum);
    s.pan = { left, right, merger };
    return s.pan;
  }

  function ensureBus(): GainNode {
    if (bus === null) bus = ctx.createGain();
    return bus;
  }

  function ensureSend(id: string, s: Strip, value: number): GainNode {
    if (s.send !== null) return s.send;
    const send = ctx.createGain();
    direct(`send:${id}`, send.gain, value);
    send.connect(ensureBus());
    s.head.connect(send);
    s.send = send;
    return send;
  }

  function fadeOut(room: RoomName): void {
    const entry = rooms.get(room);
    if (entry === undefined) return;
    ramp(`return:${room}`, entry.ret.gain, 0, ROOM_FADE_S);
    if (entry.timer !== null) deps.clearTimer(entry.timer);
    entry.timer = deps.setTimer(() => {
      entry.timer = null;
      if (!entry.connected || disposed) return;
      entry.connected = false;
      bus?.disconnect(entry.convolver);
      entry.ret.disconnect(sum);
    }, ROOM_DISCONNECT_MS);
  }

  function unsupportedRateNotice(): string {
    return `Rooms need 44100 or 48000 Hz and this device runs at ${ctx.sampleRate} Hz. The Bounce still has the room.`;
  }

  function setRoom(choice: RoomChoice): void {
    if (choice === requestedRoom) return;
    if (choice === "off") {
      requestedRoom = "off";
      if (activeRoom !== null) fadeOut(activeRoom);
      activeRoom = null;
      setNotice(null);
      return;
    }
    let entry = rooms.get(choice);
    const created = entry === undefined;
    if (entry === undefined) {
      let impulse;
      try {
        impulse = roomBuffers(choice, ctx.sampleRate);
      } catch (e) {
        if (!(e instanceof RangeError)) throw e;
        requestedRoom = choice; // do not retry on every apply; the previous Room stays in place
        setNotice(unsupportedRateNotice());
        return;
      }
      const buffer = ctx.createBuffer(2, impulse.left.length, ctx.sampleRate);
      buffer.copyToChannel(impulse.left as Float32Array<ArrayBuffer>, 0);
      buffer.copyToChannel(impulse.right as Float32Array<ArrayBuffer>, 1);
      const convolver = ctx.createConvolver();
      convolver.normalize = false;
      convolver.buffer = buffer;
      const ret = ctx.createGain();
      // The first Room takes 1 directly; a Room that arrives over another starts at 0 and fades in.
      direct(`return:${choice}`, ret.gain, activeRoom === null ? 1 : 0);
      convolver.connect(ret);
      ret.connect(sum);
      ensureBus().connect(convolver);
      entry = { convolver, ret, connected: true, timer: null };
      rooms.set(choice, entry);
    } else {
      if (entry.timer !== null) {
        deps.clearTimer(entry.timer);
        entry.timer = null;
      }
      if (!entry.connected) {
        ensureBus().connect(entry.convolver);
        entry.ret.connect(sum);
        entry.connected = true;
      }
    }
    requestedRoom = choice;
    const previous = activeRoom;
    activeRoom = choice;
    if (previous !== null && previous !== choice) fadeOut(previous);
    if (previous !== null || !created) ramp(`return:${choice}`, entry.ret.gain, 1, ROOM_FADE_S);
    setNotice(null);
  }

  function makeAnalyser(source: AudioNode): { reader: { read(b: Float32Array): number | "unavailable" }; disconnect: () => void } {
    let analyser: AnalyserNode | null = null;
    try {
      analyser = ctx.createAnalyser();
      analyser.fftSize = METER_WINDOW;
      source.connect(analyser); // a tap: nothing is connected after the analyser
    } catch {
      analyser = null;
    }
    const node = analyser;
    return {
      reader: {
        read(buffer) {
          if (node === null) return "unavailable";
          node.getFloatTimeDomainData(buffer as Float32Array<ArrayBuffer>);
          let peak = 0;
          for (let i = 0; i < buffer.length; i++) {
            const v = Math.abs(buffer[i] as number);
            if (v > peak) peak = v;
          }
          return peak;
        },
      },
      disconnect() {
        if (node === null) return;
        try {
          source.disconnect(node);
        } catch {
          /* already disconnected */
        }
      },
    };
  }

  function register(key: string, w: Watch): void {
    const source = key === "master" ? sum : ensureStrip(key).head;
    const tap = makeAnalyser(source);
    w.stop = deps.meterClock.add(key, tap.reader, w.sink, tap.disconnect);
  }

  return {
    head(id) {
      return ensureStrip(id).head;
    },
    sum,
    get notice() {
      return notice;
    },
    snapshot() {
      return values;
    },
    apply(params) {
      if (disposed) return;
      setRoom(params.room);
      ramp("master", sum.gain, params.master);
      for (const p of params.strips) {
        const nodes = stripNodePlan(p);
        const level = nodes.level ?? 1;
        let s = strips.get(p.id);
        if (s === undefined) {
          if (level === 1 && nodes.pan === null && nodes.send === null) continue; // the default: nothing to build
          s = ensureStrip(p.id);
        }
        ramp(`level:${p.id}`, s.head.gain, level);
        if (nodes.pan !== null || s.pan !== null) {
          const pan = nodes.pan ?? [1, 1];
          const tail = ensurePan(p.id, s, pan);
          ramp(`pan-left:${p.id}`, tail.left.gain, pan[0]);
          ramp(`pan-right:${p.id}`, tail.right.gain, pan[1]);
        }
        if (nodes.send !== null || s.send !== null) {
          const send = nodes.send ?? 0;
          const node = ensureSend(p.id, s, send);
          ramp(`send:${p.id}`, node.gain, send);
        }
      }
    },
    activate() {
      if (disposed || active) return;
      active = true;
      for (const [key, w] of watches) if (w.stop === null) register(key, w);
    },
    watch(id, sink) {
      const key: string = id;
      watches.get(key)?.stop?.();
      const w: Watch = { sink, stop: null };
      watches.set(key, w);
      if (active && !disposed) register(key, w);
      return () => {
        if (watches.get(key) !== w) return;
        w.stop?.();
        w.stop = null;
        watches.delete(key);
      };
    },
    clearOver(id) {
      if (disposed) return;
      deps.meterClock.clear?.(id);
    },
    dispose() {
      if (disposed) return;
      for (const w of watches.values()) w.stop?.();
      watches.clear();
      disposed = true;
      for (const entry of rooms.values()) {
        if (entry.timer !== null) deps.clearTimer(entry.timer);
        entry.timer = null;
        entry.convolver.disconnect();
        entry.ret.disconnect();
      }
      bus?.disconnect();
      for (const s of strips.values()) {
        s.head.disconnect();
        s.send?.disconnect();
        if (s.pan !== null) {
          s.pan.left.disconnect();
          s.pan.right.disconnect();
          s.pan.merger.disconnect();
        }
      }
      sum.disconnect();
    },
  };
}
