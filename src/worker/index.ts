// Minimal stub: refuses every request until the routes are built (task 7).
// The scheduled handler already runs the unlock job.
import { scheduledUnlock } from "./cron/unlock.js";
import defaultPolicy from "../catalog/policy.js";

const REFUSAL_BODY = '{"error":"not-found"}';

export default {
  async fetch(): Promise<Response> {
    return new Response(REFUSAL_BODY, {
      status: 404,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  },
  async scheduled(controller: ScheduledController, env: { DB: D1Database }): Promise<void> {
    await scheduledUnlock(controller, env, { policy: defaultPolicy });
  },
};
