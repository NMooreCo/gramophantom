import type { ListItem } from "../api/index.js";
import { longDate, wrapLines } from "../lib/text.js";
import { Motif } from "./Motif.js";

// One paper sleeve, drawn as inline SVG: plain paper, the crate's hand-drawn motif, and the
// title, artist and year lettered on. No label names, logos or photographs.
// A record that is still arriving gets the same sleeve, sealed with a wax dot and tape that
// carries its arrival date.

const WIDTH = 200;
const HEIGHT = 220;

export interface SleeveProps {
  record: ListItem;
  /** The crate key, which chooses the motif. */
  crate: string;
}

export function sleeveLabel(record: ListItem): string {
  const base = `${record.title}, ${record.artist}, ${record.year}`;
  if (record.status === "arriving" && record.freeOn !== undefined) return `${base}. Sealed sleeve, arrives ${longDate(record.freeOn)}`;
  return base;
}

export function Sleeve({ record, crate }: SleeveProps) {
  const sealed = record.status === "arriving";
  const title = wrapLines(record.title, 19, 3);
  const artist = wrapLines(record.artist, 28, 2);
  const titleStart = 112;
  const titleStep = 17;
  const artistStart = titleStart + (title.length - 1) * titleStep + 20;

  return (
    <figure className={`sleeve${sealed ? " sleeve-sealed" : ""}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={sleeveLabel(record)} className="sleeve-art">
        <rect x="1" y="1" width={WIDTH - 2} height={HEIGHT - 2} rx="3" className="paper" />
        <path d="M1,16 H199" className="fold" />
        <path d="M6,6 q3,-2 8,0 M186,8 q4,-2 8,1" className="scuff" />
        <g transform="translate(100 62)" className="ink">
          {sealed ? (
            <g>
              <circle r="22" className="wax" />
              <circle r="14" className="wax-ring" />
              <path d="M-6,0 l4,5 8,-10" className="wax-mark" />
            </g>
          ) : (
            <Motif crate={crate} />
          )}
        </g>
        <g className="lettering" textAnchor="middle">
          {title.map((line, i) => (
            <text key={`t${i}`} x="100" y={titleStart + i * titleStep} className="l-title">
              {line}
            </text>
          ))}
          {artist.map((line, i) => (
            <text key={`a${i}`} x="100" y={artistStart + i * 13} className="l-artist">
              {line}
            </text>
          ))}
          <text x="100" y={sealed ? 192 : 208} className="l-year">
            {record.year}
          </text>
        </g>
        {sealed && record.freeOn !== undefined ? (
          <g>
            <rect x="1" y="198" width={WIDTH - 2} height="21" className="tape" />
            <text x="100" y="212.5" textAnchor="middle" className="l-tape">
              {`Arrives ${longDate(record.freeOn)}`}
            </text>
          </g>
        ) : null}
      </svg>
      {record.contentNote !== undefined ? <figcaption className="sleeve-note">{record.contentNote}</figcaption> : null}
    </figure>
  );
}
