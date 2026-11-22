// __GRAMOPHANTOM_SPIKE__
// Task 6.1 spike page. Served only by `npm run spike` (scripts/spike/vite.config.ts).
// Never imported by the app and never part of `vite build`: the production bundle check fails if
// the marker above appears in a built file. Generated buffers of at most 10 seconds, no network.
//
// The AudioContext constructor is wrapped first thing, before "tone" is imported, so panel 1 can
// count constructor calls. Everything audio-related is imported dynamically for that reason.
import type { StretchNode } from "signalsmith-stretch";

export const MARKER = "__GRAMOPHANTOM_SPIKE__";

type ToneModule = typeof import("tone");
type ToneInput = Parameters<InstanceType<ToneModule["Gain"]>["connect"]>[0];

// ---------------------------------------------------------------------------------------------
// AudioContext constructor counting
// ---------------------------------------------------------------------------------------------
const NativeAudioContext = window.AudioContext;
const counts = { audioContext: 0 };
window.AudioContext = new Proxy(NativeAudioContext, {
  construct(target, args, newTarget) {
    counts.audioContext += 1;
    return Reflect.construct(target, args, newTarget) as AudioContext;
  },
});

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------
interface Check {
  name: string;
  ok: boolean;
  detail?: unknown;
}
interface PanelResult {
  panel: number;
  title: string;
  verdict: "PASS" | "FAIL";
  checks: Check[];
  data: Record<string, unknown>;
  error?: string;
  ms: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const round = (x: number, places = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** places) / 10 ** places : x);

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} did not finish in ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

let sharedCtx: AudioContext | null = null;
/** The one native context. Built with the unwrapped constructor so it is not counted. */
async function getCtx(): Promise<AudioContext> {
  if (!sharedCtx || sharedCtx.state === "closed") {
    sharedCtx = new NativeAudioContext({ sampleRate: 44100, latencyHint: "interactive" });
  }
  if (sharedCtx.state !== "running") await sharedCtx.resume();
  return sharedCtx;
}

let tonePromise: Promise<ToneModule> | null = null;
let toneImportConstructed: number | null = null;
function loadTone(): Promise<ToneModule> {
  tonePromise ??= (async () => {
    const before = counts.audioContext;
    const mod = await import("tone");
    toneImportConstructed = counts.audioContext - before;
    return mod;
  })();
  return tonePromise;
}

/** Point Tone at the native context. Returns true if a stray Tone-made context had to be replaced. */
function useNativeContext(Tone: ToneModule, ctx: AudioContext): boolean {
  const current = Tone.getContext().rawContext as unknown;
  if (current === ctx) return false;
  Tone.setContext(ctx, true);
  return true;
}

async function loadStretch() {
  return (await import("signalsmith-stretch")).default;
}

const asToneInput = (n: AudioNode) => n as unknown as ToneInput;

function genSine(freq: number, seconds: number, sr: number, amp = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < out.length; i += 1) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  return out;
}

/** Cosine burst with a fast decay: an abrupt onset at the click's first sample. */
function genClickTrack(seconds: number, everySeconds: number, sr: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * sr));
  const burst = Math.round(0.006 * sr);
  for (let start = 0; start < out.length; start += Math.round(everySeconds * sr)) {
    for (let i = 0; i < burst && start + i < out.length; i += 1) {
      out[start + i] = 0.8 * Math.cos((2 * Math.PI * 2000 * i) / sr) * Math.exp(-i / (sr * 0.0015));
    }
  }
  return out;
}

const at = (x: Float32Array, i: number) => x[i] ?? 0;

/** Frequency from positive-going zero crossings, interpolated linearly between samples. */
function measureFrequency(x: Float32Array, sr: number, from: number, to: number): number {
  let first = -1;
  let last = -1;
  let n = 0;
  for (let i = Math.max(1, from); i < Math.min(to, x.length); i += 1) {
    const a = at(x, i - 1);
    const b = at(x, i);
    if (a <= 0 && b > 0) {
      const pos = i - 1 + -a / (b - a);
      if (first < 0) first = pos;
      last = pos;
      n += 1;
    }
  }
  return n >= 3 ? ((n - 1) * sr) / (last - first) : Number.NaN;
}

