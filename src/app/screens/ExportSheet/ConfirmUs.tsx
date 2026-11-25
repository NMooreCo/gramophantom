import { useEffect, useRef } from 'react';
import type { MouseEvent, ReactNode, RefObject, SyntheticEvent } from 'react';

/*
 * Class names for export.css (task 11.3):
 *   .confirm-us            the <dialog>
 *   .confirm-us::backdrop  the dimmed room behind it
 *   .confirm-us__body      inner panel (clicks here never count as backdrop clicks)
 *   .confirm-us__title     heading
 *   .confirm-us__text      explanatory paragraph
 *   .confirm-us__actions   button row
 *   .confirm-us__yes       "Yes, I'll use these in the US"
 *   .confirm-us__no        "Not now" (initial focus)
 */

export interface ConfirmUsProps {
  open: boolean;
  onConfirm: () => void;
  onDecline: () => void;
  /** The "Leave an offering" control; focus goes back here when the dialog closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  /** mixing-desk: what the bounce will make, shown between the text and the buttons. */
  children?: ReactNode;
}

export function ConfirmUs({ open, onConfirm, onDecline, returnFocusRef, children }: ConfirmUsProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const declineRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      declineRef.current?.focus();
      wasOpen.current = true;
    } else if (!open && dialog.open) {
      dialog.close();
    }
    if (!open && wasOpen.current) {
      wasOpen.current = false;
      returnFocusRef.current?.focus();
    }
  }, [open, returnFocusRef]);

  // Esc: stop the browser closing it on its own; the parent owns `open`.
  const onCancel = (e: SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    onDecline();
  };

  // A click on the dialog element itself (not its body) is a click on the backdrop.
  const onDialogClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) onDecline();
  };

  return (
    <dialog
      ref={dialogRef}
      className="confirm-us"
      aria-labelledby="confirm-us-title"
      aria-describedby="confirm-us-text"
      onCancel={onCancel}
      onClick={onDialogClick}
    >
      <div className="confirm-us__body">
        <h2 id="confirm-us-title" className="confirm-us__title">
          Before you leave an offering
        </h2>
        <p id="confirm-us-text" className="confirm-us__text">
          These records are public domain in the US. Outside the US the song can still be protected,
          so check that you will use these stems in the US. This is our reading of US law, not legal
          advice.
        </p>
        {children}
        <div className="confirm-us__actions">
          <button type="button" className="confirm-us__yes" onClick={onConfirm}>
            Yes, I'll use these in the US
          </button>
          <button type="button" className="confirm-us__no" ref={declineRef} autoFocus onClick={onDecline}>
            Not now
          </button>
        </div>
      </div>
    </dialog>
  );
}
