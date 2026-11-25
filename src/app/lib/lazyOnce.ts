// first-load R3.3, R3.4: one import per route chunk, shared by the prefetch and the screen.
// Pure: it only wraps the loader it is given.

export interface LazyOnce<T> {
  /** Runs the loader, or returns the run that is pending or resolved. */
  (): Promise<T>;
  /** The resolved value, or undefined while nothing has resolved yet. */
  peek(): T | undefined;
}

/**
 * Wraps a loader so it runs at most once while its promise is pending or resolved. Every call in that
 * time returns the same promise. A rejection clears it, so the next call runs the loader again.
 */
export function lazyOnce<T>(load: () => Promise<T>): LazyOnce<T> {
  let current: Promise<T> | null = null;
  let value: { v: T } | null = null;
  const run = (): Promise<T> => {
    if (current !== null) return current;
    const started = load();
    current = started;
    started.then(
      (v) => {
        if (current === started) value = { v };
      },
      () => {
        if (current === started) current = null;
      },
    );
    return started;
  };
  return Object.assign(run, { peek: (): T | undefined => value?.v });
}
