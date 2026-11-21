// GET /api/records/:id/provenance
//
// The order of the checks is fixed so that a 400 can never reveal a hidden record:
//   1. method (405), done by the caller   2. date   3. disc and assessment
//   4. Policy.decideProvenance            5. us=confirmed (400)   6. stems and the builder

import { renderProvenanceText, buildProvenance } from "../../catalog/provenance.js";
import { loadSideStems } from "../../catalog/store.js";
import { d1SqlPort } from "../d1-store.js";
import type { WorkerDeps } from "../deps.js";
import { badRequest, json, logRefusal, refusal } from "../response.js";
import { lookupSide, today } from "./common.js";

export async function handleProvenance(request: Request, env: Env, deps: WorkerDeps, id: string): Promise<Response> {
  const date = today(deps);
  if (date === null) {
    logRefusal("malformed", null, deps.log);
    return refusal();
  }
  const db = d1SqlPort(env.DB);
  const found = await lookupSide(db, deps, id, date);
  if (!found.ok) {
    logRefusal(found.reason, id, deps.log);
    return refusal();
  }
  const decision = deps.policy.decideProvenance(found.assessment);
  if (!decision.allow) {
    logRefusal(decision.reason, id, deps.log);
    return refusal();
  }

  // Only now, for a record that is already public in the listings, may the request shape matter.
  const url = new URL(request.url);
  if (url.searchParams.get("us") !== "confirmed") {
    return badRequest("Confirm US use with us=confirmed.");
  }

  const stems = await loadSideStems(db, id);
  const data = buildProvenance(found.disc, found.side, decision.value.gate, stems, date);
  if ((request.headers.get("accept") ?? "").toLowerCase().includes("application/json")) {
    return json(data);
  }
  return new Response(renderProvenanceText(data), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
