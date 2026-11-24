import type { CSSProperties } from "react";
import "./components.css";

// A 78's paper label, drawn by us: the crate's colour, a brass inner ring, and only the catalogue
// number, the title and the artist. Never a label company's name or logo (respect.md). Its lettering
// scales with the label through container query units, so the same label serves a small sleeve and a
// big turntable record. The parent sets --sleeve-tint to the crate's colour token.

export interface RecordLabelProps {
  /** The catalogue number alone, for example "14093-D". Absent: the line is left out. */
  catalogNumber?: string | null | undefined;
  title: string;
  /** The artist line. Absent: left out (the small label on a sleeve shows no artist). */
  artist?: string | undefined;
  /** "small" for a sleeve, "large" for a big record. Only changes how much lettering is drawn. */
  size?: "small" | "large";
  style?: CSSProperties | undefined;
}

function present(text: string | null | undefined): text is string {
  return typeof text === "string" && text.trim() !== "";
}

export function RecordLabel({ catalogNumber, title, artist, size = "small", style }: RecordLabelProps) {
  return (
    <div className={`rlabel rlabel-${size}`} aria-hidden="true" style={style}>
      <div className="rlabel-text">
        {present(catalogNumber) ? <div className="rlabel-cat">{catalogNumber}</div> : null}
        {present(title) ? <div className="rlabel-title">{title}</div> : null}
        {size === "large" && present(artist) ? <div className="rlabel-artist">{artist}</div> : null}
        <span className="rlabel-spindle" />
      </div>
    </div>
  );
}
