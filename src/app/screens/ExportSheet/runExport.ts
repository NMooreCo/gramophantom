// Runs one export visit: provenance first, then each chosen Stem one at a time.
// Everything impure is injected so tests can fake it. State lives in exportReducer; this only dispatches.

import { ApiError } from "../../api/client.js";
import type { ExportAction, ExportState, StemChoice } from "../../lib/exportSheet.js";
import { exportFileName } from "../../lib/fileName.js";

export const NOT_ON_TABLE = "That record is not on the table.";

export interface ExportRecord {
  id: string;
  artist: string;
  title: string;
  year: number | string;
}

export interface ExportDeps {
  record: ExportRecord;
  /** The chosen Stems, in delivery order. */
  choices: readonly StemChoice[];
  getState: () => ExportState;
  dispatch: (action: ExportAction) => void;
  fetchProvenance: (id: string) => Promise<string>;
  /** Fetches a Stem; calls `progress` with a fraction 0 to 1, or null when the size is unknown. */
  fetchStem: (url: string, progress?: (fraction: number | null) => void) => Promise<Blob>;
  /** Called as a file's bytes arrive. Optional: without it nothing is reported. */
  onProgress?: (fileId: string, fraction: number | null) => void;
  save: (fileName: string, data: Blob) => void | Promise<void>;
}

export type FileOutcome = "done" | "failed" | "refused";

function is404(e: unknown): boolean {
  return e instanceof ApiError ? e.status === 404 : (e as { status?: unknown } | null)?.status === 404;
}

function nameFor(rec: ExportRecord, kind: string, ext: ".wav" | ".txt"): string {
  return exportFileName({ artist: rec.artist, title: rec.title, year: String(rec.year), kind }, ext);
}

async function deliverProvenance(deps: ExportDeps): Promise<FileOutcome> {
  const { dispatch, record } = deps;
  dispatch({ type: "fileStarted", id: "provenance" });
  try {
    const text = await deps.fetchProvenance(record.id);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    await deps.save(nameFor(record, "provenance", ".txt"), blob);
  } catch (e) {
    if (is404(e)) {
      dispatch({ type: "refused" });
      return "refused";
    }
    dispatch({ type: "fileFailed", id: "provenance", retry: true });
    return "failed";
  }
  dispatch({ type: "fileDone", id: "provenance" });
  return "done";
}

async function deliverStem(deps: ExportDeps, choice: StemChoice): Promise<FileOutcome> {
  const { dispatch, record } = deps;
  dispatch({ type: "fileStarted", id: choice.kind });
  try {
    const blob = await deps.fetchStem(choice.url, (fraction) => deps.onProgress?.(choice.kind, fraction));
    await deps.save(nameFor(record, choice.kind, ".wav"), blob);
  } catch (e) {
    dispatch({ type: "fileFailed", id: choice.kind, retry: !is404(e) });
    return "failed";
  }
  dispatch({ type: "fileDone", id: choice.kind });
  return "done";
}

/** Stems still waiting their turn, in delivery order. */
function queuedStems(deps: ExportDeps): StemChoice[] {
  const { files } = deps.getState();
  return deps.choices.filter((c) => files[c.kind]?.state === "queued");
}

async function runStems(deps: ExportDeps): Promise<void> {
  for (const choice of queuedStems(deps)) await deliverStem(deps, choice);
}

/** Starts a confirmed export. Does nothing, and requests nothing, until the state is confirmed. */
export async function runExport(deps: ExportDeps): Promise<void> {
  const state = deps.getState();
  if (!state.confirmed || state.phase !== "running") return;
  const outcome = await deliverProvenance(deps);
  if (outcome !== "done") return; // refused: nothing else ships; failed: retry resumes the queue
  await runStems(deps);
}

/** Retries one failed file. A provenance retry also carries on with Stems still queued behind it. */
export async function retryFile(deps: ExportDeps, id: string): Promise<void> {
  const before = deps.getState();
  const file = before.files[id];
  if (!before.confirmed || !file || file.state !== "failed" || !file.retry) return;
  deps.dispatch({ type: "retry", id });
  if (id === "provenance") {
    if ((await deliverProvenance(deps)) === "done") await runStems(deps);
    return;
  }
  const choice = deps.choices.find((c) => c.kind === id);
  if (choice) await deliverStem(deps, choice);
}

/** Saves a Blob through an object URL and a temporary <a download>, then revokes the URL. */
export function save(fileName: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    try {
      a.click();
    } finally {
      a.remove();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
