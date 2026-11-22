// Session tempo entry. Parses on Enter or blur; a rejected entry keeps the previous tempo.
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { DEFAULT_SESSION_TEMPO, SESSION_MAX, SESSION_MIN, parseSessionTempo } from "../../audio/tempo";

export interface TempoControlProps {
  /** Current Session_Tempo in BPM. Defaults to 90. */
  tempo?: number;
  onChange: (tempo: number) => void;
}

export function TempoControl({ tempo = DEFAULT_SESSION_TEMPO, onChange }: TempoControlProps) {
  const inputId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [note, setNote] = useState("");

  function commit() {
    if (draft === null) return;
    const parsed = parseSessionTempo(draft);
    if (!parsed.ok) {
      setInvalid(true);
      setNote("That is not a tempo.");
    } else {
      setInvalid(false);
      if (parsed.clamped) {
        setNote(
          parsed.value === SESSION_MAX
            ? `Set to ${SESSION_MAX}, the table's top tempo`
            : `Set to ${SESSION_MIN}, the table's bottom tempo`,
        );
      } else {
        setNote("");
      }
      onChange(parsed.value);
    }
    setDraft(null);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    commit();
  }

  return (
    <form className="st-tempo" onSubmit={onSubmit} noValidate>
      <label className="st-tempo-label" htmlFor={inputId}>
        Session tempo (BPM)
      </label>
      <input
        id={inputId}
        className="st-tempo-input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={draft ?? String(tempo)}
        aria-invalid={invalid}
        aria-describedby={noteId}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
      />
      <p id={noteId} className="st-tempo-note" aria-live="polite">
        {note}
      </p>
    </form>
  );
}
