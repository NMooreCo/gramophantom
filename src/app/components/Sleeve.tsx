import type { CSSProperties } from "react";
import type { ListItem } from "../api/index.js";
import { sleeveSpec } from "../lib/sleeve.js";
import { longDate } from "../lib/text.js";
import { RecordLabel } from "./RecordLabel.js";
import "./components.css";

// One paper sleeve, drawn in the browser: a faint pattern chosen by the record's id, a hole in the
// middle that shows the record's label (the crate's colour, with the catalogue number and title), and
// the record peeking out behind it. No photographs, logos or label artwork. A record that is still
// arriving keeps the same paper but is sealed: a wax seal with its date, and no label or record.

export interface SleeveProps {
  record: ListItem;
  /** The crate key, which chooses the colour. An unknown or empty key gives the default. */
  crate: string;
  /** The catalogue number alone, without a label company's name. Absent until the record's detail is known. */
  catalogNumber?: string | null | undefined;
}

function present(text: unknown): text is string {
  return typeof text === "string" && text.trim() !== "";
}

/** "Title, Artist, Year", leaving out a part that is missing. */
export function sleeveLabel(record: ListItem): string {
  const year = Number.isFinite(record.year) && record.year > 0 ? String(record.year) : "";
  const parts = [record.title, record.artist, year].filter(present);
  const base = parts.join(", ");
  if (record.status === "arriving" && record.freeOn !== undefined) return `${base}. Sealed sleeve, arrives ${longDate(record.freeOn)}`;
  return base;
}

/** "2027-01-01" as ["JAN 1", "2027"], for the lettering on the seal. */
export function sealLines(freeOn: string): [string, string] | null {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(freeOn);
  if (m === null) return null;
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const month = months[Number(m[2]) - 1];
  return month === undefined ? null : [`${month} ${Number(m[3])}`, m[1] as string];
}

function Pattern({ n }: { n: number }) {
  switch (n) {
    case 0: // stripes
      return (
        <g>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
            <rect key={i} x="0" y={i * 24} width="200" height="8" className="sl-tint" />
          ))}
        </g>
      );
    case 1: // dots
      return (
        <g>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((r) =>
            [0, 1, 2, 3, 4, 5, 6, 7].map((c) => <circle key={`${r}-${c}`} cx={12 + c * 24 + (r % 2) * 12} cy={12 + r * 24} r="4" className="sl-tint" />),
          )}
        </g>
      );
    case 2: // diamonds
      return (
        <g>
          {[0, 1, 2, 3, 4].flatMap((r) =>
            [0, 1, 2, 3].map((c) => <path key={`${r}-${c}`} d={`M${25 + c * 50},${r * 50 + 5} l16,20 l-16,20 l-16,-20 z`} className="sl-tint" />),
          )}
        </g>
      );
    case 3: // rings
      return (
        <g className="sl-line">
          {[20, 44, 68, 92, 116, 140].map((r) => (
            <circle key={r} cx="100" cy="100" r={r} />
          ))}
        </g>
      );
    case 4: // chevrons
      return (
        <g className="sl-line">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <path key={i} d={`M0,${i * 28 + 20} L100,${i * 28} L200,${i * 28 + 20}`} />
          ))}
        </g>
      );
    case 5: // grid
      return (
        <g className="sl-line">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <path key={i} d={`M${i * 25},0 V200 M0,${i * 25} H200`} />
          ))}
        </g>
      );
    case 6: // waves
      return (
        <g className="sl-line">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <path key={i} d={`M0,${i * 26 + 12} q25,-14 50,0 t50,0 t50,0 t50,0`} />
          ))}
        </g>
      );
    default: // sunburst
      return (
        <g className="sl-line">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
            <path key={i} d={`M100,100 L${100 + 160 * Math.cos((i * Math.PI) / 6)},${100 + 160 * Math.sin((i * Math.PI) / 6)}`} />
          ))}
        </g>
      );
  }
}

export function Sleeve({ record, crate, catalogNumber }: SleeveProps) {
  const sealed = record.status === "arriving";
  const spec = sleeveSpec(record.id, crate);
  const style = { "--sleeve-tint": `var(--${spec.crateToken})` } as CSSProperties;
  const seal = sealed && record.freeOn !== undefined ? sealLines(record.freeOn) : null;

  return (
    <figure role="img" aria-label={sleeveLabel(record)} className={`sleeve${sealed ? " sleeve-sealed" : ""}`} style={style}>
      {sealed ? null : <div className="sleeve-disc" aria-hidden="true" />}
      <div className="sleeve-paper" aria-hidden="true">
        <svg className="sleeve-art" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" focusable="false">
          <g className="sleeve-pattern" data-pattern={spec.pattern}>
            <Pattern n={spec.pattern} />
          </g>
        </svg>
        {sealed ? (
          <div className="sleeve-seal">
            {seal !== null ? (
              <>
                <span>{seal[0]}</span>
                <span>{seal[1]}</span>
              </>
            ) : null}
          </div>
        ) : (
          <div className="sleeve-hole">
            <RecordLabel catalogNumber={catalogNumber} title={record.title} />
          </div>
        )}
        {!sealed && present(record.style) ? <span className="sleeve-crate">{record.style}</span> : null}
      </div>
      {record.contentNote !== undefined ? <figcaption className="sleeve-note sleeve-content-note">{record.contentNote}</figcaption> : null}
    </figure>
  );
}
