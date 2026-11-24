import type { CSSProperties } from "react";
import { RecordLabel } from "../../components/RecordLabel.js";
import { PIVOT } from "../../lib/tonearm.js";

// The deck, drawn as inline SVG over a lacquered plinth: the platter well, a big 78 (grooves, our own
// drawn label) and the arm's pivot. The arm itself is a separate button. The record turns only while
// `spinning`, slowly; under prefers-reduced-motion the CSS keeps it still. A sheen sits on top and does
// not turn with the record, as light would not.

export const STAGE_WIDTH = 420;
export const STAGE_HEIGHT = 400;
const CENTER = { x: 190, y: 210 } as const;
const RECORD_R = 158;

export interface PlatterProps {
  spinning: boolean;
  /** False for a sealed record: the platter is empty. */
  hasRecord: boolean;
  year?: number;
  /** The crate's colour token name, for the label, for example "crate-blues". */
  crateToken?: string;
  /** The catalogue number alone, the title and the artist, for the drawn label. */
  label?: { catalogNumber: string | null; title: string; artist: string };
}

export function Platter({ spinning, hasRecord, crateToken = "crate-default", label }: PlatterProps) {
  const tint = { "--sleeve-tint": `var(--${crateToken})` } as CSSProperties;
  return (
    <svg className="deck-art" viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`} aria-hidden="true" focusable="false">
      <rect x="4" y="14" width="412" height="372" rx="14" className="plinth" />
      <rect x="10" y="20" width="400" height="360" rx="10" className="plinth-top" />
      <circle cx={CENTER.x} cy={CENTER.y} r="168" className="platter" />
      <circle cx={CENTER.x} cy={CENTER.y} r="164" className="platter-rim" />
      {hasRecord ? (
        <>
          <g className={`record${spinning ? " record-spin" : ""}`}>
            <foreignObject x={CENTER.x - RECORD_R} y={CENTER.y - RECORD_R} width={RECORD_R * 2} height={RECORD_R * 2}>
              <div className="vinyl-disc" style={tint}>
                <div className="vinyl-label">
                  <RecordLabel
                    size="large"
                    catalogNumber={label?.catalogNumber ?? null}
                    title={label?.title ?? ""}
                    artist={label?.artist}
                  />
                </div>
              </div>
            </foreignObject>
          </g>
          <foreignObject x={CENTER.x - RECORD_R} y={CENTER.y - RECORD_R} width={RECORD_R * 2} height={RECORD_R * 2} pointerEvents="none">
            <div className="vinyl-sheen" />
          </foreignObject>
        </>
      ) : (
        <circle cx={CENTER.x} cy={CENTER.y} r="150" className="felt" />
      )}
      {hasRecord ? null : <circle cx={CENTER.x} cy={CENTER.y} r="5" className="spindle" />}
      <circle cx={PIVOT.x} cy={PIVOT.y} r="26" className="pivot-base" />
      <circle cx={PIVOT.x} cy={PIVOT.y} r="14" className="pivot-cap" />
      <rect x="378" y="290" width="26" height="10" rx="3" className="arm-rest" />
    </svg>
  );
}
