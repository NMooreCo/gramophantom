import type { CSSProperties } from "react";
import type { ListItem } from "../api/index.js";
import { sleeveSpec } from "../lib/sleeve.js";
import { longDate } from "../lib/text.js";
import "./components.css";

// One paper sleeve: an inline SVG pattern chosen by the record's id, tinted by the crate's colour
// token, with the title, artist and year lettered on in HTML so long text can be cut with an
// ellipsis. No photographs, logos or label artwork. A record that is still arriving keeps the
// same sleeve, sealed with a wax dot and a tape band that carries its arrival date.

export interface SleeveProps {
  record: ListItem;
  /** The crate key, which chooses the colour. An unknown or empty key gives the default. */
  crate: string;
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
            <circle key={r} cx="100" cy="90" r={r} />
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
            <path key={i} d={`M${i * 25},0 V220 M0,${i * 25} H200`} />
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
            <path key={i} d={`M100,90 L${100 + 160 * Math.cos((i * Math.PI) / 6)},${90 + 160 * Math.sin((i * Math.PI) / 6)}`} />
          ))}
        </g>
      );
  }
}

export function Sleeve({ record, crate }: SleeveProps) {
  const sealed = record.status === "arriving";
  const spec = sleeveSpec(record.id, crate);
  const hasYear = Number.isFinite(record.year) && record.year > 0;
  const style = { "--sleeve-tint": `var(--${spec.crateToken})` } as CSSProperties;

  return (
    <figure role="img" aria-label={sleeveLabel(record)} className={`sleeve${sealed ? " sleeve-sealed" : ""}`} style={style}>
      <svg className="sleeve-art" viewBox="0 0 200 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <g className="sleeve-pattern" data-pattern={spec.pattern}>
          <Pattern n={spec.pattern} />
        </g>
        {sealed ? (
          <g transform="translate(100 62)">
            <circle r="22" className="wax" />
            <circle r="14" className="wax-ring" />
            <path d="M-6,0 l4,5 8,-10" className="wax-mark" />
          </g>
        ) : null}
      </svg>
      <div className="sleeve-lettering" aria-hidden="true">
        {present(record.title) ? <p className="sleeve-title">{record.title}</p> : null}
        {present(record.artist) ? <p className="sleeve-artist">{record.artist}</p> : null}
        {hasYear ? <p className="sleeve-year">{record.year}</p> : null}
      </div>
      {sealed && record.freeOn !== undefined ? (
        <p className="sleeve-tape" aria-hidden="true">
          {`Arrives ${longDate(record.freeOn)}`}
        </p>
      ) : null}
      {record.contentNote !== undefined ? <figcaption className="sleeve-note sleeve-content-note">{record.contentNote}</figcaption> : null}
    </figure>
  );
}
