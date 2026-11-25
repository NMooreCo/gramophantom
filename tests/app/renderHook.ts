// A tiny hook renderer for the node test project (no DOM): real state, refs, memo, callback,
// effects with cleanups, and useSyncExternalStore, re-rendering whenever state changes.
import * as React from "react";

type Internals = { H: unknown };
const internals = (
  React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: Internals }
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

interface EffectSlot {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | void;
}

export interface Rendered<T> {
  readonly current: T;
  /** Runs several state changes as one batch, then renders once (as React does inside an event handler). */
  act(change: () => void): void;
  unmount(): void;
}

function sameDeps(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  return a.every((v, i) => Object.is(v, b[i]));
}

/** Render a hook with state, refs, memo, callback and effects (with cleanups), re-rendering on setState. */
export function renderHook<T>(hook: () => T): Rendered<T> {
  const slots: unknown[] = [];
  let result!: T;
  let dirty = false;
  let busy = false;
  let unmounted = false;
  const pending: Array<() => void> = [];

  const render = (): void => {
    let cursor = 0;
    const dispatcher = {
      useState(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
        const set = (v: unknown): void => {
          if (unmounted) return;
          const next = typeof v === "function" ? (v as (p: unknown) => unknown)(slots[i]) : v;
          if (Object.is(next, slots[i])) return;
          slots[i] = next;
          dirty = true;
          if (!busy) commit();
        };
        return [slots[i], set];
      },
      useRef(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = { current: init };
        return slots[i];
      },
      useId() {
        return `:r${cursor++}:`;
      },
      useMemo(factory: () => unknown, deps: readonly unknown[]) {
        const i = cursor++;
        const prev = slots[i] as { deps: readonly unknown[]; value: unknown } | undefined;
        if (prev !== undefined && sameDeps(prev.deps, deps)) return prev.value;
        const value = factory();
        slots[i] = { deps, value };
        return value;
      },
      useCallback(fn: unknown, deps: readonly unknown[]) {
        return (dispatcher.useMemo as (f: () => unknown, d: readonly unknown[]) => unknown)(() => fn, deps);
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
      useSyncExternalStore(
        subscribe: (listener: () => void) => () => void,
        getSnapshot: () => unknown,
      ) {
        const i = cursor++;
        if (!(i in slots)) {
          slots[i] = { cleanup: undefined, deps: undefined } satisfies EffectSlot;
          pending.push(() => {
            slots[i] = {
              deps: undefined,
              cleanup: subscribe(() => {
                if (unmounted) return;
                dirty = true;
                if (!busy) commit();
              }),
            } satisfies EffectSlot;
          });
        }
        return getSnapshot();
      },
    };
    const previous = internals.H;
    internals.H = dispatcher;
    try {
      result = hook();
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
    get current() {
      return result;
    },
    act(change) {
      busy = true;
      try {
        change();
      } finally {
        busy = false;
      }
      if (dirty) commit();
    },
    unmount() {
      for (const s of slots) {
        const slot = s as Partial<EffectSlot> | undefined;
        if (slot !== undefined && slot !== null && typeof slot.cleanup === "function") slot.cleanup();
      }
      unmounted = true;
    },
  };
}
