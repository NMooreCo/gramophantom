// The Form group (the-program R18.1, R18.6 to R18.9): three era forms, and the dialog that asks
// before a Form replaces or extends a Song that has Sections.
import { useEffect, useId, useRef, useState } from "react";
import { FORM_IDS, FORM_LABEL, buildForm, formBars, formNames } from "../../audio/forms";
import type { FormId } from "../../audio/forms";
import type { SceneSlot } from "../../audio/sceneModel";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../audio/songTimeline";
import type { Song } from "../../audio/songTimeline";
import "./dancecard.css";

export interface FormBarProps {
  song: Song;
  scenes: readonly SceneSlot[];
  selectedScene: number;
  /** The new Song and the index of the first new Section. */
  onApply(song: Song, firstNew: number, form: FormId): void;
  announce(text: string): void;
  canUndo: boolean;
  undoLabel: string;
  onUndo(): void;
}

export const FORM_ASK = "Replace your dance card with this form?";

/** Replace or append a Form's Sections. Null when appending passes 64 Sections or 256 Bars. */
export function applyForm(song: Song, form: FormId, selected: number, scenes: readonly SceneSlot[], how: "replace" | "after"): { song: Song; firstNew: number } | null {
  const built = buildForm(form, selected, scenes);
  if (how === "replace") return { song: built, firstNew: 0 };
  if (song.length + built.length > MAX_SECTIONS || totalBars(song) + formBars(form) > MAX_TOTAL_BARS) return null;
  return { song: [...song, ...built], firstNew: song.length };
}

export function FormBar(props: FormBarProps) {
  const [last, setLast] = useState<FormId | null>(null);
  const [asking, setAsking] = useState<FormId | null>(null);
  const [message, setMessage] = useState("");
  const buttons = useRef<Partial<Record<FormId, HTMLButtonElement | null>>>({});
  const run = (form: FormId, how: "replace" | "after"): void => {
    const r = applyForm(props.song, form, props.selectedScene, props.scenes, how);
    if (r === null) {
      setMessage(`A song holds at most ${MAX_SECTIONS} sections and ${MAX_TOTAL_BARS} bars. Nothing was added.`);
      return;
    }
    setMessage("");
    setLast(form);
    props.onApply(r.song, r.firstNew, form);
    props.announce(`${FORM_LABEL[form]} applied: ${formBars(form)} bars (${formNames(form)})`);
  };
  const press = (form: FormId): void => {
    if (props.song.length === 0) run(form, "replace");
    else setAsking(form);
  };
  const close = (): void => {
    const f = asking;
    setAsking(null);
    if (f !== null) buttons.current[f]?.focus();
  };
  return (
    <div className="fb" role="group" aria-label="Form">
      <span className="knob-group-title" aria-hidden="true">
        Form
      </span>
      {FORM_IDS.map((f) => (
        <button
          key={f}
          type="button"
          className="pb-chip"
          aria-pressed={last === f}
          ref={(el) => {
            buttons.current[f] = el;
          }}
          onClick={() => press(f)}
        >
          {FORM_LABEL[f]}
        </button>
      ))}
      {props.canUndo ? (
        <button type="button" className="pb-btn" onClick={props.onUndo}>
          Undo {props.undoLabel}
        </button>
      ) : null}
      {message ? (
        <span className="pe-hint" role="status">
          {message}
        </span>
      ) : null}
      {asking !== null ? (
        <FormDialog
          form={asking}
          onReplace={() => {
            const f = asking;
            setAsking(null);
            run(f, "replace");
          }}
          onAfter={() => {
            const f = asking;
            setAsking(null);
            run(f, "after");
          }}
          onCancel={close}
        />
      ) : null}
    </div>
  );
}

function FormDialog({ form, onReplace, onAfter, onCancel }: { form: FormId; onReplace(): void; onAfter(): void; onCancel(): void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const cancel = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const noteId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open && typeof d.showModal === "function") d.showModal();
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dc-dialog"
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={noteId}
      open={typeof document === "undefined" ? true : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="dc-dialog-body">
        <h2 id={titleId} className="dc-dialog-title">
          {FORM_ASK}
        </h2>
        <p id={noteId} className="dc-note">
          {FORM_LABEL[form]} is {formBars(form)} bars ({formNames(form)}). Replace your sections, or add the form after them. Undo brings the earlier song back.
        </p>
        <div className="dc-dialog-actions">
          <button ref={cancel} type="button" className="dc-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="dc-btn" onClick={onAfter}>
            Add after
          </button>
          <button type="button" className="dc-btn dc-btn-primary" onClick={onReplace}>
            Replace
          </button>
        </div>
      </div>
    </dialog>
  );
}
