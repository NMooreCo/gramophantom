import { PIVOT } from "../../lib/tonearm.js";

// The deck, drawn as inline SVG: a wooden plinth, the platter, and (unless the record is still
// sealed) the record with its grooves and a plain paper label. The arm is a separate button.
// The record turns only while `spinning`; under prefers-reduced-motion the CSS keeps it still.

export const STAGE_WIDTH = 420;
export const STAGE_HEIGHT = 400;
const CENTER = { x: 190, y: 210 } as const;

export interface PlatterProps {
  spinning: boolean;
  /** False for a sealed record: the platter is empty. */
  hasRecord: boolean;
  year: number;
}

const GROOVES = [72, 82, 92, 102, 112, 122, 132, 142, 151];

export function Platter({ spinning, hasRecord, year }: PlatterProps) {
  return (
    <svg className="deck-art" viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`} aria-hidden="true" focusable="false">
      <rect x="4" y="14" width="412" height="372" rx="14" className="plinth" />
      <rect x="10" y="20" width="400" height="360" rx="10" className="plinth-top" />
      <circle cx={CENTER.x} cy={CENTER.y} r="168" className="platter" />
      <circle cx={CENTER.x} cy={CENTER.y} r="164" className="platter-rim" />
      {hasRecord ? (
        <g className={`record${spinning ? " record-spin" : ""}`}>
          <circle cx={CENTER.x} cy={CENTER.y} r="158" className="vinyl" />
          {GROOVES.map((r) => (
            <circle key={r} cx={CENTER.x} cy={CENTER.y} r={r} className="groove" />
          ))}
          <path d={`M${CENTER.x - 120},${CENTER.y - 70} A140,140 0 0 1 ${CENTER.x - 30},${CENTER.y - 136}`} className="sheen" />
          <path d={`M${CENTER.x + 120},${CENTER.y + 70} A140,140 0 0 1 ${CENTER.x + 30},${CENTER.y + 136}`} className="sheen" />
          <circle cx={CENTER.x} cy={CENTER.y} r="52" className="label" />
          <circle cx={CENTER.x} cy={CENTER.y} r="47" className="label-ring" />
          <text x={CENTER.x} y={CENTER.y - 12} textAnchor="middle" className="label-text">
            78 rpm
          </text>
          <text x={CENTER.x} y={CENTER.y + 22} textAnchor="middle" className="label-year">
            {year}
          </text>
        </g>
      ) : (
        <circle cx={CENTER.x} cy={CENTER.y} r="150" className="felt" />
      )}
      <circle cx={CENTER.x} cy={CENTER.y} r="5" className="spindle" />
      <circle cx={PIVOT.x} cy={PIVOT.y} r="26" className="pivot-base" />
      <circle cx={PIVOT.x} cy={PIVOT.y} r="14" className="pivot-cap" />
      <rect x="378" y="290" width="26" height="10" rx="3" className="arm-rest" />
    </svg>
  );
}
