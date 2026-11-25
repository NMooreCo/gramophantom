// BounceDialog: the pure reducer, the static markup of each phase, the scanner, and the wiring
// (start is not called before the confirmation). The node project has no DOM, so a small renderer
// runs the component with real state and effects.
import * as React from "react";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BounceResult } from "../../../src/app/engine/bounce.js";
import {
  BOUNCE_CANCELLED,
  BOUNCE_DONE,
  BOUNCE_FAILED,
  BounceDialog,
  bounceReducer,
  initialBounceState,
  wholePercent,
} from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import type { BounceAction, BounceDialogProps, BounceState } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import { ConfirmUs } from "../../../src/app/screens/ExportSheet/ConfirmUs.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll } from "./hookHarness.js";
import type { Props } from "./hookHarness.js";

const run = (actions: BounceAction[], from: BounceState = initialBounceState): BounceState =>
  actions.reduce(bounceReducer, from);

const rendering = run([{ type: "confirm", target: "song" }]);
const delivering = run([{ type: "rendered", result: { ok: true, wav: new Uint8Array(4), seconds: 1, gainDb: 0 } }], rendering);
const refusal = (reason: "too-long" | "empty" | "cancelled" | "failed", message: string): BounceResult => ({
  ok: false,
  reason,
  message,
});

