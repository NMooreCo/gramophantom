import { useId, useRef } from "react";
import type { RefObject } from "react";
import { api } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Sleeve } from "../../components/Sleeve.js";
import { announcement, audioPath, clock, needleIsDown, versionLabel, versionsOf } from "../../lib/playback.js";
import type { Version } from "../../lib/playback.js";
import { FLOOR_HASH, seanceHash } from "../../lib/route.js";
import { useLoad } from "../../lib/useLoad.js";
import { Details } from "./Details.js";
import { Platter } from "./Platter.js";
import { ToneArm } from "./ToneArm.js";
import { usePlayer } from "./usePlayer.js";
import "./turntable.css";

// The turntable: the chosen sleeve slides aside, the record sits on the platter under the tone
// arm, and the sleeve's details sit beside it. Dropping the needle plays /audio/:id/original.
// A sealed (arriving) record opens the same screen with no arm and no audio request.

export function Turntable({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => api.record(id, signal), true);

  return (
    <div className="shop turntable">
      <Dust />
      <header className="tt-bar">
        <a className="back-link" href={FLOOR_HASH}>
          <span aria-hidden="true">&larr; </span>Back to the shop floor
        </a>
      </header>
      <main className="tt-main">
        {result.state === "loading" || result.state === "idle" ? (
          <p className="shop-note" role="status">
            Bringing the record out from the back…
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
        {result.state === "ready" ? <Deck record={result.value} /> : null}
      </main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

function Deck({ record }: { record: RecordDetail }) {
  const sealed = record.status === "arriving";
  const stage = useRef<HTMLDivElement | null>(null);
  const wave = useRef<HTMLDivElement | null>(null);
  const hintId = useId();
  const versions = versionsOf(record.stems);
  const playable = !sealed;
  const { state, dispatch } = usePlayer(wave, (v) => audioPath(record.id, v, record.stems), playable, versions);
  const down = needleIsDown(state);
  // The note is shown once, in the details; the sleeve here is drawn without it.
  const { contentNote: _note, ...forSleeve } = record;

  return (
    <article className="tt-ready" aria-labelledby="tt-title">
      <h1 className="tt-title" id="tt-title">
        {record.title}
      </h1>
      <p className="tt-artist">
        {record.artist}, {record.year}
      </p>

      <div className="tt-layout">
        <div className="tt-deck">
          <div className={`tt-sleeve${sealed ? "" : " tt-sleeve-aside"}`}>
            <Sleeve record={forSleeve} crate={record.sleeve.crate} />
          </div>

          <div className="tt-machine">
            <div className="deck-stage" ref={stage}>
              <Platter spinning={state.phase === "playing"} hasRecord={!sealed} year={record.year} />
              {playable ? (
                <ToneArm
                  stage={stage}
                  down={down}
                  progress={state.progress}
                  hintId={hintId}
                  onDrop={() => dispatch({ type: "drop" })}
                  onLift={() => dispatch({ type: "lift" })}
                />
              ) : null}
            </div>
            <p className="deck-hint" id={hintId}>
              {sealed
                ? "The platter is empty. This record is still sealed."
                : "Click the tone arm, or press Space or Enter on it, to drop the needle. You can also drag it onto the record."}
            </p>
            <p className="sr-only" role="status">
              {announcement(state)}
            </p>
          </div>
        </div>

        {playable ? (
          <PlayerPanel
            wave={wave}
            elapsed={state.progress * state.duration}
            duration={state.duration}
            failed={state.phase === "error"}
            versions={versions}
            version={state.version}
            onSummon={() => {
              window.location.hash = seanceHash(record.id);
            }}
            onVersion={(v) => dispatch({ type: "version", version: v })}
          />
        ) : null}

        <Details record={record} />
      </div>
    </article>
  );
}

interface PanelProps {
  wave: RefObject<HTMLDivElement | null>;
  elapsed: number;
  duration: number;
  failed: boolean;
  versions: readonly Version[];
  version: Version;
  onVersion: (version: Version) => void;
  onSummon: () => void;
}

// The waveform, the clock, the clean / with dust switch (only when the API lists both) and Summon.
function PlayerPanel({ wave, elapsed, duration, failed, versions, version, onVersion, onSummon }: PanelProps) {
  const name = useId();
  return (
    <section className="tt-panel" aria-label="Playback">
      <div className="tt-wave" ref={wave} aria-hidden="true" />
      <p className="tt-clock">
        <span>{clock(elapsed)}</span>
        {duration > 0 ? <span> / {clock(duration)}</span> : null}
      </p>
      {failed ? (
        <p className="shop-note" role="alert">
          The needle skipped and the record would not play. Lift the arm and try again.
        </p>
      ) : null}
      <div className="tt-controls">
        {versions.length > 1 ? (
          <fieldset className="version-switch">
            <legend>Sound</legend>
            {versions.map((v) => (
              <label key={v} className={v === version ? "on" : ""}>
                <input type="radio" name={name} value={v} checked={v === version} onChange={() => onVersion(v)} />
                <span>{versionLabel(v)}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <button type="button" className="summon" onClick={onSummon}>
          Summon
        </button>
      </div>
    </section>
  );
}

