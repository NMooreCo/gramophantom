// GET and HEAD /audio/:id/:kind?format=
//
// Check order: method (no D1, no R2), stem request, date, side and Policy, then R2.
// Every failure, including a throw, is the Refusal. HEAD runs every check GET runs.

import { loadStem } from "../../catalog/store.js";
import type { StemRow } from "../../catalog/types.js";
import { d1SqlPort } from "../d1-store.js";
import type { WorkerDeps } from "../deps.js";
import { parseRange } from "../range.js";
import { logRefusal, methodNotAllowed, refusal } from "../response.js";
import { lookupSide, parseId, today } from "./common.js";

const CONTENT_TYPES = { mp3: "audio/mpeg", wav: "audio/wav" } as const;

function audioHeaders(stem: StemRow, extra: Record<string, string>): Headers {
  return new Headers({
    "content-type": CONTENT_TYPES[stem.format],
    "accept-ranges": "bytes",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
}

export async function handleAudio(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  const method = request.method;
  const refuse = (reason: string, id: string | null = null): Response => {
    logRefusal(reason, id, deps.log);
    return refusal(method);
  };

  try {
    const url = new URL(request.url);
    const segments = url.pathname.split("/");
    // ["", "audio", id, kind]
    if (segments.length !== 4 || segments[1] !== "audio") return refuse("unknown");
    const id = parseId(segments[2] ?? "");
    if (id === null) return refuse("malformed");

    let kindText: string;
    try {
      kindText = decodeURIComponent(segments[3] ?? "");
    } catch {
      return refuse("bad-kind", id);
    }
    const requested = deps.policy.parseStemRequest(kindText, url.searchParams.get("format"));
    if (!requested.allow) return refuse(requested.reason, id);

    const date = today(deps);
    if (date === null) return refuse("malformed", id);

    const db = d1SqlPort(env.DB);
    const found = await lookupSide(db, deps, id, date);
    if (!found.ok) return refuse(found.reason, id);

    const key = `${id}/${requested.value.kind}.${requested.value.format}`;
    const stem = await loadStem(db, key);
    const decision = deps.policy.decideAudio(found.assessment, stem);
    if (!decision.allow) return refuse(decision.reason, id);
    const allowed = decision.value;

    const head = await env.AUDIO.head(allowed.r2Key);
    if (head === null || head.size !== allowed.bytes) return refuse("stem-missing", id);
    const size = head.size;

    const range = parseRange(request.headers.get("range"), size);
    if (range.kind === "unsatisfiable") {
      return new Response(null, {
        status: 416,
        headers: audioHeaders(allowed, { "content-range": `bytes */${size}` }),
      });
    }

    const partial = range.kind === "range";
    const start = partial ? range.start : 0;
    const end = partial ? range.end : size - 1;
    const length = size === 0 ? 0 : end - start + 1;
    const headers = audioHeaders(allowed, {
      "content-length": String(length),
      ...(partial ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    });
    const status = partial ? 206 : 200;

    if (method === "HEAD") return new Response(null, { status, headers });

    const object = await env.AUDIO.get(allowed.r2Key, partial ? { range: { offset: start, length } } : undefined);
    if (object === null || object.size !== size) return refuse("stem-missing", id);
    return new Response(object.body, { status, headers });
  } catch {
    return refuse("error");
  }
}
