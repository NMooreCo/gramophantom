import { describe, expect, it } from "vitest";
import { auditionPhrase } from "../../../src/app/audio/auditionPhrase.js";
import type { Patch } from "../../../src/app/audio/patchSchema.js";
import {
  PICK_A_PHRASE_FIRST,
  playAudition,
  stopAudition,
  type AuditionClock,
  type AuditionTable,
} from "../../../src/app/engine/audition.js";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";

function fakeClock() {
  let now = 0;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const clock: AuditionClock = {
    setTimeout(fn, ms) {
      seq += 1;
      pending.set(seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout(h) {
      pending.delete(h as number);
    },
  };
  return {
    clock,
    advance(ms: number) {
      const to = now + ms;
      for (;;) {
        const next = [...pending.entries()].filter(([, t]) => t.at <= to).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        pending.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = to;
    },
  };
}

function fakeTable(opts: { phrase: boolean }) {
  const calls: string[] = [];
  const table: AuditionTable = {
    prime: () => void calls.push("prime"),
    setSynthPart: (id, cfg) => void calls.push(`part:${id}:${cfg === null ? "off" : cfg.patch?.engine}`),
    playSynthNote: (_id, note) => {
      calls.push(`on:${note}`);
      return opts.phrase ? { ok: true } : { ok: false, reason: "no-phrase" };
    },
    releaseSynthNote: (_id, note) => void calls.push(`off:${note}`),
  };
  return { table, calls };
}

const patchOf = (engine: Patch["engine"]): Patch => {
  const p = FACTORY_PRESETS.find((f) => f.patch.engine === engine);
  if (!p) throw new Error(`no preset for ${engine}`);
  return p.patch;
};

describe("playAudition", () => {
  it("does nothing before it is called", () => {
    const { calls } = fakeTable({ phrase: true });
    expect(calls).toEqual([]);
  });

  it("plays the 8 notes in order and releases each", () => {
    const { table, calls } = fakeTable({ phrase: true });
    const f = fakeClock();
    const notes = auditionPhrase(null);
    const h = playAudition(table, patchOf("theremin"), notes, 0, { tempo: 120, clock: f.clock });
    expect(h.result).toEqual({ ok: true });
    f.advance(10000);
    const ons = calls.filter((c) => c.startsWith("on:")).map((c) => Number(c.slice(3)));
    expect(ons).toEqual(notes.map((n) => n.note));
    expect(calls.filter((c) => c.startsWith("off:"))).toHaveLength(8);
    expect(calls[calls.length - 1]).toBe("part:audition:off");
  });

  it("stops the earlier audition first", () => {
    const a = fakeTable({ phrase: true });
    const f = fakeClock();
    const notes = auditionPhrase(null);
    playAudition(a.table, patchOf("theremin"), notes, 0, { clock: f.clock });
    const b = fakeTable({ phrase: true });
    playAudition(b.table, patchOf("music-box"), notes, 0, { clock: f.clock });
    expect(a.calls).toContain("part:audition:off");
    expect(a.calls).toContain(`off:${notes[0]!.note}`);
    f.advance(10000);
    expect(a.calls.filter((c) => c.startsWith("on:"))).toHaveLength(1);
    stopAudition();
  });

  it("refuses a Sampler with no phrase and plays nothing", () => {
    const { table, calls } = fakeTable({ phrase: false });
    const f = fakeClock();
    const h = playAudition(table, patchOf("sampler"), auditionPhrase(null), 0, { clock: f.clock });
    expect(h.result).toEqual({ ok: false, message: PICK_A_PHRASE_FIRST });
    f.advance(10000);
    expect(calls.filter((c) => c.startsWith("on:"))).toHaveLength(1);
    expect(calls).toContain("part:audition:off");
  });
});