function rms(x: Float32Array, from: number, to: number): number {
  let s = 0;
  const end = Math.min(to, x.length);
  for (let i = Math.max(0, from); i < end; i += 1) s += at(x, i) ** 2;
  return end > from ? Math.sqrt(s / (end - from)) : 0;
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

/** Onset times (seconds): first sample over 25% of the channel's peak, then 0.2 s of dead time. */
function onsets(x: Float32Array, sr: number): number[] {
  let peak = 0;
  for (let i = 0; i < x.length; i += 1) peak = Math.max(peak, Math.abs(at(x, i)));
  const thr = peak * 0.25;
  const out: number[] = [];
  const dead = Math.round(0.2 * sr);
  for (let i = 0; i < x.length; i += 1) {
    if (peak > 0.005 && Math.abs(at(x, i)) > thr) {
      out.push(i / sr);
      i += dead;
    }
  }
  return out;
}

async function renderOffline(
  frames: number,
  sr: number,
  setup: (ctx: OfflineAudioContext) => Promise<void>,
): Promise<{ buffer: AudioBuffer; setupMs: number; renderMs: number }> {
  const off = new OfflineAudioContext(2, frames, sr);
  const t0 = performance.now();
  await withTimeout(setup(off), 6000, "offline node setup");
  const t1 = performance.now();
  const buffer = await withTimeout(off.startRendering(), 15000, "offline render");
  return { buffer, setupMs: round(t1 - t0, 1), renderMs: round(performance.now() - t1, 1) };
}

// ---------------------------------------------------------------------------------------------
// Panel 1: Tone on a native context
// ---------------------------------------------------------------------------------------------
async function panel1(): Promise<Pick<PanelResult, "checks" | "data">> {
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const ctx = await getCtx();

  const alreadyImported = tonePromise !== null;
  const Tone = await loadTone();
  data.importConstructedAudioContexts = toneImportConstructed;
  data.toneWasImportedBeforeThisRun = alreadyImported;
  checks.push({
    name: "import('tone') constructs 0 AudioContext",
    ok: toneImportConstructed === 0,
    detail: {
      constructed: toneImportConstructed,
      note: "Tone's index.js evaluates `getContext().transport` at import, which builds a context on its own.",
    },
  });

  const beforeSet = counts.audioContext;
  const replacedStray = useNativeContext(Tone, ctx);
  data.replacedStrayToneContext = replacedStray;
  checks.push({
    name: "Tone.setContext(native) constructs 0 more AudioContext",
    ok: counts.audioContext === beforeSet,
    detail: { constructed: counts.audioContext - beforeSet },
  });
  checks.push({
    name: "Tone.getContext().rawContext is the native context",
    ok: (Tone.getContext().rawContext as unknown) === ctx,
  });

  const transport = Tone.getTransport();
  transport.cancel();
  transport.bpm.value = 120;
  const kick = new Tone.MembraneSynth();
  const snare = new Tone.NoiseSynth();
  const metal = new Tone.MetalSynth();
  const analysers = [kick, snare, metal].map((synth) => {
    const a = ctx.createAnalyser();
    a.fftSize = 1024;
    const g = ctx.createGain();
    g.gain.value = 0.15;
    synth.connect(asToneInput(a));
    a.connect(g);
    g.connect(ctx.destination);
    return a;
  });
  const peaks = [0, 0, 0];
  const buf = new Float32Array(1024);
  const poll = setInterval(() => {
    analysers.forEach((a, i) => {
      a.getFloatTimeDomainData(buf);
      for (const v of buf) peaks[i] = Math.max(peaks[i] ?? 0, Math.abs(v));
    });
  }, 8);

  const fired: number[] = [];
  const seq = new Tone.Sequence(
    (time, step) => {
      fired.push(time);
      if (step === 0) kick.triggerAttackRelease("C1", "8n", time);
      if (step === 1) snare.triggerAttackRelease("16n", time);
      if (step === 2) metal.triggerAttackRelease(300, "16n", time);
    },
    [0, 1, 2, 3],
    "8n",
  );
  seq.loop = false;
  seq.start(0);
  transport.start("+0.1");
  await sleep(1500);
  transport.stop();
  clearInterval(poll);

  const gaps = fired.slice(1).map((t, i) => t - (fired[i] ?? 0));
  checks.push({ name: "Transport + Sequence fired 4 steps", ok: fired.length === 4, detail: { fired: fired.length } });
  checks.push({
    name: "Steps are 0.25 s apart at 120 BPM (8n), within 2 ms",
    ok: gaps.length === 3 && gaps.every((g) => Math.abs(g - 0.25) < 0.002),
    detail: gaps.map((g) => round(g, 5)),
  });
  const names = ["MembraneSynth", "NoiseSynth", "MetalSynth"];
  names.forEach((n, i) => checks.push({ name: `${n} reached the output`, ok: (peaks[i] ?? 0) > 0.001, detail: { peak: round(peaks[i] ?? 0, 4) } }));

  seq.dispose();
  [kick, snare, metal].forEach((s) => s.dispose());
  analysers.forEach((a) => a.disconnect());

  const SignalsmithStretch = await loadStretch();
  const node = await withTimeout(SignalsmithStretch(ctx), 8000, "SignalsmithStretch(ctx)");
  node.connect(ctx.destination);
  checks.push({
    name: "Signalsmith node builds on the same context",
    ok: node instanceof AudioWorkletNode && node.context === ctx,
  });
  const api = ["start", "stop", "schedule", "addBuffers", "dropBuffers", "latency", "configure", "setUpdateInterval"] as const;
  data.stretchMethods = Object.fromEntries(api.map((m) => [m, typeof node[m]]));
  checks.push({ name: "Signalsmith methods exist", ok: api.every((m) => typeof node[m] === "function") });
  data.stretchLatencySeconds = round(await node.latency(), 5);
  node.disconnect();

  data.audioContextConstructorCallsTotal = counts.audioContext;
  data.context = { sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, state: ctx.state };
  return { checks, data };
}

// ---------------------------------------------------------------------------------------------
// Panel 2: Signalsmith scheduling semantics
// ---------------------------------------------------------------------------------------------
async function panel2(): Promise<Pick<PanelResult, "checks" | "data">> {
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const ctx = await getCtx();
  const SignalsmithStretch = await loadStretch();
  const node: StretchNode = await withTimeout(SignalsmithStretch(ctx), 8000, "SignalsmithStretch(ctx)");
  const gain = ctx.createGain();
  gain.gain.value = 0.08;
  node.connect(gain);
  gain.connect(ctx.destination);

  const sine = genSine(440, 8, ctx.sampleRate, 0.5);
  const end = await node.addBuffers([sine.slice(), sine.slice()]);
  data.bufferEndSeconds = round(end, 3);
  const latency = await node.latency();
  data.latencySeconds = round(latency, 5);
  checks.push({ name: "latency() is a positive number of seconds", ok: Number.isFinite(latency) && latency > 0, detail: latency });

  const samples: { ctxTime: number; input: number }[] = [];
  await node.setUpdateInterval(0.05, (input) => samples.push({ ctxTime: ctx.currentTime, input }));

  const slope = (from: number, to: number) => {
    const s = samples.filter((p) => p.ctxTime >= from && p.ctxTime <= to);
    if (s.length < 4) return Number.NaN;
    const first = s[0];
    const last = s[s.length - 1];
    return first && last ? (last.input - first.input) / (last.ctxTime - first.ctxTime) : Number.NaN;
  };

  const t0 = ctx.currentTime + 0.3;
  await node.schedule({ output: t0, input: 0, rate: 1, active: true });
  await sleep(1700);
  const slope1 = slope(t0 + 0.3, t0 + 1.3);
  const rate2 = Math.SQRT2;
  const t1 = ctx.currentTime + 0.05;
  const lastBeforeSwitch = samples.length ? Math.max(...samples.map((s) => s.input)) : 0;
  // The call under test: no `input`, so the node must continue from where it is.
  await node.schedule({ output: t1, rate: rate2 });
  await sleep(1600);
  const slope2 = slope(t1 + 0.3, t1 + 1.3);
  const after = samples.filter((s) => s.ctxTime >= t1);
  const firstAfter = after[0]?.input ?? Number.NaN;
  // A restart to 0 would drop the reported time by the whole position (more than a second here).
  // The worklet reports the scheduled position without its input latency at the moment of a
  // schedule() call and with it afterwards, so small steps backwards are expected and are reported.
  const largestDecrease = samples.reduce((m, s, i) => Math.max(m, i > 0 ? (samples[i - 1]?.input ?? 0) - s.input : 0), 0);
  const dropped = largestDecrease > 0.3;

  data.inputTimeSlopeAtRate1 = round(slope1);
  data.inputTimeSlopeAtRateSqrt2 = round(slope2);
  data.inputBeforeRateChange = round(lastBeforeSwitch);
  data.inputJustAfterRateChange = round(firstAfter);
  checks.push({
    name: "schedule({ rate }) without input continues (no jump back, no restart)",
    ok: !dropped && Number.isFinite(firstAfter) && firstAfter >= lastBeforeSwitch - 0.05 && firstAfter < lastBeforeSwitch + 0.5,
    detail: { lastBeforeSwitch: round(lastBeforeSwitch), firstAfter: round(firstAfter), largestStepBackSeconds: round(largestDecrease) },
  });
  checks.push({ name: "input time advances at rate 1 before the change (±10%)", ok: Math.abs(slope1 - 1) < 0.1, detail: round(slope1) });
  checks.push({ name: "input time advances at rate √2 after the change (±10%)", ok: Math.abs(slope2 - rate2) < 0.14, detail: round(slope2) });

  const gaps = samples.slice(1).map((s, i) => s.ctxTime - (samples[i]?.ctxTime ?? 0));
  const meanGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : Number.NaN;
  data.updatesReceived = samples.length;
  data.meanSecondsBetweenUpdates = round(meanGap, 4);
  checks.push({
    name: "setUpdateInterval(0.05) delivers inputTime about every 50 ms",
    ok: samples.length >= 10 && meanGap > 0.03 && meanGap < 0.12,
    detail: { updates: samples.length, meanGap: round(meanGap, 4), nodeInputTime: round(node.inputTime) },
  });

  await node.stop(ctx.currentTime + 0.05);
  await sleep(300);
  const stopAt = node.inputTime;
  await sleep(500);
  checks.push({ name: "stop() halts input time", ok: Math.abs(node.inputTime - stopAt) < 0.05, detail: { at: round(stopAt), later: round(node.inputTime) } });

  data.firstSamples = samples.slice(0, 4).map((s) => ({ ctx: round(s.ctxTime), input: round(s.input) }));
  node.disconnect();
  gain.disconnect();
  return { checks, data };
}

// ---------------------------------------------------------------------------------------------
// Panel 3: Signalsmith in an OfflineAudioContext (pad pre-render)
// ---------------------------------------------------------------------------------------------
async function panel3(): Promise<Pick<PanelResult, "checks" | "data">> {
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const sr = 44100;
  const rate = Math.SQRT2;
  const phraseSeconds = 1;
  const phrase = genSine(440, phraseSeconds, sr, 0.5);
  const SignalsmithStretch = await loadStretch();
  const expectedOut = phraseSeconds / rate;
  const frames = Math.ceil((expectedOut + 0.6) * sr);

  const run = await renderOffline(frames, sr, async (off) => {
    const node = await SignalsmithStretch(off);
    node.connect(off.destination);
    await node.addBuffers([phrase.slice(), phrase.slice()]);
    await node.schedule({ output: 0, input: 0, rate, active: true });
  });
  const left = run.buffer.getChannelData(0);
  data.setupMs = run.setupMs;
  data.renderMs = run.renderMs;
  data.renderedSeconds = round(left.length / sr);

  let first = -1;
  let last = -1;
  for (let i = 0; i < left.length; i += 1) {
    if (Math.abs(at(left, i)) > 0.05) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const voiced = first >= 0 ? (last - first) / sr : 0;
  data.firstSoundSeconds = first >= 0 ? round(first / sr, 4) : null;
  data.voicedSeconds = round(voiced, 4);
  data.expectedVoicedSeconds = round(expectedOut, 4);
  checks.push({ name: "offline render produced sound", ok: first >= 0 && rms(left, 0, left.length) > 0.05, detail: { rms: round(rms(left, 0, left.length), 4) } });
  checks.push({
    name: "voiced length is about phrase ÷ rate (±60 ms)",
    ok: Math.abs(voiced - expectedOut) < 0.06,
    detail: { voiced: round(voiced, 4), expected: round(expectedOut, 4) },
  });

  // Cut 8 slices the way the design does: Math.round of the same boundary expression, shared edges.
  const base = Math.max(first, 0);
  const bounds = Array.from({ length: 9 }, (_, i) => base + Math.round(((phraseSeconds * i) / 8 / rate) * sr));
  const sliceRms = Array.from({ length: 8 }, (_, i) => round(rms(left, bounds[i] ?? 0, bounds[i + 1] ?? 0), 3));
  data.sliceFrames = bounds.slice(1).map((b, i) => b - (bounds[i] ?? 0));
  data.sliceRms = sliceRms;
  checks.push({ name: "all 8 slices carry sound", ok: sliceRms.every((v) => v > 0.1) });
  checks.push({ name: "render took under 2 s (setup + render)", ok: run.setupMs + run.renderMs < 2000, detail: run.setupMs + run.renderMs });
  return { checks, data };
}

// ---------------------------------------------------------------------------------------------
// Panel 4: pitch holds under stretch
// ---------------------------------------------------------------------------------------------
async function panel4(): Promise<Pick<PanelResult, "checks" | "data">> {
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const sr = 44100;
  const input = genSine(440, 3.5, sr, 0.5);
  const SignalsmithStretch = await loadStretch();

  const selfCheck = measureFrequency(input, sr, 0, sr * 2);
  data.meterOnUnstretchedSineHz = round(selfCheck, 4);
  data.meterErrorCents = round(cents(selfCheck, 440), 4);
  checks.push({ name: "the frequency meter itself reads 440 Hz within 1 cent", ok: Math.abs(cents(selfCheck, 440)) < 1 });

  const rows: Record<string, unknown>[] = [];
  for (const [label, rate] of [
    ["1/√2", 1 / Math.SQRT2],
    ["1", 1],
    ["√2", Math.SQRT2],
  ] as const) {
    const run = await renderOffline(Math.ceil(2.2 * sr), sr, async (off) => {
      const node = await SignalsmithStretch(off);
      node.connect(off.destination);
      await node.addBuffers([input.slice(), input.slice()]);
      await node.schedule({ output: 0, input: 0, rate, active: true });
    });
    const out = run.buffer.getChannelData(0);
    const from = Math.round(0.7 * sr);
    const to = Math.round(1.7 * sr);
    const f = measureFrequency(out, sr, from, to);
    const level = rms(out, from, to);
    const c = cents(f, 440);
    rows.push({ rate: label, measuredHz: round(f, 3), cents: round(c, 3), rms: round(level, 3), renderMs: run.renderMs });
    checks.push({
      name: `rate ${label}: 440 Hz stays within 10 cents`,
      ok: level > 0.1 && Number.isFinite(c) && Math.abs(c) <= 10,
      detail: { measuredHz: round(f, 3), cents: round(c, 3), rms: round(level, 3) },
    });
  }
  data.rows = rows;
  return { checks, data };
}

// ---------------------------------------------------------------------------------------------
// Panel 5: drum steps and a stretched click track from one context time
// ---------------------------------------------------------------------------------------------
const RECORDER_SOURCE = `
class SpikeRecorder extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input.length) {
      this.port.postMessage({ frame: currentFrame, ch0: input[0].slice(), ch1: (input[1] || input[0]).slice() });
    }
    return true;
  }
}
registerProcessor("spike-recorder", SpikeRecorder);
`;
const recorderLoaded = new WeakSet<AudioContext>();

async function panel5(): Promise<Pick<PanelResult, "checks" | "data">> {
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const ctx = await getCtx();
  const Tone = await loadTone();
  useNativeContext(Tone, ctx);
  const SignalsmithStretch = await loadStretch();
  const sr = ctx.sampleRate;

  const stemBpm = 120;
  const sessionBpm = 90;
  const rate = sessionBpm / stemBpm;
  data.stemBpm = stemBpm;
  data.sessionBpm = sessionBpm;
  data.rate = rate;

  const node = await withTimeout(SignalsmithStretch(ctx), 8000, "SignalsmithStretch(ctx)");
  const clicks = genClickTrack(6, 60 / stemBpm, sr);
  await node.addBuffers([clicks.slice(), clicks.slice()]);
  const latency = await node.latency();
  data.stretchLatencySeconds = round(latency, 5);

  if (!recorderLoaded.has(ctx)) {
    const url = URL.createObjectURL(new Blob([RECORDER_SOURCE], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    recorderLoaded.add(ctx);
  }
  const recorder = new AudioWorkletNode(ctx, "spike-recorder", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 2,
    channelCountMode: "explicit",
  });
  const chunks: { frame: number; ch0: Float32Array; ch1: Float32Array }[] = [];
  recorder.port.onmessage = (e: MessageEvent<{ frame: number; ch0: Float32Array; ch1: Float32Array }>) => chunks.push(e.data);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const audible = ctx.createGain();
  audible.gain.value = 0.2;
  const merger = ctx.createChannelMerger(2);
  merger.connect(recorder);
  recorder.connect(mute);
  mute.connect(ctx.destination);
  merger.connect(audible);
  audible.connect(ctx.destination);

  const drum = new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.01 } });
  drum.connect(asToneInput(merger), 0, 0);
  node.connect(merger, 0, 1);

  const transport = Tone.getTransport();
  transport.cancel();
  transport.bpm.value = sessionBpm;
  const seq = new Tone.Sequence((time) => drum.triggerAttackRelease(0.03, time), [0, 1, 2, 3, 4, 5], "4n");
  seq.loop = false;
  seq.start(0);

  // One context time for both, as in the design: LEAD = max(0.1, latency).
  const lead = Math.max(0.1, latency);
  const startAt = Tone.now() + lead;
  transport.start(startAt);
  await node.schedule({ output: startAt, input: 0, rate, active: true });
  data.leadSeconds = round(lead, 4);

  while (ctx.currentTime < startAt + 3.6) await sleep(50);
  transport.stop();
  await node.stop();
  await sleep(150);

  const total = chunks.reduce((n, c) => n + c.ch0.length, 0);
  const firstFrame = chunks[0]?.frame ?? 0;
  const drums = new Float32Array(total);
  const clickCh = new Float32Array(total);
  let pos = 0;
  for (const c of chunks) {
    drums.set(c.ch0, pos);
    clickCh.set(c.ch1, pos);
    pos += c.ch0.length;
  }
  const drumOn = onsets(drums, sr).map((t) => t + firstFrame / sr - startAt);
  const clickOn = onsets(clickCh, sr).map((t) => t + firstFrame / sr - startAt);
  const n = Math.min(drumOn.length, clickOn.length, 5);
  const offsetsMs = Array.from({ length: n }, (_, i) => round(((clickOn[i] ?? 0) - (drumOn[i] ?? 0)) * 1000, 2));
  data.drumOnsetsSecondsAfterStart = drumOn.map((t) => round(t, 4));
  data.clickOnsetsSecondsAfterStart = clickOn.map((t) => round(t, 4));
  data.expectedStepSeconds = round(60 / sessionBpm, 4);
  data.offsetMsClickMinusDrum = offsetsMs;
  data.maxAbsOffsetMs = offsetsMs.length ? Math.max(...offsetsMs.map(Math.abs)) : null;
  data.meanOffsetMs = offsetsMs.length ? round(offsetsMs.reduce((a, b) => a + b, 0) / offsetsMs.length, 2) : null;
  data.note = "A phase-vocoder smears a click over its analysis window, so the click onset can lead or lag by several ms.";

  checks.push({ name: "recorded at least 4 drum onsets and 4 click onsets", ok: drumOn.length >= 4 && clickOn.length >= 4, detail: { drums: drumOn.length, clicks: clickOn.length } });
  checks.push({
    name: "every measured offset is within 10 ms",
    ok: n >= 4 && offsetsMs.every((o) => Math.abs(o) <= 10),
    detail: offsetsMs,
  });

  seq.dispose();
  drum.dispose();
  node.disconnect();
  recorder.disconnect();
  merger.disconnect();
  audible.disconnect();
  mute.disconnect();
  return { checks, data };
}

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------
const PANELS = [
  { n: 1, title: "Tone on a native context", about: "Counts AudioContext constructor calls after import('tone'), sets Tone to the native context, runs Transport, Sequence, MembraneSynth, NoiseSynth and MetalSynth, and builds a Signalsmith node on the same context.", run: panel1 },
  { n: 2, title: "Signalsmith scheduling", about: "schedule({ output, rate }) without input must continue from the current position. Reads inputTime through setUpdateInterval and reports latency().", run: panel2 },
  { n: 3, title: "Signalsmith in an OfflineAudioContext", about: "Renders a 1 s generated phrase at rate √2 offline and cuts 8 pad slices (the pre-render path).", run: panel3 },
  { n: 4, title: "Pitch holds under stretch", about: "A 440 Hz sine stretched offline at 1/√2, 1 and √2, measured by zero crossings. Pass is 10 cents or less.", run: panel4 },
  { n: 5, title: "Drum steps against a stretched click track", about: "Starts Tone drum steps (90 BPM) and a 120 BPM click track stretched to 90 BPM from one context time, records both and reports the onset offsets.", run: panel5 },
] as const;

