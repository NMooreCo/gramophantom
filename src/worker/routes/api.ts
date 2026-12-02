// The Catalog_API: read-only JSON routes. Every handler loads discs, has the Policy assess them
// for the US-wide date, and shapes what the Policy allowed. No rights or visibility rule lives here.

import { calendarToText } from "../../catalog/d1-mapping.js";
import { arrivals, assessedSides, crateCounts, crateList, search, toListItem, withheldListing } from "../../catalog/listing.js";
import { loadDiscs, loadSideStems } from "../../catalog/store.js";
import { ARCHIVE_CREDIT_TEXT, CRATE_NAMES, CRATES } from "../../catalog/types.js";
import type { Crate } from "../../catalog/types.js";
import type { RecordResponse } from "../../catalog/types.js";
import { d1SqlPort } from "../d1-store.js";
import type { WorkerDeps } from "../deps.js";
import { badRequest, json, logRefusal, methodNotAllowed, refusal } from "../response.js";
import { lookupSide, parseId, today } from "./common.js";
import { handleProvenance } from "./provenance.js";
import { handleSongs } from "./songs.js";
import { loadStemMarks } from "./tempo.js";
import type { StemMarks } from "./tempo.js";

const MAX_QUERY_CHARS = 100;

function isCrate(x: string): x is Crate {
  return (CRATES as readonly string[]).includes(x);
}

export async function handleApi(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  const url = new URL(request.url);
  const segments = url.pathname.split("/").filter((s, i) => !(i === 0 && s === ""));
  // segments[0] is "api"
  const [, resource, a, b, ...rest] = segments;
  // Only /api/songs takes anything but GET; its own handler answers the other methods.
  if (resource !== "songs" && request.method !== "GET") return methodNotAllowed("GET");
  if (rest.length > 0) return refusal();

  switch (resource) {
    case "songs":
      return b === undefined ? handleSongs(request, env, deps, a) : refusal();
    case "crates":
      if (a === undefined) return crates(env, deps);
      if (b === undefined) return crateRoute(env, deps, a);
      return refusal();
    case "records": {
      if (a === undefined) return refusal();
      const id = parseId(a);
      if (id === null) {
        logRefusal("malformed", null, deps.log);
        return refusal();
      }
      if (b === undefined) return record(env, deps, id);
      if (b === "provenance") return handleProvenance(request, env, deps, id);
      return refusal();
    }
    case "search":
      return a === undefined ? searchRoute(url, env, deps) : refusal();
    case "arrivals":
      return a === undefined ? arrivalsRoute(url, env, deps) : refusal();
    default:
      return refusal();
  }
}

async function listed(env: Env, deps: WorkerDeps) {
  const date = today(deps);
  if (date === null) return null;
  const discs = await loadDiscs(d1SqlPort(env.DB));
  return assessedSides(discs, date, deps.policy);
}

async function crates(env: Env, deps: WorkerDeps): Promise<Response> {
  const sides = await listed(env, deps);
  if (sides === null) return refusal();
  return json({ crates: crateCounts(sides) });
}

async function crateRoute(env: Env, deps: WorkerDeps, name: string): Promise<Response> {
  if (!isCrate(name)) return refusal();
  const sides = await listed(env, deps);
  if (sides === null) return refusal();
  return json({ crate: name, name: CRATE_NAMES[name], records: crateList(sides, name) });
}

async function searchRoute(url: URL, env: Env, deps: WorkerDeps): Promise<Response> {
  const raw = url.searchParams.get("q");
  const q = raw === null ? "" : raw.trim();
  if (q === "") return badRequest("q is required.");
  if (Array.from(q).length > MAX_QUERY_CHARS) return badRequest("q is too long.");
  const sides = await listed(env, deps);
  if (sides === null) return refusal();
  return json({ query: q, records: search(sides, q) });
}

async function arrivalsRoute(url: URL, env: Env, deps: WorkerDeps): Promise<Response> {
  const raw = url.searchParams.get("year");
  const year = raw !== null && /^[0-9]{4}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(year) || year < 1800 || year > 2100) return badRequest("year must be a whole number from 1800 to 2100.");
  const sides = await listed(env, deps);
  if (sides === null) return refusal();
  return json({ year, records: arrivals(sides, year) });
}

async function record(env: Env, deps: WorkerDeps, id: string): Promise<Response> {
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
  const page = deps.policy.decideRecordPage(found.assessment);
  if (!page.allow) {
    logRefusal(page.reason, id, deps.log);
    return refusal();
  }
  const { disc, side, assessment } = found;
  const gate = assessment.gate;
  const item = toListItem({ disc, side, assessment });
  if (gate === null || item === null) {
    logRefusal("malformed", id, deps.log);
    return refusal();
  }

  const body: RecordResponse = {
    ...item,
    // The status and free-on date come from the Policy's page decision, not from the listing copy.
    status: page.value.status,
    sleeve: {
      title: side.title,
      performers: side.performers,
      personnel: side.personnel,
      year: item.year,
      label: disc.label,
      catalogNumber: disc.catalogNumber,
      recorded: side.recorded,
      crate: side.crate,
    },
    credit: side.credit,
    archiveCredit: { text: ARCHIVE_CREDIT_TEXT, url: side.sourceUrl?.value ?? null },
    evidence: {
      issue: { items: disc.issueEvidence, notes: disc.issueNotes, usIssueNotes: disc.usIssueNotes },
      song: { composers: side.song.composers, items: side.songEvidence, notes: side.songNotes },
    },
    rights: {
      rule: { recording: gate.recordingRule?.rule ?? null, song: gate.songRule?.rule ?? null },
      freeOn: calendarToText(page.value.freeOn),
      reason: gate.reason,
      evaluatedOn: calendarToText(date),
    },
  };
  if (page.value.status === "arriving") body.freeOn = calendarToText(page.value.freeOn);
  if (side.bio !== null) body.bio = { text: side.bio.text, sources: side.bio.sources };
  if (page.value.status === "cleared") {
    const stems = await loadSideStems(db, id);
    let marks = new Map<string, StemMarks>();
    try {
      marks = await loadStemMarks(db, id);
    } catch {
      // A failed marks lookup only means no tempoBpm, beats or loopPoints; the record still answers.
    }
    body.stems = stems
      .filter((s) => s.status === "published")
      .map((s) => {
        const out: NonNullable<RecordResponse["stems"]>[number] = {
          kind: s.kind,
          format: s.format,
          bytes: s.bytes,
          url: `/audio/${id}/${s.kind}?format=${s.format}`,
        };
        const mark = marks.get(`${s.kind}/${s.format}`);
        if (mark?.musicalKey !== undefined) out.musicalKey = mark.musicalKey;
        if (mark?.bpm !== undefined) out.tempoBpm = mark.bpm;
        if (mark?.beats !== undefined) out.beats = mark.beats;
        if (mark?.loopPoints !== undefined) out.loopPoints = mark.loopPoints;
        return out;
      });
    const withheld = withheldListing(stems);
    if (withheld.length > 0) body.withheld = withheld;
  }
  return json(body);
}
