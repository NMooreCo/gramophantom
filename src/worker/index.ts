// The Worker entry point. `createWorker(deps)` takes the Policy and the clock as dependencies, so
// tests can pass a stand-in Policy and a fixed time. The default export uses the real ones.

import { scheduledUnlock } from "./cron/unlock.js";
import { defaultDeps } from "./deps.js";
import type { WorkerDeps } from "./deps.js";
import { dispatch } from "./router.js";

export type { WorkerDeps } from "./deps.js";

export function createWorker(overrides: Partial<WorkerDeps> = {}) {
  const deps: WorkerDeps = { ...defaultDeps, ...overrides };
  return {
    async fetch(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
      return dispatch(request, env, deps);
    },
    async scheduled(controller: ScheduledController, env: Env, _ctx?: ExecutionContext): Promise<void> {
      await scheduledUnlock(controller, env, { policy: deps.policy });
    },
  };
}

export default createWorker();
