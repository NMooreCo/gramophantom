// Method and path dispatch. /api/*, /audio/* and /mcp go to routes; every other path goes to the
// static assets (the run-first patterns in cloudflare.config.ts already send only these three here).

import type { WorkerDeps } from "./deps.js";
import { logRefusal, refusal } from "./response.js";
import { handleApi } from "./routes/api.js";
import { handleAudio } from "./routes/audio.js";
import { handleMcp } from "./routes/mcp.js";

const under = (path: string, prefix: string): boolean => path === prefix || path.startsWith(`${prefix}/`);

export async function route(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (under(path, "/api")) return handleApi(request, env, deps);
  if (under(path, "/audio")) return handleAudio(request, env, deps);
  if (under(path, "/mcp")) return handleMcp(request, env, deps);
  return env.ASSETS.fetch(request);
}

/** Runs the route inside the outer try/catch: a throw from D1, R2 or the Policy is the Refusal. */
export async function dispatch(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  try {
    return await route(request, env, deps);
  } catch {
    logRefusal("error", null, deps.log);
    return refusal(request.method === "HEAD" ? "HEAD" : "GET");
  }
}
