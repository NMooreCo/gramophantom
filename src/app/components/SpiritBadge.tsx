import type { CSSProperties } from "react";
import { glowToken } from "../lib/glow.js";
import { ribbonLabel } from "../lib/seance.js";
import "./components.css";

// A small badge for one stem kind: a dot in the kind's glow colour and the kind's name as text,
// so colour never stands alone.

export function SpiritBadge({ kind }: { kind: string }) {
  const label = ribbonLabel(kind) ?? kind;
  const style = { "--badge-glow": `var(--${glowToken(kind)})` } as CSSProperties;
  return (
    <span className="spirit-badge" style={style} data-kind={kind}>
      <span className="spirit-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
