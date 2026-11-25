// The Patch bar: name, Save patch, Duplicate, Delete and the Factory_Preset marker
// (Requirements 7.1, 7.3, 7.4, 7.5, 7.11). Presentational: the library lives with the caller.
// A name clash or a delete of a used Patch asks inline; nothing changes until the user confirms.

import { useEffect, useId, useRef, useState } from "react";
import {
  deletePatch,
  duplicatePatch,
  editFactory,
  libraryOf,
  mergeImported,
  savePatch,
  usageOf,
} from "../../audio/patchLibrary.js";
import type { LibraryEntry, SaveResult, UsageScene } from "../../audio/patchLibrary.js";
import { PATCH_NAME_MAX, exportPatchFile, validatePatchFile } from "../../audio/patchSchema.js";
import type { Patch, PatchFileRefusal } from "../../audio/patchSchema.js";
import { mutatePatch, versionName } from "../../audio/mutatePatch.js";
import type { MutationAmount } from "../../audio/mutatePatch.js";
import { hashSeed } from "../../audio/prng.js";
import { downloadJson } from "../../lib/downloadJson.js";
import { PatchBrowser } from "./PatchBrowser.js";
import type { AuditionOutcome } from "./PatchBrowser.js";
import "./patchbar.css";

const AMOUNTS: ReadonlyArray<{ value: MutationAmount; label: string }> = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "wild", label: "Wild" },
];

export const PATCH_FILE_NAME = "gramophantom-patches.json";

/** Plain-words refusals for a patch file (Requirement 7.9). */
export const PATCH_IMPORT_REFUSALS: Record<PatchFileRefusal | "unreadable", string> = {
  "not-json": "That file is not a patch file. It is not JSON. Nothing was added.",
  "not-object": "That file is not a patch file. It does not hold a patch list. Nothing was added.",
  "wrong-format": "That file is not a Gramophantom patch file. Nothing was added.",
  "bad-schema-version": "That patch file is from a different version this app cannot read. Nothing was added.",
  "too-large": "That file is over 1 MB, which is too big for a patch file. Nothing was added.",
  "bad-patch": "That file holds a patch with a bad name or a setting out of range, so none were added.",
  unreadable: "That file could not be read. Nothing was added.",
};

export interface PatchBarProps {
  entry: LibraryEntry;
  userEntries: readonly LibraryEntry[];
  scenes: ReadonlyArray<UsageScene | null>;
  onLibraryChange: (userEntries: LibraryEntry[], selectId: string) => void;
  announce: (message: string) => void;
  /** Saves the patch file; defaults to a browser download. */
  download?: (fileName: string, value: unknown) => void;
  /** Reads a chosen file's text; defaults to File.text(). */
  readFile?: (file: File) => Promise<string>;
  /** Puts new settings on the Synth_Part, the way the setting controls do. Offers "Mutate" when given. */
  onMutate?: (params: Record<string, number>) => void;
  /** Plays the audition phrase. Offers "Patch browser" when given. */
  onAudition?: (patch: Patch) => AuditionOutcome;
  onStopAudition?: () => void;
}

type Asking = { kind: "replace"; existingId: string } | { kind: "delete" } | null;

function nameLength(name: string): number {
  return Array.from(name).length;
}

