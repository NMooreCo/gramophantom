// Component tests for the Mix panel (mixing-desk task 7.6, Requirement 17.5).
// The node project has no DOM and no browser, so the panel is rendered to static markup, and DeskSlider's key
// handling is driven through the repo's hook harness (it calls the real component and its onKeyDown prop).
// Checks that need real layout (strip widths at 360 x 780, 768 x 1024 and 1280 x 800, no horizontal page scroll,
// 44 x 44 px touch controls, no layout shift) cannot run here: they are listed for task 9.6 in notes.md.
// Validates: Requirements 1.1, 1.2, 1.3, 1.5, 1.9, 2.5, 2.11, 11.10, 11.11, 13.1, 13.5, 13.7, 13.8, 13.9, 13.10, 14.7, 17.5
import { readFileSync } from "node:fs";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MIX, DEFAULT_STRIP } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { ROOM_LABELS } from "../../../src/app/audio/deskText.js";
import { deskStripsOf } from "../../../src/app/audio/mixTracks.js";
import { DeskSlider, KEY_RUN_MS } from "../../../src/app/screens/SeanceTable/DeskSlider.js";
import type { DeskSliderProps } from "../../../src/app/screens/SeanceTable/DeskSlider.js";
import { MixPanel, NO_TRACKS_NOTE } from "../../../src/app/screens/SeanceTable/MixPanel.js";
import type { MixPanelProps } from "../../../src/app/screens/SeanceTable/MixPanel.js";
import { MASTER_NAME } from "../../../src/app/screens/SeanceTable/useDesk.js";
import type { UseDesk } from "../../../src/app/screens/SeanceTable/useDesk.js";
import { mount } from "./hookHarness.js";
import type { Props } from "./hookHarness.js";

const noop = (): void => undefined;

// ---- a stand-in for useDesk: the panel shows what the hook returns, so a plain object is enough ----

const ROWS = [
  { id: "lane:voice", name: "Voice" },
  { id: "lane:band", name: "Band" },
  { id: "original", name: "Original" },
  { id: "drums", name: "Drums" },
  { id: "bank:b1", name: "Bank A" },
  { id: "part:0", name: "Theremin" },
] as const;
const GUESTS = [
  { id: "g1", title: "Guest One" },
  { id: "g2", title: "Guest Two" },
] as const;

function desk(over: Partial<UseDesk> = {}, mix: DeskMix = DEFAULT_MIX, rows = ROWS, guests = GUESTS): UseDesk {
  const ids = deskStripsOf(rows, guests);
  const names = new Map<string, string>([...rows.map((r) => [r.id, r.name] as const), ...guests.map((g) => [`guest:${g.id}`, g.title] as const)]);
  return {
    ids,
    nameOf: (id) => (id === "master" ? MASTER_NAME : (names.get(id) ?? id)),
    mix,
    strip: (id: MixTrackId) => mix.strips.find((s) => s.id === id) ?? DEFAULT_STRIP,
    master: mix.master,
    room: mix.room,
    params: { strips: [], master: 1, room: mix.room } as never,
    notice: null,
    onPreview: noop,
    onCommit: noop,
    onCancel: noop,
    onToggle: noop,
    onReset: noop,
    previewMaster: noop,
    commitMaster: noop,
    cancelMaster: noop,
    setRoom: noop,
    resetDesk: noop,
    ...over,
  };
}

const panelProps = (d: UseDesk, over: Partial<MixPanelProps> = {}): MixPanelProps => ({
  desk: d,
  glowOf: () => "glow-voice",
  greyed: new Set<MixTrackId>(),
  neverPlays: new Set<MixTrackId>(),
  watchDesk: () => noop,
  setMetersRunning: noop,
  playing: false,
  ...over,
});
const html = (d: UseDesk, over: Partial<MixPanelProps> = {}): string => renderToStaticMarkup(createElement(MixPanel, panelProps(d, over)));

const stripIds = (h: string): string[] => [...h.matchAll(/data-strip-id="([^"]+)"/g)].map((m) => m[1] as string);

// ---- strips ----

