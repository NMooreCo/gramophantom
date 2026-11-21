import defaultPolicy from "../catalog/policy.js";
import type { Policy } from "../catalog/policy.js";

/** What the routes and the cron handler receive. Tests pass a stand-in Policy and a fixed clock. */
export interface WorkerDeps {
  policy: Policy;
  /** Milliseconds since the epoch. */
  now: () => number;
  /** Receives one JSON line per refusal and failure. Defaults to `console.log`. */
  log?: (line: string) => void;
}

export const defaultDeps: WorkerDeps = {
  policy: defaultPolicy,
  now: () => Date.now(),
};
