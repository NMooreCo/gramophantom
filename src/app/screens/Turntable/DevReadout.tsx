import { useEffect, useState } from "react";
import { latestMs, subscribe } from "../../engine/clickToSound.js";

/**
 * Development-only readout. Reached only through
 * `import.meta.env.DEV ? lazy(() => import("./DevReadout.js")) : null`.
 */
export const __GRAMOPHANTOM_DEV_ONLY__ = "__GRAMOPHANTOM_DEV_ONLY__";

export default function DevReadout() {
  const [ms, setMs] = useState<number | null>(latestMs());

  useEffect(() => subscribe(setMs), []);

  return (
    <p role="status" data-dev-only={__GRAMOPHANTOM_DEV_ONLY__}>
      Click to sound: {ms === null ? "–" : `${Math.round(ms)} ms`}
    </p>
  );
}
