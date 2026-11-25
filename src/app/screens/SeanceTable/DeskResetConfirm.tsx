import { useEffect, useId, useRef } from "react";
import type { SyntheticEvent } from "react";
import "./mixpanel.css";

// The confirmation before "Reset the desk" sets the whole Mix back to the Default_Mix (Requirement 2.15).
// Modelled on StarterConfirm: a labelled modal dialog, focus moves in on open (to Cancel) and the caller
// returns it on close. Escape is Cancel.

export interface DeskResetConfirmProps {
  onReset: () => void;
  onCancel: () => void;
}

export function DeskResetConfirm({ onReset, onCancel }: DeskResetConfirmProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const noteId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open && typeof dialog.showModal === "function") dialog.showModal();
    cancelRef.current?.focus();
  }, []);

  const onCancelEvent = (e: SyntheticEvent<HTMLDialogElement>): void => {
    e.preventDefault();
    onCancel();
  };

  const isStatic = typeof document === "undefined";

  return (
    <dialog
      ref={dialogRef}
      className="mx-dialog"
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={noteId}
      open={isStatic ? true : undefined}
      onCancel={onCancelEvent}
    >
      <div className="mx-dialog-body">
        <h2 id={titleId} className="mx-dialog-title">
          Reset the desk?
        </h2>
        <p id={noteId} className="mx-note">
          Every level, pan, send, mute and solo goes back to its start, the master level returns to 0 dB and the room goes
          off. Undo brings them back.
        </p>
        <div className="mx-dialog-actions">
          <button ref={cancelRef} type="button" className="mx-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="mx-btn mx-btn-primary" onClick={onReset}>
            Reset the desk
          </button>
        </div>
      </div>
    </dialog>
  );
}
