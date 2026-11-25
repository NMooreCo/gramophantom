import { useEffect, useId, useRef } from "react";
import type { SyntheticEvent } from "react";
import "./dancecard.css";

// The confirmation before a starter replaces Scenes and Song that have content (Requirement 19.12).
// A labelled modal dialog; focus moves in on open (to Cancel) and the caller returns it on close. Escape is Cancel.

export interface StarterConfirmProps {
  onReplace: () => void;
  onCancel: () => void;
}

export function StarterConfirm({ onReplace, onCancel }: StarterConfirmProps) {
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
      className="dc-dialog"
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={noteId}
      open={isStatic ? true : undefined}
      onCancel={onCancelEvent}
    >
      <div className="dc-dialog-body">
        <h2 id={titleId} className="dc-dialog-title">
          Replace your scenes and song?
        </h2>
        <p id={noteId} className="dc-note">
          A starter replaces scenes A to D and the song. Undo brings them back.
        </p>
        <div className="dc-dialog-actions">
          <button ref={cancelRef} type="button" className="dc-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="dc-btn dc-btn-primary" onClick={onReplace}>
            Replace
          </button>
        </div>
      </div>
    </dialog>
  );
}
