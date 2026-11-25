// The Patch bar: name, Save patch, Duplicate, Delete and the Factory_Preset marker
// (Requirements 7.1, 7.3, 7.4, 7.5, 7.11). Presentational: the library lives with the caller.
// A name clash or a delete of a used Patch asks inline; nothing changes until the user confirms.

import { useEffect, useId, useState } from "react";
import {
  deletePatch,
  duplicatePatch,
  editFactory,
  libraryOf,
  savePatch,
  usageOf,
} from "../../audio/patchLibrary.js";
import type { LibraryEntry, SaveResult, UsageScene } from "../../audio/patchLibrary.js";
import { PATCH_NAME_MAX } from "../../audio/patchSchema.js";
import "./patchbar.css";

export interface PatchBarProps {
  entry: LibraryEntry;
  userEntries: readonly LibraryEntry[];
  scenes: ReadonlyArray<UsageScene | null>;
  onLibraryChange: (userEntries: LibraryEntry[], selectId: string) => void;
  announce: (message: string) => void;
}

type Asking = { kind: "replace"; existingId: string } | { kind: "delete" } | null;

function nameLength(name: string): number {
  return Array.from(name).length;
}

export function PatchBar({ entry, userEntries, scenes, onLibraryChange, announce }: PatchBarProps) {
  const [name, setName] = useState(entry.patch.name);
  const [asking, setAsking] = useState<Asking>(null);
  const [message, setMessage] = useState("");
  const nameId = useId();
  const noteId = useId();

  // A different Patch selected: start from its name and drop any open question.
  useEffect(() => {
    setName(entry.patch.name);
    setAsking(null);
    setMessage("");
  }, [entry.id, entry.patch.name]);

  const length = nameLength(name);
  const tooLong = length > PATCH_NAME_MAX;
  const empty = name.trim().length === 0;
  const nameProblem = tooLong
    ? `A patch name can be at most ${PATCH_NAME_MAX} characters. This one has ${length}.`
    : empty
      ? "Give the patch a name of 1 to 32 characters."
      : "";

  const say = (text: string): void => {
    setMessage(text);
    announce(text);
  };

  const finish = (result: SaveResult | null, done: string): void => {
    if (result === null) {
      say("That patch could not be saved.");
      return;
    }
    if (result.ok) {
      setAsking(null);
      say(done);
      onLibraryChange(result.entries, result.id);
      return;
    }
    if (result.reason === "preset-name") {
      setAsking(null);
      say(`"${name}" is the name of a factory preset. Choose another name.`);
      return;
    }
    setAsking({ kind: "replace", existingId: result.existingId });
    announce(`Replace ${name}?`);
  };

  const onSave = (): void => {
    if (nameProblem !== "") {
      say(nameProblem);
      return;
    }
    const edited = { ...entry.patch, params: { ...entry.patch.params }, name };
    if (entry.factory) {
      finish(editFactory(userEntries, entry.id, edited), `Saved ${name} as a new patch.`);
    } else {
      let result = savePatch(userEntries, edited);
      // Saving a patch under its own unchanged name is not a clash with another patch.
      if (!result.ok && result.reason === "clash" && result.existingId === entry.id) {
        result = savePatch(userEntries, edited, true);
      }
      finish(result, `Saved ${name}.`);
    }
  };

  const onReplace = (): void => {
    if (asking === null || asking.kind !== "replace") return;
    const edited = { ...entry.patch, params: { ...entry.patch.params }, name };
    const result = savePatch(userEntries, edited, true);
    finish(result, `Replaced ${name}.`);
  };

  const onDuplicate = (): void => {
    finish(duplicatePatch(userEntries, entry.id), `Duplicated ${entry.patch.name}.`);
  };

  const used = usageOf(entry.id, scenes);

  const onDelete = (): void => {
    if (entry.factory) return;
    if (used.length > 0) {
      setAsking({ kind: "delete" });
      announce(`${entry.patch.name} is used in ${used.map((u) => u.name).join(", ")}. Delete it anyway?`);
      return;
    }
    doDelete();
  };

  const doDelete = (): void => {
    const result = deletePatch(userEntries, entry.id);
    if (!result.ok) {
      say("That patch cannot be deleted.");
      return;
    }
    setAsking(null);
    say(`Deleted ${entry.patch.name}.`);
    onLibraryChange(result.entries, libraryOf(result.entries)[0]?.id ?? "");
  };

  const cancel = (): void => {
    setAsking(null);
    say("Nothing changed.");
  };

  return (
    <div className="pb" role="group" aria-label="Patch">
      <div className="pb-row">
        <label className="pb-field" htmlFor={nameId}>
          <span className="pb-label">Patch name</span>
          <input
            id={nameId}
            className="pb-input"
            type="text"
            value={name}
            aria-invalid={nameProblem !== ""}
            aria-describedby={nameProblem !== "" ? noteId : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setAsking(null);
              setMessage("");
            }}
          />
        </label>
        <span className="pb-marker" data-factory={entry.factory}>
          {entry.factory ? "Factory preset" : "Your patch"}
        </span>
      </div>

      <div className="pb-row">
        <button type="button" className="pb-btn" onClick={onSave} disabled={nameProblem !== ""}>
          Save patch
        </button>
        <button type="button" className="pb-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button
          type="button"
          className="pb-btn"
          onClick={onDelete}
          disabled={entry.factory}
          aria-describedby={entry.factory ? `${noteId}-factory` : undefined}
        >
          Delete
        </button>
      </div>

      {entry.factory ? (
        <p className="pb-note" id={`${noteId}-factory`}>
          Factory presets cannot be deleted. Saving an edit makes a new patch of your own.
        </p>
      ) : null}

      {nameProblem !== "" ? (
        <p className="pb-note pb-warn" id={noteId}>
          {nameProblem}
        </p>
      ) : null}

      {asking?.kind === "replace" ? (
        <div className="pb-ask" role="group" aria-label={`Replace ${name}?`}>
          <p className="pb-note">Replace {name}? A patch with that name already exists.</p>
          <div className="pb-row">
            <button type="button" className="pb-btn" onClick={onReplace}>
              Replace
            </button>
            <button type="button" className="pb-btn" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {asking?.kind === "delete" ? (
        <div className="pb-ask" role="group" aria-label={`Delete ${entry.patch.name}?`}>
          <p className="pb-note">
            {entry.patch.name} is used in{" "}
            {used.map((u, i) => (
              <span key={u.index}>
                {i > 0 ? ", " : ""}
                {u.name}
              </span>
            ))}
            . Delete it anyway?
          </p>
          <div className="pb-row">
            <button type="button" className="pb-btn" onClick={doDelete}>
              Delete anyway
            </button>
            <button type="button" className="pb-btn" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <p className="pb-status" role="status">
        {message}
      </p>
    </div>
  );
}