describe("MixPanel strips", () => {
  it("draws one strip per Program row in row order, then the guests, and no Transitions strip", () => {
    const h = html(desk());
    expect(stripIds(h)).toEqual(["lane:voice", "lane:band", "original", "drums", "bank:b1", "part:0", "guest:g1", "guest:g2"]);
    expect((h.match(/class="mx-slot"/g) ?? []).length).toBe(8);
    const names = [...h.matchAll(/<span class="mx-name-text">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(names).toEqual(["Voice", "Band", "Original", "Drums", "Bank A", "Theremin", "Guest One", "Guest Two", MASTER_NAME]);
    expect(h).not.toMatch(/Transitions/i);
  });

  it("names the strip groups and the master strip", () => {
    const h = html(desk());
    expect(h).toContain('aria-label="Mix strips"');
    expect(h).toContain('aria-label="Voice strip"');
    expect(h).toContain('aria-label="Master strip"');
  });

  it("says 'No tracks to mix yet' with no strips, and still draws the master", () => {
    const h = html(desk({}, DEFAULT_MIX, [] as never, [] as never));
    expect(h).toContain(NO_TRACKS_NOTE);
    expect(NO_TRACKS_NOTE).toBe("No tracks to mix yet");
    expect(h).not.toContain("data-strip-id");
    expect(h).toContain('aria-label="Master level"');
  });
});

describe("MixPanel control names and values", () => {
  const mix: DeskMix = {
    ...DEFAULT_MIX,
    strips: [
      { id: "lane:voice", level: -3.5, pan: -40, send: 30, mute: false, solo: false },
      { id: "lane:band", level: 0, pan: 0, send: 0, mute: true, solo: false },
    ],
  };
  const h = html(desk({}, mix));

  it("gives every control its accessible name and spoken value", () => {
    expect(h).toContain('aria-valuetext="Voice level, minus 3.5 decibels"');
    expect(h).toContain('aria-valuetext="Voice pan, 40 left"');
    expect(h).toContain('aria-valuetext="Voice room send, 30 percent"');
    expect(h).toContain('aria-valuetext="Band pan, centre"');
    expect(h).toContain('aria-valuetext="Master level, 0 decibels"');
    for (const name of ["Voice level", "Voice pan", "Voice room send", "Master level"]) expect(h).toContain(`aria-label="${name}"`);
    for (const name of ["Voice level, type a value", "Voice pan, type a value", "Voice room send, type a value", "Master level, type a value"]) {
      expect(h).toContain(`aria-label="${name}"`);
    }
    expect(h).toContain('aria-label="Mute Voice"');
    expect(h).toContain('aria-label="Solo Voice"');
    expect(h).toContain('aria-label="Reset strip Voice"');
    expect(h).toContain('aria-label="Voice peak"');
  });

  it("gives every strip one slider each for Level, Pan and Room_Send, and one for the Master", () => {
    expect((h.match(/role="slider"/g) ?? []).length).toBe(8 * 3 + 1);
    expect((h.match(/role="meter"/g) ?? []).length).toBe(8 + 1);
  });

  it("reports aria-pressed on Mute and Solo", () => {
    expect(h).toMatch(/aria-pressed="false"[^>]*aria-label="Mute Voice"/);
    expect(h).toMatch(/aria-pressed="true"[^>]*aria-label="Mute Band"/);
    expect(h).toMatch(/aria-pressed="false"[^>]*aria-label="Solo Band"/);
  });

  it("sets the Level range and value on the slider and the meter", () => {
    const voiceLevel = h.match(/<div[^>]*aria-label="Voice level"[^>]*>/)?.[0] ?? "";
    expect(voiceLevel).toContain('aria-valuemin="-60.5"');
    expect(voiceLevel).toContain('aria-valuemax="6"');
    expect(voiceLevel).toContain('aria-valuenow="-3.5"');
    const meter = h.match(/<div[^>]*aria-label="Voice peak"[^>]*>/)?.[0] ?? "";
    expect(meter).toContain('role="meter"');
    expect(meter).toContain('aria-valuemin="-60"');
    expect(meter).toContain('aria-valuemax="6"');
    expect(meter).toContain('aria-valuenow="-60"');
  });

  it("states the Level at minus infinity on the stop below the floor", () => {
    const off = html(desk({}, { ...DEFAULT_MIX, strips: [{ ...DEFAULT_STRIP, id: "lane:voice", level: Number.NEGATIVE_INFINITY }] }));
    const level = off.match(/<div[^>]*aria-label="Voice level"[^>]*>/)?.[0] ?? "";
    expect(level).toContain('aria-valuenow="-60.5"');
    expect(level).toContain('aria-valuetext="Voice level, minus infinity decibels"');
  });
});

describe("MixPanel special strips", () => {
  it("draws a Greyed_Lane as text with no controls", () => {
    const h = html(desk(), { greyed: new Set<MixTrackId>(["lane:band"]) });
    const strip = h.match(/<div class="mx-strip mx-strip-greyed"[\s\S]*?<\/div>/)?.[0] ?? "";
    expect(strip).toContain("didn&#x27;t come through cleanly");
    expect(strip).not.toMatch(/role="slider"|<button|<input|role="meter"/);
    expect(h).not.toContain('aria-label="Band level"');
    expect(h).toContain('aria-label="Voice level"');
  });

  it("disables a strip nothing plays on, with aria-disabled and the reason in text", () => {
    const h = html(desk(), { neverPlays: new Set<MixTrackId>(["drums"]) });
    expect(h).toContain("plays nothing in this song");
    expect(h).toContain('data-disabled="true"');
    expect(h.match(/<div[^>]*aria-label="Drums level"[^>]*>/)?.[0]).toContain('aria-disabled="true"');
    expect(h.match(/<button[^>]*aria-label="Mute Drums"[^>]*>/)?.[0]).toContain('aria-disabled="true"');
    expect(h.match(/<div[^>]*aria-label="Voice level"[^>]*>/)?.[0]).not.toContain("aria-disabled");
  });

  it("says 'silenced by solo' on the other strips only", () => {
    const mix: DeskMix = { ...DEFAULT_MIX, strips: [{ ...DEFAULT_STRIP, id: "lane:voice", solo: true }] };
    const h = html(desk({}, mix));
    expect((h.match(/silenced by solo/g) ?? []).length).toBe(7);
    expect(html(desk())).not.toContain("silenced by solo");
  });

  it("says 'Room is off' beside each send while the Room is off, and not otherwise", () => {
    const off = html(desk());
    expect((off.match(/Room is off/g) ?? []).length).toBe(8 + 1);
    const on = html(desk({}, { ...DEFAULT_MIX, room: "parlour" }));
    expect(on).not.toContain("Room is off");
  });
});

describe("MixPanel Room selector", () => {
  it("is a radiogroup of the four named Room_Choices with the chosen one checked", () => {
    const h = html(desk({}, { ...DEFAULT_MIX, room: "dance-hall" }));
    expect(h).toContain('role="radiogroup"');
    expect(h).toContain('aria-labelledby="mx-room-caption"');
    const radios = [...h.matchAll(/<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[2], m[1]]);
    expect(radios).toEqual([
      ["Off", "false"],
      ["Parlour", "false"],
      ["Dance hall", "true"],
      ["Picture palace", "false"],
    ]);
    expect(Object.values(ROOM_LABELS)).toEqual(["Off", "Parlour", "Dance hall", "Picture palace"]);
  });

  it("puts only the chosen radio in the Tab order", () => {
    const h = html(desk({}, { ...DEFAULT_MIX, room: "parlour" }));
    const tabs = [...h.matchAll(/<button[^>]*role="radio"[^>]*tabindex="(-?\d)"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[2], m[1]]);
    expect(tabs).toEqual([
      ["Off", "-1"],
      ["Parlour", "0"],
      ["Dance hall", "-1"],
      ["Picture palace", "-1"],
    ]);
  });
});

// ---- the Peak_Meter has no transition (R11.11, R14.7) ----

describe("Peak_Meter motion", () => {
  const css = readFileSync("src/app/screens/SeanceTable/mixpanel.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }));

  it("draws the meter with no inline style but its level, and no animation or transition in the markup", () => {
    const h = html(desk());
    const meters = h.match(/<div class="mx-meter-bar"[^>]*>/g) ?? [];
    expect(meters.length).toBe(9);
    for (const m of meters) {
      expect(m).toContain("--meter-level:0");
      expect(m).not.toMatch(/transition|animation/);
    }
  });

  it("gives no meter rule a transition or an animation", () => {
    const meterRules = rules.filter((r) => /\.mx-meter|\.mx-over/.test(r.selector));
    expect(meterRules.length).toBeGreaterThan(0);
    for (const r of meterRules) expect(r.body, r.selector).not.toMatch(/transition|animation/);
  });

  it("keeps the only transitions on the slider cap, and removes them under reduced motion", () => {
    const withTransition = rules.filter((r) => /transition\s*:/.test(r.body) && !/transition\s*:\s*none/.test(r.body));
    expect(withTransition.length).toBeGreaterThan(0);
    for (const r of withTransition) expect(r.selector, r.selector).toMatch(/\.mx-slider-[vh][^,]*\.mx-slider-cap$/);

    const at = css.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(at).toBeGreaterThanOrEqual(0);
    const reduced = css.slice(at);
    for (const r of withTransition) {
      const first = r.selector.split(",")[0]?.trim() ?? "";
      expect(reduced, first).toContain(first);
    }
    expect(reduced).toMatch(/transition\s*:\s*none/);
    expect(css).not.toMatch(/prefers-color-scheme\s*:\s*light/);
  });

  it("uses duration tokens only for the cap's transition", () => {
    for (const r of rules.filter((x) => /transition\s*:/.test(x.body) && !/none/.test(x.body))) {
      expect(r.body).toMatch(/transition\s*:[^;]*var\(--dur-[a-z]+\)/);
    }
  });
});

// ---- the keyboard, through DeskSlider's own onKeyDown ----

function slider(control: DeskSliderProps["control"], value: number, over: Partial<DeskSliderProps> = {}) {
  const calls = { preview: [] as number[], commit: [] as number[], cancel: 0 };
  const props: DeskSliderProps = {
    control,
    value,
    label: "Voice level",
    valueText: "Voice level, 0 decibels",
    onPreview: (v) => calls.preview.push(v),
    onCommit: (v) => calls.commit.push(v),
    onCancel: () => {
      calls.cancel += 1;
    },
    ...over,
  };
  const m = mount(DeskSlider, props);
  const root = (): ReactElement<Props> => m.tree() as ReactElement<Props>;
  const handlers = root().props;
  const key = (k: string, mods: { ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}) => {
    const e = { key: k, ctrlKey: false, altKey: false, metaKey: false, preventDefault: vi.fn(), ...mods };
    (handlers["onKeyDown"] as (ev: unknown) => void)(e);
    return e;
  };
  const blur = (): void => (handlers["onBlur"] as () => void)();
  return { calls, key, blur };
}

describe("DeskSlider keyboard (Requirement 13)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("previews each step of a run and commits once, 600 ms after the last key", () => {
    vi.useFakeTimers();
    const s = slider("level", 0);
    s.key("ArrowUp");
    vi.advanceTimersByTime(KEY_RUN_MS - 100);
    s.key("ArrowUp");
    expect(s.calls.preview).toEqual([0.5, 1]);
    expect(s.calls.commit).toEqual([]);
    vi.advanceTimersByTime(KEY_RUN_MS - 1);
    expect(s.calls.commit).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(s.calls.commit).toEqual([1]);
    expect(s.calls.cancel).toBe(0);
    expect(KEY_RUN_MS).toBe(600);
  });

  it("commits an open run when focus leaves", () => {
    vi.useFakeTimers();
    const s = slider("pan", 0);
    s.key("ArrowRight");
    s.key("PageUp");
    expect(s.calls.preview).toEqual([1, 11]);
    s.blur();
    expect(s.calls.commit).toEqual([11]);
    vi.advanceTimersByTime(5000);
    expect(s.calls.commit).toEqual([11]);
  });

  it("Escape drops the run: one cancel, no commit, even after 600 ms", () => {
    vi.useFakeTimers();
    const s = slider("send", 30);
    s.key("ArrowUp");
    const e = s.key("Escape");
    expect(e.preventDefault).toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(s.calls.commit).toEqual([]);
    expect(s.calls.cancel).toBe(1);
  });

  it("Escape with no run open does nothing", () => {
    const s = slider("level", 0);
    const e = s.key("Escape");
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(s.calls).toEqual({ preview: [], commit: [], cancel: 0 });
  });

  it("Home is its own gesture: it ends an open run, then commits 0 at once", () => {
    vi.useFakeTimers();
    const s = slider("level", -3);
    s.key("ArrowUp");
    s.key("Home");
    expect(s.calls.commit).toEqual([-2.5, 0]);
    vi.advanceTimersByTime(2000);
    expect(s.calls.commit).toEqual([-2.5, 0]);
    expect(s.calls.preview).toEqual([-2.5]);
  });

  it("Home alone commits 0 with no preview", () => {
    const s = slider("pan", 40);
    s.key("Home");
    expect(s.calls).toEqual({ preview: [], commit: [0], cancel: 0 });
  });

  it("a run that returns to its start ends as a cancel, not a save", () => {
    vi.useFakeTimers();
    const s = slider("level", 0);
    s.key("ArrowUp");
    s.key("ArrowDown");
    vi.advanceTimersByTime(KEY_RUN_MS);
    expect(s.calls.commit).toEqual([]);
    expect(s.calls.cancel).toBe(1);
  });

  it("End on Level goes to minus infinity", () => {
    vi.useFakeTimers();
    const s = slider("level", 0);
    s.key("End");
    vi.advanceTimersByTime(KEY_RUN_MS);
    expect(s.calls.commit).toEqual([Number.NEGATIVE_INFINITY]);
  });

  it("ignores Ctrl, Alt and Meta, and unrelated keys, without taking the key", () => {
    const s = slider("level", 0);
    for (const mods of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      const e = s.key("ArrowUp", mods);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
    expect(s.key("a").preventDefault).not.toHaveBeenCalled();
    expect(s.calls).toEqual({ preview: [], commit: [], cancel: 0 });
  });

  it("ignores every key while disabled", () => {
    const s = slider("level", 0, { disabled: true });
    const e = s.key("ArrowUp");
    s.key("Home");
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(s.calls).toEqual({ preview: [], commit: [], cancel: 0 });
  });
});
