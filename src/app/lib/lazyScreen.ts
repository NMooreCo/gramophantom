// first-load R3.6: a screen that loads by dynamic import. When its chunk has already loaded (a prefetch on
// hover or focus, or an earlier visit), the screen renders at once, with no Suspense and so no fallback
// (React keeps a shown fallback for at least 300 ms). Otherwise it goes through React.lazy and the nearest
// Suspense shows the fallback. The choice is made once per mount, so the element type never changes under
// a mounted screen and nothing remounts when the chunk arrives.
import { createElement, lazy, useState } from "react";
import type { ComponentType } from "react";
import type { LazyOnce } from "./lazyOnce.js";

export function lazyScreen<M, P extends object>(load: LazyOnce<M>, pick: (module: M) => ComponentType<P>): ComponentType<P> {
  const Lazy = lazy(() => load().then((m) => ({ default: pick(m) })));
  function Screen(props: P) {
    const [ready] = useState(() => load.peek());
    return ready !== undefined ? createElement(pick(ready), props) : createElement(Lazy as ComponentType<P>, props);
  }
  return Screen;
}
