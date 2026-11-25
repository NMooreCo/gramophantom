import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, SyntheticEvent } from "react";
import type { LibraryEntry } from "../../audio/patchLibrary.js";
import type { ProjectFile } from "../../audio/projectSchema.js";
import { exportProjectFile, importProjectFile } from "../../lib/projectFile.js";
import type { ProjectImportResult } from "../../lib/projectFile.js";
import "./projectfilebar.css";

// Export and import of the Project file (Requirements 12.3, 12.9, 12.10, 12.12, 14.6).
// Downloading and reading are injected; the default save is a Blob and an anchor.

export type AcceptedImport = Extract<ProjectImportResult, { ok: true }>;

export const SAVE_FAILED_NOTE = "Couldn't save in this browser. Export project still works.";
export const EXPORT_FAILED = "The project could not be saved to a file.";
export const READ_FAILED = "That file could not be read.";
export const IMPORT_DONE = "Project imported.";
export const IMPORT_CANCELLED = "Import cancelled. Your song is unchanged.";

export function saveTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function readTextFile(file: File): Promise<string> {
  return file.text();
}

export interface ProjectFileBarProps {
  project: ProjectFile;
  projectName: string;
  openRecordId: string;
  /** True when the open Project has content, so an import needs confirmation. */
  hasContent: boolean;
  userEntries: readonly LibraryEntry[];
  /** True after an autosave failed. */
  saveFailed: boolean;
  /** Called only after confirmation, or at once when none is needed. */
  onImport: (result: AcceptedImport) => void;
  announce: (text: string) => void;
  saveText?: (fileName: string, text: string) => void;
  readFile?: (file: File) => Promise<string>;
}

export function ProjectFileBar({
  project,
  projectName,
  openRecordId,
  hasContent,
  userEntries,
  saveFailed,
  onImport,
  announce,
  saveText = saveTextFile,
  readFile = readTextFile,
}: ProjectFileBarProps) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<AcceptedImport | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const importBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const inputId = useId();
  const titleId = useId();
  const noteId = useId();

  const say = (text: string) => {
    setStatus(text);
    announce(text);
  };

  const doExport = () => {
    try {
      const out = exportProjectFile(project, projectName);
      saveText(out.fileName, out.text);
      say(`Saved ${out.fileName}.`);
    } catch {
      say(EXPORT_FAILED);
    }
  };

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    let text: string;
    try {
      text = await readFile(file);
    } catch {
      say(READ_FAILED);
      return;
    }
    const result = importProjectFile(text, openRecordId, hasContent, userEntries);
    if (!result.ok) {
      say(result.message);
      return;
    }
    if (result.needsConfirmation) {
      setPending(result);
      return;
    }
    onImport(result);
    say(IMPORT_DONE);
  };

  // Open the confirmation as a modal and move focus into it; give focus back when it closes.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!pending || !dialog) return;
    if (!dialog.open && typeof dialog.showModal === "function") dialog.showModal();
    keepRef.current?.focus();
  }, [pending]);

  const close = () => {
    setPending(null);
    importBtnRef.current?.focus();
  };

  const replace = () => {
    const result = pending;
    close();
    if (!result) return;
    onImport(result);
    say(IMPORT_DONE);
  };

  const keep = () => {
    close();
    say(IMPORT_CANCELLED);
  };

  const onCancelEvent = (e: SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    keep();
  };

  const isStatic = typeof document === "undefined";

  return (
    <div className="project-file-bar" role="group" aria-label="Project file">
      <button type="button" className="project-file-bar__button" onClick={doExport}>
        Export project
      </button>
      <button
        ref={importBtnRef}
        type="button"
        className="project-file-bar__button"
        onClick={() => inputRef.current?.click()}
      >
        Import project
      </button>
      <label htmlFor={inputId} className="project-file-bar__hidden">
        Project file to import
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".json,application/json"
        className="project-file-bar__hidden"
        tabIndex={-1}
        onChange={onPick}
      />
      {saveFailed ? (
        <p className="project-file-bar__note project-file-bar__note--warn">{SAVE_FAILED_NOTE}</p>
      ) : null}
      <p role="status" className="project-file-bar__note">
        {status}
      </p>
      {pending ? (
        <dialog
          ref={dialogRef}
          className="project-file-bar__dialog"
          role="dialog"
          aria-labelledby={titleId}
          aria-describedby={noteId}
          open={isStatic ? true : undefined}
          onCancel={onCancelEvent}
        >
          <div className="project-file-bar__dialog-body">
            <h2 id={titleId} className="project-file-bar__title">
              Replace your song?
            </h2>
            <p id={noteId} className="project-file-bar__note">
              Importing replaces the song you have open. Your Patch library keeps every Patch it already has.
            </p>
            <div className="project-file-bar__actions">
              <button ref={keepRef} type="button" className="project-file-bar__button" onClick={keep}>
                Keep my song
              </button>
              <button type="button" className="project-file-bar__button project-file-bar__button--primary" onClick={replace}>
                Replace
              </button>
            </div>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
