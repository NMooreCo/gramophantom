// The Patch_Browser: every Patch of the library, grouped by engine, with Audition, Rename, Duplicate
// and Delete on each row (Requirement 20.11 to 20.13, 20.15, 20.16). It uses the pure functions of
// patchLibrary.ts and the Requirement 7 warnings. Names are rendered as text, never as markup.
// A labelled modal dialog: focus moves in on open; the caller returns it to "Patch browser" on close.

import { useEffect, useId, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import {
  deletePatch,
  duplicatePatch,
  libraryOf,
  renamePatch,
  usageOf,
} from "../../audio/patchLibrary.js";
import type { LibraryEntry, SaveResult, UsageScene } from "../../audio/patchLibrary.js";
import { PATCH_NAME_MAX } from "../../audio/patchSchema.js";
import { ENGINE_NAMES } from "../../audio/mutatePatch.js";
import type { Patch } from "../../audio/patchSchema.js";
import type { EngineKind } from "../../audio/synthParams/types.js";
import { ENGINE_GLOW_TOKEN } from "../../lib/trackGlow.js";
import "./patchbrowser.css";

export type AuditionOutcome = { ok: true } | { ok: false; message: string };

export interface PatchBrowserProps {
  userEntries: readonly LibraryEntry[];
  /** The id of the Patch the selected Synth_Part uses. */
  currentId: string;
  scenes: ReadonlyArray<UsageScene | null>;
  onLibraryChange: (userEntries: LibraryEntry[], selectId: string) => void;
  /** Plays the audition phrase on a Patch. Called from the press; it creates audio only then. */
  onAudition: (patch: Patch) => AuditionOutcome;
  /** Stops an audition that is playing. */
  onStopAudition: () => void;
  onClose: () => void;
  announce: (message: string) => void;
}

type Pending = { kind: "rename"; id: string } | { kind: "delete"; id: string } | null;

const ENGINE_ORDER = Object.keys(ENGINE_NAMES) as EngineKind[];

export function PatchBrowser({
  userEntries,
  currentId,
  scenes,
  onLibraryChange,
  onAudition,
  onStopAudition,
  onClose,
  announce,
}: PatchBrowserProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const [pending, setPending] = useState<Pending>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open && typeof dialog.showModal === "function") dialog.showModal();
    closeRef.current?.focus();
    return () => onStopAudition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const say = (text: string): void => {
    setMessage(text);
    announce(text);
  };

  const library = libraryOf(userEntries);

  const change = (entries: LibraryEntry[], selectId: string): void => {
    const exists = libraryOf(entries).some((e) => e.id === selectId);
    onLibraryChange(entries, exists ? selectId : (libraryOf(entries)[0]?.id ?? ""));
  };

  // Close the modal first: while it is open the rest of the page is inert, so the caller could not
  // return focus to "Patch browser".
  const close = (): void => {
    const dialog = dialogRef.current;
    if (dialog && dialog.open && typeof dialog.close === "function") dialog.close();
    onClose();
  };

  const onCancelEvent = (e: SyntheticEvent<HTMLDialogElement>): void => {
    e.preventDefault();
    close();
  };

  const audition = (entry: LibraryEntry): void => {
    const outcome = onAudition(entry.patch);
    if (outcome.ok) say(`Auditioning ${entry.patch.name}.`);
    else say(outcome.message);
  };

  const duplicate = (entry: LibraryEntry): void => {
    const result: SaveResult | null = duplicatePatch(userEntries, entry.id);
    if (result === null || !result.ok) {
      say("That patch could not be duplicated.");
      return;
    }
    change(result.entries, currentId);
    const copy = result.entries.find((e) => e.id === result.id);
    say(`Duplicated ${entry.patch.name} as ${copy?.patch.name ?? "a copy"}.`);
  };

  const startRename = (entry: LibraryEntry): void => {
    setPending({ kind: "rename", id: entry.id });
    setDraft(entry.patch.name);
    setMessage("");
  };

  const confirmRename = (entry: LibraryEntry): void => {
    const result = renamePatch(userEntries, entry.id, draft);
    if (result.ok) {
      setPending(null);
      change(result.entries, currentId);
      say(`Renamed ${entry.patch.name} to ${draft}.`);
      return;
    }
    if (result.reason === "bad-name") {
      say(`Give the patch a name of 1 to ${PATCH_NAME_MAX} characters.`);
    } else if (result.reason === "clash") {
      say(`Another ${ENGINE_NAMES[entry.patch.engine]} patch is already called ${draft}. Choose another name.`);
    } else {
      say("That patch cannot be renamed.");
    }
  };

  const startDelete = (entry: LibraryEntry): void => {
    const used = usageOf(entry.id, scenes);
    if (used.length > 0) {
      setPending({ kind: "delete", id: entry.id });
      say(`${entry.patch.name} is used in ${used.map((u) => u.name).join(", ")}. Delete it anyway?`);
      return;
    }
    doDelete(entry);
  };

  const doDelete = (entry: LibraryEntry): void => {
    const result = deletePatch(userEntries, entry.id);
    if (!result.ok) {
      say("That patch cannot be deleted.");
      return;
    }
    setPending(null);
    change(result.entries, currentId);
    say(`Deleted ${entry.patch.name}.`);
  };

  const cancel = (): void => {
    setPending(null);
    say("Nothing changed.");
  };

  const isStatic = typeof document === "undefined";

  return (
    <dialog
      ref={dialogRef}
      className="pbr"
      role="dialog"
      aria-labelledby={titleId}
      open={isStatic ? true : undefined}
      onCancel={onCancelEvent}
    >
      <div className="pbr-body">
        <h2 id={titleId} className="pbr-title">
          Patch browser
        </h2>
        {ENGINE_ORDER.map((engine) => {
          const rows = library.filter((e) => e.patch.engine === engine);
          if (rows.length === 0) return null;
          return (
            <section key={engine} className="pbr-group" aria-label={ENGINE_NAMES[engine]}>
              <h3 className="pbr-heading">{ENGINE_NAMES[engine]}</h3>
              <ul className="pbr-list">
                {rows.map((entry) => {
                  const name = entry.patch.name;
                  const used = usageOf(entry.id, scenes);
                  return (
                    <li
                      key={entry.id}
                      className="pbr-row"
                      data-factory={entry.factory}
                      data-current={entry.id === currentId ? "true" : undefined}
                      style={{ ["--pbr-accent" as string]: `var(--${ENGINE_GLOW_TOKEN[entry.patch.engine] ?? "line-strong"})` }}
                    >
                      <div className="pbr-line">
                        <span className="pbr-dot" aria-hidden="true" />
                        <button
                          type="button"
                          className="pbr-name"
                          aria-pressed={entry.id === currentId}
                          onClick={() => {
                            // the-program R24.5: pressing the name selects the Patch for the part and closes.
                            onLibraryChange([...userEntries], entry.id);
                            announce(`Selected ${name}`);
                            close();
                          }}
                        >
                          {name}
                        </button>
                      </div>
                      <div className="pbr-tags">
                        <span className="pbr-marker">{entry.factory ? "Factory" : "Yours"}</span>
                        <span className="pbr-engine">{ENGINE_NAMES[entry.patch.engine]}</span>
                        {used.length > 0 ? <span className="pbr-marker">In use</span> : null}
                      </div>
                      <div className="pbr-actions">
                        <button type="button" className="pbr-btn" aria-label={`Audition ${name}`} onClick={() => audition(entry)}>
                          Audition
                        </button>
                        {entry.factory ? null : (
                          <button type="button" className="pbr-btn" aria-label={`Rename ${name}`} onClick={() => startRename(entry)}>
                            Rename
                          </button>
                        )}
                        <button type="button" className="pbr-btn" aria-label={`Duplicate ${name}`} onClick={() => duplicate(entry)}>
                          Duplicate
                        </button>
                        {entry.factory ? null : (
                          <button type="button" className="pbr-btn" aria-label={`Delete ${name}`} onClick={() => startDelete(entry)}>
                            Delete
                          </button>
                        )}
                      </div>
                      {pending?.kind === "rename" && pending.id === entry.id ? (
                        <div className="pbr-ask" role="group" aria-label={`Rename ${name}`}>
                          <label className="pbr-field">
                            <span className="pbr-label">New name</span>
                            <input
                              className="pbr-input"
                              type="text"
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  confirmRename(entry);
                                }
                              }}
                            />
                          </label>
                          <div className="pbr-actions">
                            <button type="button" className="pbr-btn" onClick={() => confirmRename(entry)}>
                              Rename to this
                            </button>
                            <button type="button" className="pbr-btn" onClick={cancel}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {pending?.kind === "delete" && pending.id === entry.id ? (
                        <div className="pbr-ask" role="group" aria-label={`Delete ${name}?`}>
                          <p className="pbr-note">
                            {name} is used in{" "}
                            {used.map((u, i) => (
                              <span key={u.index}>
                                {i > 0 ? ", " : ""}
                                {u.name}
                              </span>
                            ))}
                            . Delete it anyway?
                          </p>
                          <div className="pbr-actions">
                            <button type="button" className="pbr-btn" onClick={() => doDelete(entry)}>
                              Delete anyway
                            </button>
                            <button type="button" className="pbr-btn" onClick={cancel}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        <p className="pbr-status" role="status">
          {message}
        </p>
        <div className="pbr-footer">
          <button ref={closeRef} type="button" className="pbr-btn" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
