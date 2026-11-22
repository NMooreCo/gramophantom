// Below the table: play and stop, the session tempo, the step grid, the chop pads, the phrase card
// and the offering link. Everything arrives through `table` (the useTable result), so the Desk
// renders statically when handed any object of that shape.

import { togglePattern } from "../../audio/grid.js";
import type { PhraseSelection } from "../../audio/chop.js";
import { exportHash } from "../../lib/route.js";
import { PhraseCard } from "./PhraseCard.js";
import type { PhraseTrack } from "./PhraseCard.js";
import { Pads } from "./Pads.js";
import { StepGrid } from "./StepGrid.js";
import { TempoControl } from "./TempoControl.js";
import type { UseTable } from "./useTable.js";

export interface DeskProps {
  /** The record's id. The offering link needs it. */
  recordId?: string | undefined;
  /** The rights gate cleared this record. An arriving record gets no offering link. */
  cleared: boolean;
  table: UseTable;
}

/** Changes when any Track's lock or the session tempo changes, so the phrase card re-renders its pads. */
export function lockKey(table: Pick<UseTable, "state">): string {
  const { tempo, tracks } = table.state;
  const locks = tracks
    .filter((t) => t.locked)
    .map((t) => `${t.kind}:${t.lock?.rate ?? 1}`)
    .join(",");
  return `${tempo}|${locks}`;
}

export function Desk({ recordId, cleared, table }: DeskProps) {
  const { state, status } = table;
  const ready = status === "ready";
  const failed = status === "failed";

  const phraseTracks: PhraseTrack[] = state.tracks.map((t) => ({
    kind: t.kind,
    label: t.label,
    buffer: t.status === "ready" ? (table.getBuffers().get(t.kind) ?? null) : null,
  }));

  const sliced = state.phrase
    ? { kind: state.phrase.kind, selection: { start: state.phrase.start, end: state.phrase.end } }
    : null;

  const slice = (selection: PhraseSelection, kind: string): void => {
    void table.setPhrase({ kind, start: selection.start, end: selection.end });
  };

  // The engine re-renders the pads itself when a lock or the tempo changes, so a request for the
  // phrase it already holds is answered without a second render (a second setPhrase would clear
  // the pads that are still sounding good).
  const render = async (selection: PhraseSelection, kind: string): Promise<void> => {
    const held = table.state.phrase;
    if (held && held.kind === kind && held.start === selection.start && held.end === selection.end) return;
    await table.setPhrase({ kind, start: selection.start, end: selection.end });
  };

  return (
    <section className="st-desk" aria-label="Rhythm and chops">
      {failed ? (
        <p className="st-failed" role="alert">
          {table.message}{" "}
          <button type="button" className="link-button" onClick={table.retry}>
            Try again
          </button>
        </p>
      ) : null}

      <div className="st-card st-grid-card">
        <h2 className="st-heading">Steps</h2>
        <StepGrid
          pattern={state.pattern}
          playingStep={state.step}
          disabled={!ready}
          onToggle={(voice, step) => table.setPattern(togglePattern(state.pattern, voice, step))}
        />
      </div>

      <div className="st-card st-phrase-card">
        <PhraseCard
          tracks={phraseTracks}
          sliced={sliced}
          renderKey={lockKey(table)}
          onSlice={slice}
          render={render}
        />
      </div>

      <div className="st-card st-pads-card">
        <h2 className="st-heading">Pads</h2>
        <Pads mapped={ready && state.padsReady} busy={state.padsBusy} onPlay={(i) => void table.playPad(i)} />
      </div>

      <div className="st-card st-dial-card">
        <h2 className="st-heading">Tempo</h2>
        <button
          type="button"
          className="st-play"
          disabled={!ready}
          onClick={() => (state.playing ? table.stop() : void table.play())}
        >
          {state.playing ? "Stop" : "Play"}
        </button>
        <fieldset className="st-fieldset" disabled={!ready}>
          <TempoControl tempo={state.tempo} onChange={table.setTempo} />
        </fieldset>
      </div>

      {cleared && recordId !== undefined ? (
        <div className="st-offering">
          <a className="st-offer" href={exportHash(recordId)}>
            Leave an offering
          </a>
          <p className="st-offer-note">Stems and the provenance file, to take with you.</p>
        </div>
      ) : null}
    </section>
  );
}
