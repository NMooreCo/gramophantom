// Delivers a bounce: the Provenance_File is fetched first, and nothing ships unless it arrives.
// Everything impure is injected. The 404 rule and the refusal text are the Export_Sheet's own.

import { ApiError } from "../../api/client.js";
import { exportFileName } from "../../lib/fileName.js";
import { NOT_ON_TABLE } from "../ExportSheet/runExport.js";
import { bounceFileName } from "./bounceFileName.js";
import type { BounceTarget } from "./bounceFileName.js";

export interface BounceDeliverRecord {
  id: string;
  artist: string;
  title: string;
  year: number | string;
}

export interface BounceDeliverDeps {
  record: BounceDeliverRecord;
  target: BounceTarget;
  wav: Blob;
  fetchProvenance: (id: string) => Promise<string>;
  save: (fileName: string, data: Blob) => void | Promise<void>;
}

export type BounceOutcome = { kind: "done" } | { kind: "refused"; message: string } | { kind: "failed" };

// Same rule as runExport's is404 (that one is not exported, so it is repeated here).
function is404(e: unknown): boolean {
  return e instanceof ApiError ? e.status === 404 : (e as { status?: unknown } | null)?.status === 404;
}

/** Provenance first; then the WAV; then the provenance text. A refusal or failure ships nothing. */
export async function bounceDeliver(deps: BounceDeliverDeps): Promise<BounceOutcome> {
  const { record } = deps;
  let text: string;
  try {
    text = await deps.fetchProvenance(record.id);
  } catch (e) {
    return is404(e) ? { kind: "refused", message: NOT_ON_TABLE } : { kind: "failed" };
  }
  const provenance = new Blob([text], { type: "text/plain;charset=utf-8" });
  const provenanceName = exportFileName(
    { artist: record.artist, title: record.title, year: String(record.year), kind: "provenance" },
    ".txt",
  );
  try {
    await deps.save(bounceFileName(record, deps.target), deps.wav);
    await deps.save(provenanceName, provenance);
  } catch {
    return { kind: "failed" };
  }
  return { kind: "done" };
}
