import { useState } from "react";
import { api } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { recordHash } from "../../lib/route.js";
import type { Ribbon } from "../../lib/seance.js";
import { EMPTY_MIX, PREVIEW_RIBBONS, ribbonsOf, toggleMute, toggleSolo } from "../../lib/seance.js";
import { useLoad } from "../../lib/useLoad.js";
import { Desk } from "./Desk.js";
import { Lamp } from "./Lamp.js";
import { RibbonList } from "./Ribbons.js";
import "../Turntable/turntable.css";
import "./seance.css";

// The séance table: a round table under one hanging lamp. Summon on the turntable brings you here.
// The record's stems rise out of it as ribbons, each with solo and mute. The grid, pads, dial and
// offering button below are visuals for now.

export function SeanceTable({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => api.record(id, signal), true);

  return (
    <div className="shop seance">
      <Dust />
      <header className="tt-bar">
        <a className="back-link" href={recordHash(id)}>
          <span aria-hidden="true">&larr; </span>Back to the turntable
        </a>
      </header>
      <main className="tt-main">
        {result.state === "loading" || result.state === "idle" ? (
          <p className="shop-note" role="status">
            Lighting the lamp…
          </p>
        ) : null}
        {result.state === "error" ? (
          <p className="shop-note" role="alert">
            That record is not on the shelves tonight, or the shop could not be reached.{" "}
            <button type="button" className="link-button" onClick={load}>
              Try again
            </button>
          </p>
        ) : null}
        {result.state === "ready" ? <Table
            record={result.value}
            preview={import.meta.env.DEV ? { button: "Development preview: raise placeholder spirits", ribbons: PREVIEW_RIBBONS } : undefined}
          /> : null}
      </main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

type TableRecord = Pick<RecordDetail, "title" | "artist" | "year" | "stems">;

/** Placeholder ribbons for checking the look, and the words on the button that raises them. */
export interface Preview {
  button: string;
  ribbons: readonly Ribbon[];
}

/**
 * The room itself. `preview` is passed only in a development build (its text and ribbons are
 * written inline under `import.meta.env.DEV` above, so a production build drops them). It offers
 * placeholder ribbons for a record that has no stems.
 */
export function Table({ record, preview }: { record: TableRecord; preview?: Preview | undefined }) {
  const real = ribbonsOf(record.stems);
  const [previewing, setPreviewing] = useState(false);
  const [mix, setMix] = useState(EMPTY_MIX);
  const ribbons = real.length > 0 ? real : preview !== undefined && previewing ? preview.ribbons : [];

  return (
    <article className="st-ready" aria-labelledby="st-title">
      <h1 className="tt-title" id="st-title">
        Séance table
      </h1>
      <p className="tt-artist">
        {record.title}, {record.artist}, {record.year}
      </p>

      <div className="st-room">
        <Lamp />
        <div className="st-table">
          {ribbons.length > 0 ? (
            <RibbonList
              ribbons={ribbons}
              mix={mix}
              onSolo={(kind) => setMix((m) => toggleSolo(m, kind))}
              onMute={(kind) => setMix((m) => toggleMute(m, kind))}
            />
          ) : (
            <p className="st-quiet" role="status">
              This record&rsquo;s spirits haven&rsquo;t been separated yet.
            </p>
          )}
          <div className="st-record" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <circle className="vinyl" cx="60" cy="60" r="58" />
              <circle className="groove" cx="60" cy="60" r="48" />
              <circle className="groove" cx="60" cy="60" r="38" />
              <circle className="label" cx="60" cy="60" r="18" />
              <circle className="spindle" cx="60" cy="60" r="2.5" />
            </svg>
          </div>
        </div>
        {real.length === 0 && preview !== undefined && !previewing ? (
          <button type="button" className="st-preview" onClick={() => setPreviewing(true)}>
            {preview.button}
          </button>
        ) : null}
      </div>

      <Desk />
    </article>
  );
}

