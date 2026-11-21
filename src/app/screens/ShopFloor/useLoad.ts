import { useCallback, useEffect, useRef, useState } from "react";

export type Load<T> =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; value: T }
  | { state: "error" };

/**
 * Runs `fetcher` and tracks its result. With `auto`, it runs on mount; otherwise only when
 * `load()` is called (a crate is read the first time it is opened). Calling `load()` again retries.
 */
export function useLoad<T>(fetcher: (signal: AbortSignal) => Promise<T>, auto: boolean): { result: Load<T>; load: () => void } {
  const [result, setResult] = useState<Load<T>>({ state: auto ? "loading" : "idle" });
  const controller = useRef<AbortController | null>(null);
  const latest = useRef(fetcher);
  latest.current = fetcher;

  const load = useCallback(() => {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setResult({ state: "loading" });
    latest.current(c.signal).then(
      (value) => {
        if (!c.signal.aborted) setResult({ state: "ready", value });
      },
      () => {
        if (!c.signal.aborted) setResult({ state: "error" });
      },
    );
  }, []);

  useEffect(() => {
    if (auto) load();
    return () => controller.current?.abort();
  }, [auto, load]);

  return { result, load };
}
