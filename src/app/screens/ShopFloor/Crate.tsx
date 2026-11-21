import { useId, useState } from "react";
import type { CSSProperties } from "react";
import { api } from "../../api/index.js";
import type { CrateSummary } from "../../api/index.js";
import { Candle } from "../../components/Candle.js";
import { CrateArt } from "../../components/CrateArt.js";
import { Sleeve } from "../../components/Sleeve.js";
import { recordHash } from "../../lib/route.js";
import { useLoad } from "../../lib/useLoad.js";

// One low table: a candle, a crate with its hand-lettered card, and (once opened) the fanned sleeves.
// The crate is read from /api/crates/:crate the first time it is opened.

export function Crate({ summary, index }: { summary: CrateSummary; index: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const panelId = `${id}-panel`;
  const { result, load } = useLoad((signal) => api.crate(summary.crate, signal), false);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && result.state === "idle") load();
  }

  const tilt = [-1.2, 0.8, -0.5, 1.1, -0.9][index % 5] ?? 0;
  const noun = summary.count === 1 ? "record" : "records";

  return (
    <section className={`table${open ? " table-open" : ""}`} aria-labelledby={`${id}-name`}>
      <div className="glow" aria-hidden="true" />
      <div className="table-top">
        <Candle seed={index + 1} />
        <h2 className="crate-heading">
          <button type="button" className="crate-toggle" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
            <CrateArt />
            <span className="card" style={{ transform: `rotate(${tilt}deg)` }}>
              <span className="card-name" id={`${id}-name`}>
                {summary.name}
              </span>
              <span className="card-count">
                {summary.count} {noun}
              </span>
            </span>
          </button>
        </h2>
      </div>
      <div className="table-edge" aria-hidden="true" />

      <div id={panelId} className="fan-panel" hidden={!open}>
        {result.state === "loading" ? (
          <p className="shop-note" role="status">
            Flipping through the crate…
          </p>
        ) : null}
        {result.state === "error" ? (
          <p className="shop-note" role="alert">
            The crate would not open.{" "}
            <button type="button" className="link-button" onClick={load}>
              Try again
            </button>
          </p>
        ) : null}
        {result.state === "ready" && result.value.records.length === 0 ? <p className="shop-note">This crate is empty tonight.</p> : null}
        {result.state === "ready" && result.value.records.length > 0 ? (
          <ul className="fan">
            {result.value.records.map((record, i) => (
              <li key={record.id} className="fan-item" style={{ "--i": i } as CSSProperties}>
                <a className="sleeve-link" href={recordHash(record.id)}>
                  <Sleeve record={record} crate={summary.crate} />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