const results: Record<number, PanelResult> = {};

async function runPanel(p: (typeof PANELS)[number]): Promise<void> {
  const button = document.getElementById(`run-${p.n}`) as HTMLButtonElement;
  const verdictEl = document.getElementById(`verdict-${p.n}`) as HTMLElement;
  const out = document.getElementById(`out-${p.n}`) as HTMLElement;
  button.disabled = true;
  verdictEl.textContent = "RUNNING";
  verdictEl.dataset.state = "";
  const t0 = performance.now();
  let result: PanelResult;
  try {
    const { checks, data } = await p.run();
    result = { panel: p.n, title: p.title, verdict: checks.every((c) => c.ok) ? "PASS" : "FAIL", checks, data, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    result = { panel: p.n, title: p.title, verdict: "FAIL", checks: [], data: {}, error: message, ms: Math.round(performance.now() - t0) };
  }
  results[p.n] = result;
  verdictEl.textContent = result.verdict;
  verdictEl.dataset.state = result.verdict;
  out.textContent = JSON.stringify(result, null, 2);
  button.disabled = false;
}

function allResultsJson(): string {
  return JSON.stringify(
    { marker: MARKER, date: new Date().toISOString(), userAgent: navigator.userAgent, secureContext: window.isSecureContext, results: Object.values(results) },
    null,
    2,
  );
}

function buildPage(): void {
  const host = document.getElementById("panels") as HTMLElement;
  for (const p of PANELS) {
    const section = document.createElement("section");
    section.innerHTML = `<h2>Panel ${p.n}: ${p.title}</h2><p>${p.about}</p>
      <button id="run-${p.n}" type="button">Run panel ${p.n}</button><strong class="verdict" id="verdict-${p.n}" data-state="">NOT RUN</strong>
      <pre id="out-${p.n}" aria-live="polite"></pre>`;
    host.append(section);
    section.querySelector("button")?.addEventListener("click", () => void runPanel(p));
  }
  const footer = document.getElementById("footer") as HTMLElement;
  footer.textContent = `${MARKER} · ${navigator.userAgent}`;

  document.getElementById("run-all")?.addEventListener("click", () => void runAll());
  document.getElementById("show-all")?.addEventListener("click", () => {
    const box = document.getElementById("all-results") as HTMLTextAreaElement;
    box.value = allResultsJson();
    box.select();
    void navigator.clipboard?.writeText(box.value).catch(() => undefined);
  });
}

async function runAll(): Promise<void> {
  for (const p of PANELS) await runPanel(p);
  const box = document.getElementById("all-results") as HTMLTextAreaElement;
  box.value = allResultsJson();
}

buildPage();

// `?auto=1` runs every panel on load. It only works where the browser allows audio without a click
// (for example Chrome started with --autoplay-policy=no-user-gesture-required). Used to check the page.
if (new URLSearchParams(location.search).get("auto") === "1") {
  void runAll().then(() => {
    document.title = "SPIKE DONE";
    document.body.dataset.done = "1";
  });
}
