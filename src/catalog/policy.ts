// THE decision module. Every allow-or-refuse decision in the catalog lives here.
//
// Pure: no I/O, no clock, no Worker globals. It takes the date as an argument and
// re-runs the rights gate on the stored facts, never trusting a stored result.
// Every exported function catches its own errors and returns a refusal.

import { evaluate, evaluateDisc } from "../rights/index.js";
import type { CalendarDate, GateResult } from "../rights/index.js";
import { toGateRequest } from "./gate-input.js";
import { parseManifestFile } from "./manifest.js";
import { parseStemFormat, parseStemKind } from "./types.js";
import type {
  Decision,
  Decoded,
  DiscAssessment,
  ListEntry,
  PublishInput,
  QueueDecision,
  RefusalReason,
  SideAssessment,
  StemFormat,
  StemKind,
  StemRow,
  StoredDisc,
  StoredResult,
  StoredSide,
  UnlockDecision,
} from "./types.js";

export type { SideAssessment, DiscAssessment, ListEntry } from "./types.js";

export interface Policy {
  assessDisc(disc: Decoded<StoredDisc>, date: CalendarDate): DiscAssessment;
  decideRecordPage(a: SideAssessment): Decision<ListEntry>;
  parseStemRequest(kind: unknown, format: unknown): Decision<{ kind: StemKind; format: StemFormat }>;
  decideAudio(a: SideAssessment, stem: StemRow | null): Decision<StemRow>;
  decideProvenance(a: SideAssessment): Decision<{ gate: GateResult; rating: "none" | "mild" }>;
  decidePublish(input: PublishInput): Decision<StemRow>;
  decideQueue(a: SideAssessment, side: StoredSide, stems: StemRow[]): QueueDecision;
  decideUnlock(a: SideAssessment, stored: StoredResult | null): UnlockDecision;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const refuse = (reason: RefusalReason): { allow: false; reason: RefusalReason } => ({
  allow: false,
  reason,
});

function isCalendarDate(d: unknown): d is CalendarDate {
  if (typeof d !== "object" || d === null) return false;
  const { year, month, day } = d as Record<string, unknown>;
  return (
    typeof year === "number" &&
    Number.isInteger(year) &&
    typeof month === "number" &&
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12 &&
    typeof day === "number" &&
    Number.isInteger(day) &&
    day >= 1 &&
    day <= 31
  );
}

function sameDate(a: CalendarDate, b: CalendarDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** The gate says it knows the complete free-on date. */
function hasKnownFreeOn(gate: GateResult): gate is GateResult & { freeOn: CalendarDate } {
  return (
    gate.status === "locked" &&
    (gate.lockReason === "recording-term-running" || gate.lockReason === "song-term-running") &&
    gate.freeOn !== undefined
  );
}

function visibilityOf(side: StoredSide): Decision<{ rating: "none" | "mild" }> {
  if (side.withdrawn !== false) {
    return side.withdrawn === true ? refuse("withdrawn") : refuse("malformed");
  }
  switch (side.rating) {
    case "none":
    case "mild":
      return { allow: true, value: { rating: side.rating } };
    case "serious":
      return refuse("rating-serious");
    case "pending":
      return refuse("rating-pending");
    default:
      return refuse("rating-invalid");
  }
}

function listingOf(
  visibility: Decision<{ rating: "none" | "mild" }>,
  gate: GateResult | null,
): Decision<ListEntry> {
  if (!visibility.allow) return refuse(visibility.reason);
  if (gate === null) return refuse("malformed");
  if (gate.status === "cleared") {
    return gate.freeOn === undefined
      ? refuse("malformed")
      : { allow: true, value: { status: "cleared", freeOn: gate.freeOn } };
  }
  if (gate.status === "locked") {
    return hasKnownFreeOn(gate)
      ? { allow: true, value: { status: "arriving", freeOn: gate.freeOn } }
      : refuse("locked-no-date");
  }
  return refuse("malformed");
}

function failedSide(sideId: string, discId: string, date: CalendarDate, reason: RefusalReason): SideAssessment {
  return {
    sideId,
    discId,
    date,
    visibility: refuse(reason),
    gate: null,
    listing: refuse(reason),
  };
}

/** A structural check so that a made-up assessment can never open anything. */
function isAssessment(a: unknown): a is SideAssessment {
  if (typeof a !== "object" || a === null) return false;
  const x = a as Record<string, unknown>;
  if (typeof x.sideId !== "string" || typeof x.discId !== "string") return false;
  if (!isCalendarDate(x.date)) return false;
  for (const key of ["visibility", "listing"] as const) {
    const d = x[key];
    if (typeof d !== "object" || d === null) return false;
    const allow = (d as Record<string, unknown>).allow;
    if (allow !== true && allow !== false) return false;
  }
  if (x.gate !== null && (typeof x.gate !== "object" || x.gate === undefined)) return false;
  return true;
}

/** Visible and the gate says `cleared`. */
function visibleAndCleared(a: SideAssessment): { gate: GateResult; rating: "none" | "mild" } | RefusalReason {
  if (!a.visibility.allow) return a.visibility.reason;
  if (a.gate === null) return "malformed";
  if (a.gate.status !== "cleared") return "locked";
  return { gate: a.gate, rating: a.visibility.value.rating };
}

// ─── The Policy ──────────────────────────────────────────────────────────────

function assessDisc(disc: Decoded<StoredDisc>, date: CalendarDate): DiscAssessment {
  try {
    if (!isCalendarDate(date)) {
      return { discId: "", sides: [] };
    }
    if (!disc.ok) {
      const sides = (disc.sideIds ?? []).map((sideId) => failedSide(sideId, disc.id, date, "malformed"));
      return { discId: disc.id, sides };
    }
    const stored = disc.value;
    let gates: GateResult[];
    const request = toGateRequest(stored);
    if (request.kind === "disc") {
      const result = evaluateDisc(request.input, date);
      gates = [result.sideA, result.sideB];
    } else {
      gates = [evaluate(request.input, date)];
    }
    const sides = stored.sides.map((side, i): SideAssessment => {
      const gate = gates[i] ?? null;
      const visibility = visibilityOf(side);
      return {
        sideId: side.id,
        discId: stored.id,
        date,
        visibility,
        gate,
        listing: listingOf(visibility, gate),
      };
    });
    return { discId: stored.id, sides };
  } catch {
    return { discId: "", sides: [] };
  }
}

function decideRecordPage(a: SideAssessment): Decision<ListEntry> {
  try {
    if (!isAssessment(a)) return refuse("malformed");
    // Re-derive from the parts so that a hand-edited `listing` cannot open anything.
    return listingOf(a.visibility, a.gate);
  } catch {
    return refuse("malformed");
  }
}

function parseStemRequest(
  kind: unknown,
  format: unknown,
): Decision<{ kind: StemKind; format: StemFormat }> {
  try {
    const k = parseStemKind(kind);
    if (k === null) return refuse("bad-kind");
    if (format === undefined || format === null) {
      return { allow: true, value: { kind: k, format: "mp3" } };
    }
    const f = parseStemFormat(format);
    if (f === null) return refuse("bad-format");
    return { allow: true, value: { kind: k, format: f } };
  } catch {
    return refuse("malformed");
  }
}

function decideAudio(a: SideAssessment, stem: StemRow | null): Decision<StemRow> {
  try {
    if (!isAssessment(a)) return refuse("malformed");
    const base = visibleAndCleared(a);
    if (typeof base === "string") return refuse(base);
    if (stem === null || typeof stem !== "object") return refuse("stem-missing");
    if (stem.sideId !== a.sideId) return refuse("malformed");
    if (parseStemKind(stem.kind) === null) return refuse("bad-kind");
    if (parseStemFormat(stem.format) === null) return refuse("bad-format");
    if (stem.status === "withheld") return refuse("stem-withheld");
    if (stem.status !== "published") return refuse("malformed");
    if (stem.r2Key !== `${a.sideId}/${stem.kind}.${stem.format}`) return refuse("malformed");
    return { allow: true, value: stem };
  } catch {
    return refuse("malformed");
  }
}

function decideProvenance(
  a: SideAssessment,
): Decision<{ gate: GateResult; rating: "none" | "mild" }> {
  try {
    if (!isAssessment(a)) return refuse("malformed");
    const base = visibleAndCleared(a);
    if (typeof base === "string") return refuse(base);
    return { allow: true, value: base };
  } catch {
    return refuse("malformed");
  }
}

function nonEmpty(x: string | null): x is string {
  return typeof x === "string" && x.trim().length > 0;
}

function decidePublish(input: PublishInput): Decision<StemRow> {
  try {
    if (typeof input !== "object" || input === null) return refuse("malformed");
    const parsed = parseManifestFile(input.file);
    if (!parsed.allow) return refuse(parsed.reason);
    const file = parsed.value;

    const observed = input.observed;
    if (observed === null || observed === undefined) return refuse("unreadable-file");
    if (
      typeof observed !== "object" ||
      observed.sha256 !== file.sha256 ||
      observed.bytes !== file.bytes
    ) {
      return refuse("checksum-mismatch");
    }

    const a = input.assessment;
    if (a === null || a === undefined) return refuse("unknown");
    if (!isAssessment(a) || a.sideId !== file.side) return refuse("malformed");
    if (!a.visibility.allow) return refuse(a.visibility.reason);
    if (a.gate === null) return refuse("malformed");
    if (a.gate.status !== "cleared" && !hasKnownFreeOn(a.gate)) return refuse("locked-no-date");

    if (file.status === "published") {
      if (!nonEmpty(file.model)) return refuse("missing-model");
      if (!nonEmpty(file.version)) return refuse("missing-version");
    }

    return {
      allow: true,
      value: {
        sideId: file.side,
        kind: file.kind,
        format: file.format,
        r2Key: `${file.side}/${file.kind}.${file.format}`,
        bytes: file.bytes,
        sha256: file.sha256,
        durationSec: file.durationSec ?? null,
        kbps: file.kbps,
        sourceUrl: file.sourceUrl,
        model: file.model,
        modelVersion: file.version,
        settings: file.settings,
        quality: file.quality,
        status: file.status,
        ...(file.tempoMap !== undefined
          ? { tempoMapJson: JSON.stringify({ medianBpm: file.tempoMap.medianBpm, beats: file.tempoMap.beats }) }
          : {}),
        ...(file.musicalKey !== undefined ? { musicalKey: file.musicalKey } : {}),
        ...(file.loopPoints !== undefined ? { loopPointsJson: JSON.stringify(file.loopPoints) } : {}),
      },
    };
  } catch {
    return refuse("malformed");
  }
}

function decideQueue(a: SideAssessment, side: StoredSide, stems: StemRow[]): QueueDecision {
  try {
    if (!isAssessment(a) || typeof side !== "object" || side === null || !Array.isArray(stems)) {
      return { action: "skip" };
    }
    if (side.id !== a.sideId) return { action: "skip" };
    const base = visibleAndCleared(a);
    if (typeof base !== "string") {
      const hasSeparated = stems.some((s) => s.kind === "voice" || s.kind === "band");
      return hasSeparated ? { action: "skip" } : { action: "separate" };
    }
    if (side.withdrawn === false && side.vocal === true && side.rating === "pending") {
      return { action: "transcript" };
    }
    return { action: "skip" };
  } catch {
    return { action: "skip" };
  }
}

function decideUnlock(a: SideAssessment, stored: StoredResult | null): UnlockDecision {
  try {
    if (!isAssessment(a)) return { action: "skip", reason: "malformed" };
    if (a.gate === null) return { action: "skip", reason: "malformed" };
    if (stored !== null) {
      if (stored.status === "cleared") return { action: "skip" };
      if (isCalendarDate(stored.evaluatedOn) && sameDate(stored.evaluatedOn, a.date)) {
        return { action: "skip" };
      }
    }
    return { action: "update", result: a.gate, becameCleared: a.gate.status === "cleared" };
  } catch {
    return { action: "skip", reason: "malformed" };
  }
}

const policy: Policy = {
  assessDisc,
  decideRecordPage,
  parseStemRequest,
  decideAudio,
  decideProvenance,
  decidePublish,
  decideQueue,
  decideUnlock,
};

export default policy;
export { assessDisc, decideRecordPage, parseStemRequest, decideAudio, decideProvenance, decidePublish, decideQueue, decideUnlock };
