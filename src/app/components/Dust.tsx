// Dust drifting through the light. Pure CSS: each mote is a span with its own position,
// size and timing, derived from its index so the layout never changes between renders.
// The drift stops under prefers-reduced-motion; the motes stay where they are.

import type { CSSProperties } from "react";

const MOTES = 28;

function mote(i: number): CSSProperties {
  const a = (i * 37 + 11) % 100;
  const b = (i * 61 + 7) % 100;
  const c = (i * 29 + 3) % 100;
  const vars: Record<string, string> = {
    "--x": `${a}%`,
    "--y": `${b}%`,
    "--size": `${1 + (c % 3)}px`,
    "--dur": `${22 + (a % 17)}s`,
    "--delay": `${-(b % 23)}s`,
    "--dx": `${(c % 2 === 0 ? 1 : -1) * (20 + (a % 40))}px`,
    "--glow": `${0.25 + (c % 5) / 12}`,
  };
  return vars as CSSProperties;
}

export function Dust() {
  return (
    <div className="dust" aria-hidden="true">
      {Array.from({ length: MOTES }, (_, i) => (
        <span key={i} className="mote" style={mote(i)} />
      ))}
    </div>
  );
}