describe("wholePercent", () => {
  it("rounds and clamps, and treats non-finite as 0", () => {
    expect(wholePercent(12.4)).toBe(12);
    expect(wholePercent(12.5)).toBe(13);
    expect(wholePercent(-5)).toBe(0);
    expect(wholePercent(180)).toBe(100);
    expect(wholePercent(Number.NaN)).toBe(0);
    expect(wholePercent(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("bounceReducer", () => {
  it("starts in the confirm phase with nothing said", () => {
    expect(initialBounceState).toMatchObject({ phase: "confirm", percent: 0, announcement: null, closed: false });
  });

  it("ignores progress, cancel and results before the confirmation", () => {
    expect(bounceReducer(initialBounceState, { type: "progress", percent: 50 })).toBe(initialBounceState);
    expect(bounceReducer(initialBounceState, { type: "cancel" })).toBe(initialBounceState);
    expect(bounceReducer(initialBounceState, { type: "dismiss" })).toBe(initialBounceState);
    expect(bounceReducer(initialBounceState, { type: "threw" })).toBe(initialBounceState);
    expect(bounceReducer(initialBounceState, { type: "rendered", result: refusal("empty", "x") })).toBe(initialBounceState);
  });

  it("declining closes the dialog from the confirm phase only", () => {
    expect(bounceReducer(initialBounceState, { type: "decline" }).closed).toBe(true);
    expect(bounceReducer(rendering, { type: "decline" })).toBe(rendering);
  });

  it("confirming starts rendering at 0 percent and names the target", () => {
    expect(rendering).toMatchObject({ phase: "rendering", percent: 0, announcement: "Bouncing the song. 0 percent.", announceSeq: 1 });
    expect(run([{ type: "confirm", target: "scene C" }]).announcement).toBe("Bouncing the scene C. 0 percent.");
    expect(bounceReducer(rendering, { type: "confirm", target: "song" })).toBe(rendering);
  });

  it("keeps progress as a whole percent that never goes back", () => {
    const s = run([{ type: "progress", percent: 10.6 }, { type: "progress", percent: 4 }], rendering);
    expect(s.percent).toBe(11);
  });

  it("announces 25, 50 and 75 percent once each, and stays quiet between them", () => {
    let s = rendering;
    const said: string[] = [];
    for (let p = 1; p <= 99; p++) {
      const before = s.announceSeq;
      s = bounceReducer(s, { type: "progress", percent: p });
      if (s.announceSeq !== before) said.push(s.announcement as string);
    }
    expect(said).toEqual(["25 percent.", "50 percent.", "75 percent."]);
    expect(bounceReducer(s, { type: "progress", percent: 76 }).announceSeq).toBe(s.announceSeq);
  });

  it("announces only the highest quarter when progress jumps", () => {
    const s = bounceReducer(rendering, { type: "progress", percent: 60 });
    expect(s.announcement).toBe("50 percent.");
    expect(s.announceSeq).toBe(rendering.announceSeq + 1);
  });

  it("does not announce 100 percent as a quarter; the end announces itself", () => {
    const s = bounceReducer(rendering, { type: "progress", percent: 100 });
    expect(s.percent).toBe(100);
    expect(s.announcement).toBe("75 percent.");
    expect(delivering.announcement).toBe("Bounce rendered. Saving the files.");
    expect(delivering).toMatchObject({ phase: "delivering", percent: 100, band: 4 });
  });

  it("ignores progress outside the rendering phase", () => {
    expect(bounceReducer(delivering, { type: "progress", percent: 10 })).toBe(delivering);
  });

  it("cancel during rendering says nothing was saved, and a late result is ignored", () => {
    const s = bounceReducer(rendering, { type: "cancel" });
    expect(s.phase).toBe("cancelled");
    expect(s.announcement).toBe(BOUNCE_CANCELLED);
    expect(bounceReducer(s, { type: "rendered", result: { ok: true, wav: new Uint8Array(1), seconds: 1, gainDb: 0 } })).toBe(s);
    expect(bounceReducer(delivering, { type: "cancel" })).toBe(delivering);
  });

  it("a cancelled result from the engine ends as cancelled", () => {
    const s = bounceReducer(rendering, { type: "rendered", result: refusal("cancelled", "ignored") });
    expect(s).toMatchObject({ phase: "cancelled", announcement: BOUNCE_CANCELLED });
  });

  it("shows the engine's own message for too-long and empty", () => {
    for (const reason of ["too-long", "empty"] as const) {
      const message = `refusal text for ${reason}`;
      const s = bounceReducer(rendering, { type: "rendered", result: refusal(reason, message) });
      expect(s).toMatchObject({ phase: "refused", message, announcement: message });
    }
  });

  it("an engine failure shows its message as failed", () => {
    const s = bounceReducer(rendering, { type: "rendered", result: refusal("failed", "Render broke.") });
    expect(s).toMatchObject({ phase: "failed", message: "Render broke." });
  });

  it("a thrown start or deliver ends as failed with the standard message", () => {
    expect(bounceReducer(rendering, { type: "threw" })).toMatchObject({ phase: "failed", message: BOUNCE_FAILED });
    expect(bounceReducer(delivering, { type: "threw" })).toMatchObject({ phase: "failed", message: BOUNCE_FAILED });
  });

  it("delivery done, refused and failed", () => {
    expect(bounceReducer(delivering, { type: "delivered", outcome: { kind: "done" } })).toMatchObject({
      phase: "done",
      announcement: BOUNCE_DONE,
    });
    const msg = "That record is not on the table.";
    expect(bounceReducer(delivering, { type: "delivered", outcome: { kind: "refused", message: msg } })).toMatchObject({
      phase: "refused",
      message: msg,
      announcement: msg,
    });
    expect(bounceReducer(delivering, { type: "delivered", outcome: { kind: "failed" } })).toMatchObject({
      phase: "failed",
      message: BOUNCE_FAILED,
    });
    expect(bounceReducer(rendering, { type: "delivered", outcome: { kind: "done" } })).toBe(rendering);
  });

  it("dismiss closes only once the dialog has ended", () => {
    expect(bounceReducer(rendering, { type: "dismiss" })).toBe(rendering);
    expect(bounceReducer(delivering, { type: "dismiss" })).toBe(delivering);
    const done = bounceReducer(delivering, { type: "delivered", outcome: { kind: "done" } });
    expect(bounceReducer(done, { type: "dismiss" }).closed).toBe(true);
  });

  it("repeating the same text still counts as a new announcement", () => {
    const a = bounceReducer(rendering, { type: "threw" });
    expect(a.announceSeq).toBe(rendering.announceSeq + 1);
  });
});

const noop = () => {};
const props = (over: Partial<BounceDialogProps> = {}): BounceDialogProps => ({
  target: "song",
  start: () => new Promise<BounceResult>(() => {}),
  deliver: () => new Promise(() => {}),
  onClose: noop,
  announce: noop,
  ...over,
});
const html = (over: Partial<BounceDialogProps> = {}): string =>
  renderToStaticMarkup(createElement(BounceDialog, props(over)));

describe("BounceDialog markup", () => {
  it("renders the confirmation first: US-use text, named dialog, no progress", () => {
    const out = html();
    expect(out).toContain("Before you leave an offering");
    expect(out).toContain("Yes, I&#x27;ll use these in the US");
    expect(out).not.toContain("<progress");
    expect(scanMarkup(out)).toEqual([]);
  });

  it("does not call start or deliver while rendering the confirmation", () => {
    const start = vi.fn();
    const deliver = vi.fn();
    html({ start, deliver });
    expect(start).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
});

// ---- a renderer that runs effects, so the wiring can be tested ----

type Internals = { H: unknown };
const internals = (
  React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: Internals }
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

interface EffectSlot {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | void;
}

const sameDeps = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

interface Live {
  tree(): ReactElement;
  unmount(): void;
}

function mountLive(component: (p: BounceDialogProps) => unknown, p: BounceDialogProps): Live {
  const slots: unknown[] = [];
  let tree!: ReactElement;
  let dirty = false;
  let busy = false;
  let unmounted = false;
  const pending: Array<() => void> = [];

  const render = (): void => {
    let cursor = 0;
    const dispatcher = {
      useReducer(reducer: (s: unknown, a: unknown) => unknown, init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = init;
        const dispatch = (a: unknown): void => {
          if (unmounted) return;
          const next = reducer(slots[i], a);
          if (Object.is(next, slots[i])) return;
          slots[i] = next;
          dirty = true;
          if (!busy) commit();
        };
        return [slots[i], dispatch];
      },
      useRef(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = { current: init };
        return slots[i];
      },
      useId() {
        return `:b${cursor++}:`;
      },
      useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
        const i = cursor++;
        const prev = slots[i] as EffectSlot | undefined;
        if (prev !== undefined && sameDeps(prev.deps, deps)) return;
        pending.push(() => {
          if (prev !== undefined && typeof prev.cleanup === "function") prev.cleanup();
          slots[i] = { deps, cleanup: effect() } satisfies EffectSlot;
        });
        if (prev === undefined) slots[i] = { deps: undefined, cleanup: undefined } satisfies EffectSlot;
      },
    };
    const previous = internals.H;
    internals.H = dispatcher;
    try {
      tree = component(p) as ReactElement;
    } finally {
      internals.H = previous;
    }
  };

  function commit(): void {
    busy = true;
    try {
      do {
        dirty = false;
        render();
        for (const run of pending.splice(0)) run();
      } while (dirty);
    } finally {
      busy = false;
    }
  }

  commit();
  return {
    tree: () => tree,
    unmount() {
      for (const s of slots) {
        const slot = s as Partial<EffectSlot> | undefined;
        if (slot && typeof slot.cleanup === "function") slot.cleanup();
      }
      unmounted = true;
    },
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const confirmProps = (live: Live): Props => {
  const el = (live.tree() as ReactElement<Props>);
  expect(el.type).toBe(ConfirmUs);
  return el.props;
};
const staticOf = (live: Live): string => {
  // The tree is plain host elements after the confirmation; render it for the scanner.
  return renderToStaticMarkup(live.tree());
};

describe("BounceDialog wiring", () => {
  // The focus effect reads document.activeElement; the node project has no DOM.
  beforeAll(() => {
    vi.stubGlobal("document", { activeElement: null });
    vi.stubGlobal("HTMLElement", class {});
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("does not call start until the US-use confirmation, then starts once", async () => {
    const start = vi.fn(() => new Promise<BounceResult>(() => {}));
    const live = mountLive(BounceDialog as never, props({ start }));
    expect(start).not.toHaveBeenCalled();
    (confirmProps(live)["onConfirm"] as () => void)();
    expect(start).toHaveBeenCalledTimes(1);
    expect(staticOf(live)).toContain("Bouncing the song");
    live.unmount();
  });

  it("declining closes without starting", () => {
    const start = vi.fn();
    const onClose = vi.fn();
    const live = mountLive(BounceDialog as never, props({ start, onClose }));
    (confirmProps(live)["onDecline"] as () => void)();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    live.unmount();
  });

  it("shows progress and announces the milestones", async () => {
    const announce = vi.fn();
    let report!: (p: number) => void;
    const start = vi.fn((_s: AbortSignal, onProgress: (p: number) => void) => {
      report = onProgress;
      return new Promise<BounceResult>(() => {});
    });
    const live = mountLive(BounceDialog as never, props({ start, announce }));
    (confirmProps(live)["onConfirm"] as () => void)();
    report(30);
    report(55.4);
    const out = staticOf(live);
    expect(out).toContain('value="55"');
    expect(out).toContain("55%");
    expect(announce.mock.calls.map((c) => c[0])).toEqual(["Bouncing the song. 0 percent.", "25 percent.", "50 percent."]);
    expect(scanMarkup(out)).toEqual([]);
    live.unmount();
  });

  it("cancel aborts the render, ships nothing and says so", async () => {
    let signal!: AbortSignal;
    const deliver = vi.fn();
    const start = vi.fn((s: AbortSignal) => {
      signal = s;
      return new Promise<BounceResult>(() => {});
    });
    const live = mountLive(BounceDialog as never, props({ start, deliver }));
    (confirmProps(live)["onConfirm"] as () => void)();
    const cancel = findAll(live.tree(), (t, p) => t === "button" && p.className === "bounce-dialog__cancel")[0]!;
    (cancel.props["onClick"] as () => void)();
    expect(signal.aborted).toBe(true);
    const out = staticOf(live);
    expect(out).toContain(BOUNCE_CANCELLED);
    expect(out).toContain("Close");
    expect(deliver).not.toHaveBeenCalled();
    expect(scanMarkup(out)).toEqual([]);
    live.unmount();
  });

  it.each([
    ["too-long", "That is over ten minutes."],
    ["empty", "There is nothing to bounce."],
  ] as const)("a %s refusal shows its message and does not deliver", async (reason, message) => {
    const deliver = vi.fn();
    const live = mountLive(BounceDialog as never, props({ start: async () => refusal(reason, message), deliver }));
    (confirmProps(live)["onConfirm"] as () => void)();
    await flush();
    const out = staticOf(live);
    expect(out).toContain(message);
    expect(out).toContain("bounce-dialog__status--refused");
    expect(deliver).not.toHaveBeenCalled();
    expect(scanMarkup(out)).toEqual([]);
    live.unmount();
  });

  it("delivers a rendered bounce and shows the done message", async () => {
    const wav = new Uint8Array([1, 2, 3]);
    const deliver = vi.fn(async () => ({ kind: "done" as const }));
    const live = mountLive(
      BounceDialog as never,
      props({ start: async () => ({ ok: true, wav, seconds: 2, gainDb: 0 }), deliver }),
    );
    (confirmProps(live)["onConfirm"] as () => void)();
    await flush();
    expect(deliver).toHaveBeenCalledWith(wav);
    expect(staticOf(live)).toContain(BOUNCE_DONE);
    live.unmount();
  });

  it("a refused delivery shows the export sheet's message", async () => {
    const message = "This record is not on the table.";
    const live = mountLive(
      BounceDialog as never,
      props({
        start: async () => ({ ok: true, wav: new Uint8Array(1), seconds: 1, gainDb: 0 }),
        deliver: async () => ({ kind: "refused" as const, message }),
      }),
    );
    (confirmProps(live)["onConfirm"] as () => void)();
    await flush();
    expect(staticOf(live)).toContain(message);
    live.unmount();
  });

  it("a thrown start or a failed delivery shows the failure message", async () => {
    const a = mountLive(BounceDialog as never, props({ start: () => Promise.reject(new Error("boom")) }));
    (confirmProps(a)["onConfirm"] as () => void)();
    await flush();
    expect(staticOf(a)).toContain(BOUNCE_FAILED);
    a.unmount();

    const b = mountLive(
      BounceDialog as never,
      props({
        start: async () => ({ ok: true, wav: new Uint8Array(1), seconds: 1, gainDb: 0 }),
        deliver: async () => ({ kind: "failed" as const }),
      }),
    );
    (confirmProps(b)["onConfirm"] as () => void)();
    await flush();
    const out = staticOf(b);
    expect(out).toContain(BOUNCE_FAILED);
    expect(scanMarkup(out)).toEqual([]);
    b.unmount();
  });

  it("leaving mid-render aborts it", () => {
    let signal!: AbortSignal;
    const live = mountLive(
      BounceDialog as never,
      props({
        start: (s) => {
          signal = s;
          return new Promise<BounceResult>(() => {});
        },
      }),
    );
    (confirmProps(live)["onConfirm"] as () => void)();
    live.unmount();
    expect(signal.aborted).toBe(true);
  });
});