export function PatchBar({
  entry,
  userEntries,
  scenes,
  onLibraryChange,
  announce,
  download = (fileName, value) => downloadJson(fileName, value),
  readFile = (file) => file.text(),
  onMutate,
  onAudition,
  onStopAudition = () => undefined,
}: PatchBarProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const browserBtnRef = useRef<HTMLButtonElement>(null);
  const seedRef = useRef<number | null>(null);
  const [amount, setAmount] = useState<MutationAmount>("small");
  const [browsing, setBrowsing] = useState(false);
  const amountName = useId();
  const fileId = useId();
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

  // The Seed is a counter: it starts from the Patch's name and engine and counts up.
  const onMutateClick = (): void => {
    if (onMutate === undefined) return;
    const seed = seedRef.current ?? hashSeed(entry.patch.name, entry.patch.engine);
    seedRef.current = (seed + 1) >>> 0;
    onMutate(mutatePatch(entry.patch, seed, amount).params);
    say(`Mutated, ${amount}`);
  };

  const onSaveVersion = (): void => {
    const existing = libraryOf(userEntries)
      .filter((e) => e.patch.engine === entry.patch.engine)
      .map((e) => e.patch.name);
    const versionLabel = versionName(entry.patch.engine, entry.patch.name, existing);
    const version: Patch = { ...entry.patch, params: { ...entry.patch.params }, name: versionLabel };
    const result = savePatch(userEntries, version);
    if (!result.ok) {
      say("That patch could not be saved.");
      return;
    }
    setAsking(null);
    say(`Saved ${versionLabel}`);
    onLibraryChange(result.entries, result.id);
  };

  const closeBrowser = (): void => {
    onStopAudition();
    setBrowsing(false);
    browserBtnRef.current?.focus();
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

  const onExport = (): void => {
    const patches = userEntries.filter((e) => !e.factory).map((e) => e.patch);
    try {
      download(PATCH_FILE_NAME, exportPatchFile(patches));
    } catch {
      say("The patch file could not be saved.");
      return;
    }
    say(
      patches.length === 0
        ? `Exported an empty patch file, ${PATCH_FILE_NAME}. You have no patches of your own yet.`
        : `Exported ${patches.length} ${patches.length === 1 ? "patch" : "patches"} to ${PATCH_FILE_NAME}.`,
    );
  };

  const onFileChosen = async (input: HTMLInputElement): Promise<void> => {
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;
    let text: string;
    try {
      text = await readFile(file);
    } catch {
      say(PATCH_IMPORT_REFUSALS.unreadable);
      return;
    }
    const checked = validatePatchFile(text);
    if (!checked.ok) {
      say(PATCH_IMPORT_REFUSALS[checked.reason]);
      return;
    }
    const merged = mergeImported(userEntries, checked.patches);
    onLibraryChange(merged.entries, entry.id);
    const parts = [`Added ${merged.added} ${merged.added === 1 ? "patch" : "patches"}`];
    if (merged.renamed > 0) parts.push(`${merged.renamed} renamed because the name was taken`);
    if (merged.skipped > 0) parts.push(`${merged.skipped} already in your library`);
    say(`${parts.join(", ")}.`);
  };

  const cancel = (): void => {
    setAsking(null);
    say("Nothing changed.");
  };

  return (
    <div className="patchbar" role="group" aria-label="Patch">
      <div className="patchbar-row">
        <label className="patchbar-field" htmlFor={nameId}>
          <span className="patchbar-label">Patch name</span>
          <input
            id={nameId}
            className="patchbar-input"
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
        <span className="patchbar-marker" data-factory={entry.factory}>
          {entry.factory ? "Factory preset" : "Your patch"}
        </span>
      </div>

      <div className="patchbar-row">
        <button type="button" className="patchbar-btn" onClick={onSave} disabled={nameProblem !== ""}>
          Save patch
        </button>
        <button type="button" className="patchbar-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button
          type="button"
          className="patchbar-btn"
          onClick={onDelete}
          disabled={entry.factory}
          aria-describedby={entry.factory ? `${noteId}-factory` : undefined}
        >
          Delete
        </button>
      </div>

      <div className="patchbar-row">
        <button type="button" className="patchbar-btn" onClick={onExport}>
          Export patches
        </button>
        <button type="button" className="patchbar-btn" onClick={() => fileRef.current?.click()}>
          Import patches
        </button>
        <input
          ref={fileRef}
          id={fileId}
          className="patchbar-file"
          type="file"
          accept="application/json,.json"
          aria-label="Choose a patch file to import"
          tabIndex={-1}
          onChange={(e) => {
            void onFileChosen(e.currentTarget);
          }}
        />
      </div>

      {onMutate !== undefined || onAudition !== undefined ? (
        <div className="patchbar-row">
          {onMutate !== undefined ? (
            <>
              <button type="button" className="patchbar-btn" onClick={onMutateClick}>
                Mutate
              </button>
              <fieldset className="patchbar-amounts">
                <legend className="patchbar-label">Mutation amount</legend>
                {AMOUNTS.map((a) => (
                  <label key={a.value} className="patchbar-radio">
                    <input
                      type="radio"
                      name={amountName}
                      value={a.value}
                      checked={amount === a.value}
                      onChange={() => setAmount(a.value)}
                    />
                    <span>{a.label}</span>
                  </label>
                ))}
              </fieldset>
              <button type="button" className="patchbar-btn" onClick={onSaveVersion}>
                Save as new version
              </button>
            </>
          ) : null}
          {onAudition !== undefined ? (
            <button ref={browserBtnRef} type="button" className="patchbar-btn" onClick={() => setBrowsing(true)}>
              Patch browser
            </button>
          ) : null}
        </div>
      ) : null}

      {browsing && onAudition !== undefined ? (
        <PatchBrowser
          userEntries={userEntries}
          currentId={entry.id}
          scenes={scenes}
          onLibraryChange={onLibraryChange}
          onAudition={onAudition}
          onStopAudition={onStopAudition}
          onClose={closeBrowser}
          announce={announce}
        />
      ) : null}

      {entry.factory ? (
        <p className="patchbar-note" id={`${noteId}-factory`}>
          Factory presets cannot be deleted. Saving an edit makes a new patch of your own.
        </p>
      ) : null}

      {nameProblem !== "" ? (
        <p className="patchbar-note patchbar-warn" id={noteId}>
          {nameProblem}
        </p>
      ) : null}

      {asking?.kind === "replace" ? (
        <div className="patchbar-ask" role="group" aria-label={`Replace ${name}?`}>
          <p className="patchbar-note">Replace {name}? A patch with that name already exists.</p>
          <div className="patchbar-row">
            <button type="button" className="patchbar-btn" onClick={onReplace}>
              Replace
            </button>
            <button type="button" className="patchbar-btn" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {asking?.kind === "delete" ? (
        <div className="patchbar-ask" role="group" aria-label={`Delete ${entry.patch.name}?`}>
          <p className="patchbar-note">
            {entry.patch.name} is used in{" "}
            {used.map((u, i) => (
              <span key={u.index}>
                {i > 0 ? ", " : ""}
                {u.name}
              </span>
            ))}
            . Delete it anyway?
          </p>
          <div className="patchbar-row">
            <button type="button" className="patchbar-btn" onClick={doDelete}>
              Delete anyway
            </button>
            <button type="button" className="patchbar-btn" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <p className="patchbar-status" role="status">
        {message}
      </p>
    </div>
  );
}
