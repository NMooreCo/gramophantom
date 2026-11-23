// The export controller. It lives at module level, not in the sheet, so an export that has started
// keeps running when the sheet closes and the sheet can show its progress when it opens again.
// The sheet reads it with useSyncExternalStore; everything impure can be injected for tests.

import { api } from "../api/index.js";
import { say } from "../components/Announcer.js";
import { retryFile, runExport, save as saveFile } from "../screens/ExportSheet/runExport.js";
import type { ExportDeps, ExportRecord } from "../screens/ExportSheet/runExport.js";
import { exportReducer, fileCount, initialExportState } from "./exportSheet.js";
import type { ExportAction, ExportState, StemChoice } from "./exportSheet.js";
import { ribbonLabel } from "./seance.js";

/** What the sheet shows for one record: the export state and each file's progress. */
export interface RunView {
  state: ExportState;
  /** Fraction 0 to 1 per file id; null while a working file's size is unknown. */
  progress: Readonly<Record<string, number | null>>;
}

/** The parts of an export that touch the network, the disk and the live region. */
export interface RunIo {
  fetchProvenance: ExportDeps["fetchProvenance"];
  fetchStem: ExportDeps["fetchStem"];
  save: ExportDeps["save"];
  announce: (message: string) => void;
}

const defaultIo: RunIo = {
  fetchProvenance: (id) => api.provenance(id),
  fetchStem: (url, progress) => api.file(url, undefined, progress),
  save: saveFile,
  announce: say,
};

/** The longest a progress change waits before listeners hear of it (at least once per second). */
export const PROGRESS_NOTIFY_MS = 250;

const EMPTY: RunView = { state: initialExportState, progress: {} };
const views = new Map<string, RunView>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  for (const l of listeners) l();
}

function notifySoon(): void {
  if (timer !== null) return;
  timer = setTimeout(notify, PROGRESS_NOTIFY_MS);
}

export function subscribeRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A stable snapshot for one record. The same object comes back until something changes. */
export function getRunView(recordId: string): RunView {
  return views.get(recordId) ?? EMPTY;
}

function setView(recordId: string, view: RunView, soon = false): void {
  views.set(recordId, view);
  if (soon) notifySoon();
  else notify();
}

function fileName(id: string): string {
  return id === "provenance" ? "Provenance file" : (ribbonLabel(id) ?? id);
}

/** Applies a reducer action to a record's state and says so when a file finishes or fails. */
export function dispatchRun(recordId: string, action: ExportAction, announce: (m: string) => void = say): void {
  const before = getRunView(recordId);
  const state = exportReducer(before.state, action);
  if (state === before.state) return;
  let progress = before.progress;
  if (action.type === "fileStarted") progress = { ...progress, [action.id]: null };
  else if (action.type === "fileDone") progress = { ...progress, [action.id]: 1 };
  else if (action.type === "refused") progress = {};
  setView(recordId, { state, progress });

  if (action.type === "fileDone") {
    const { done, total } = fileCount(state.files);
    announce(`${fileName(action.id)} saved. ${done} of ${total} files done.`);
  } else if (action.type === "fileFailed") {
    announce(`${fileName(action.id)} ${action.retry ? "could not be saved" : "is not available"}.`);
  }
}

function reportProgress(recordId: string, fileId: string, fraction: number | null): void {
  const view = getRunView(recordId);
  if (view.progress[fileId] === fraction) return;
  setView(recordId, { state: view.state, progress: { ...view.progress, [fileId]: fraction } }, true);
}

function depsFor(record: ExportRecord, offered: readonly StemChoice[], io: RunIo): ExportDeps {
  const id = record.id;
  return {
    record,
    choices: offered.filter((c) => getRunView(id).state.selected.includes(c.kind)),
    getState: () => getRunView(id).state,
    dispatch: (action) => dispatchRun(id, action, io.announce),
    fetchProvenance: io.fetchProvenance,
    fetchStem: io.fetchStem,
    save: io.save,
    onProgress: (fileId, fraction) => reportProgress(id, fileId, fraction),
  };
}

/**
 * Starts the export for a record whose US-use confirmation is showing: confirms it and runs the
 * downloads. The returned promise settles when every file has; nothing waits on it.
 */
export function startRun(record: ExportRecord, offered: readonly StemChoice[], io: RunIo = defaultIo): Promise<void> {
  if (getRunView(record.id).state.phase !== "confirming") return Promise.resolve();
  dispatchRun(record.id, { type: "confirm" }, io.announce);
  return runExport(depsFor(record, offered, io));
}

/** Retries one failed file of a record's export. */
export function retryRun(
  record: ExportRecord,
  offered: readonly StemChoice[],
  fileId: string,
  io: RunIo = defaultIo,
): Promise<void> {
  return retryFile(depsFor(record, offered, io), fileId);
}

/** True while any file of the record's export is still waiting or being saved. */
export function isRunning(recordId: string): boolean {
  return getRunView(recordId).state.phase === "running";
}

/** Forgets a record's export unless it is still running. A refused or empty export starts afresh. */
export function resetRun(recordId: string): void {
  if (isRunning(recordId) || !views.has(recordId)) return;
  views.delete(recordId);
  notify();
}

/** Test hook: drops every record's export. */
export function clearRuns(): void {
  views.clear();
  notify();
}
