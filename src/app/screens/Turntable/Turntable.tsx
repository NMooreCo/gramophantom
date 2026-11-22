import { lazy, Suspense, useId, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Sleeve } from "../../components/Sleeve.js";
import { announcement, audioPath, clock, needleIsDown, versionLabel, versionsOf } from "../../lib/playback.js";
import type { PlaybackState, Version } from "../../lib/playback.js";
import { exportHash, FLOOR_HASH, seanceHash } from "../../lib/route.js";
import { longDate } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { Details } from "./Details.js";
import { Platter } from "./Platter.js";
import { ToneArm } from "./ToneArm.js";
import { usePlayer } from "./usePlayer.js";
import "./turntable.css";

// The turntable: the chosen sleeve slides aside, the record sits on the platter under the tone
// arm, and the sleeve's details sit beside it. Dropping the needle plays /audio/:id/original.
// A sealed (arriving) record opens the same screen with no arm and no audio request.

// Development-only readout. The conditional keeps the module out of a production build.
const DevReadout = import.meta.env.DEV ? lazy(() => import("./DevReadout.js")) : null;

/** What the screen shows before there is a record to show. */
export type TurntableView =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; record: RecordDetail };

type Fetched = { kind: "record"; record: RecordDetail } | { kind: "missing" };

async function fetchRecord(id: string, signal: AbortSignal): Promise<Fetched> {
  try {
    return { kind: "record", record: await api.record(id, signal) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { kind: "missing" };
    throw e;
  }
}

export function Turntable({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => fetchRecord(id, signal), true);
  let view: TurntableView;
  if (result.state === "ready") {
    view = result.value.kind === "missing" ? { kind: "missing" } : { kind: "ready", record: result.value.record };
  } else if (result.state === "error") {
    view = { kind: "error" };
  } else {
    view = { kind: "loading" };
  }
  return <TurntableFrame view={view} onRetry={load} deck={(record) => <Deck record={record} />} />;
}

/** The screen's frame. Presentational, so it can be rendered statically. */
export function TurntableFrame({
  view,
  onRetry,
  deck,
}: {
  view: TurntableView;
  onRetry: () => void;
  deck: (record: RecordDetail) => ReactNode;
}) {
  return (
    <div className="shop turntable">
      <Dust />
      <header className="tt-bar">
        <a className="back-link" href={FLOOR_HASH}>
          <span aria-hidden="true">&larr; </span>Back to the shop floor
        </a>
      </header>
      <main className="tt-main">
        {view.kind === "loading" ? (
          <p className="shop-note" role="status">
            Bringing the record out from the back…
          </p>
        ) : null}
        {view.kind === "missing" ? (
          <p className="shop-note" role="alert">
            That record is not on the table.
          </p>
        ) : null}
        {view.kind === "error" ? (
          <p className="shop-note" role="alert">
            The shop could not be reached.{" "}
            <button type="button" className="link-button" onClick={onRetry}>
              Try again
            </button>
          </p>
        ) : null}
        {view.kind === "ready" ? deck(view.record) : null}
      </main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

function Deck({ record }: { record: RecordDetail }) {
  const stage = useRef<HTMLDivElement | null>(null);
  const wave = useRef<HTMLDivElement | null>(null);
  const versions = versionsOf(record.stems);
  const playable = record.status !== "arriving";
  const { state, drop, lift, switchTake } = usePlayer(wave, (v) => audioPath(record.id, v, record.stems), playable, versions);

  return (
    <DeckView
      record={record}
      state={state}
      stage={stage}
      wave={wave}
      onDrop={drop}
      onLift={lift}
      onVersion={switchTake}
      onSummon={() => {
        window.location.hash = seanceHash(record.id);
      }}
      dev={
        DevReadout === null ? null : (
          <Suspense fallback={null}>
            <DevReadout />
          </Suspense>
        )
      }
    />
  );
}

export interface DeckViewProps {
  record: RecordDetail;
  state: PlaybackState;
  stage: RefObject<HTMLDivElement | null>;
  wave: RefObject<HTMLDivElement | null>;
  onDrop: (at?: number) => void;
  onLift: () => void;
  onVersion: (version: Version) => void;
  onSummon: () => void;
  dev?: ReactNode;
}

/** The record on the deck with its details. Presentational: the player state comes in as props. */
export function DeckView({ record, state, stage, wave, onDrop, onLift, onVersion, onSummon, dev = null }: DeckViewProps) {
  const sealed = record.status === "arriving";
  const hintId = useId();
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
              {sealed ? null : (
                <ToneArm
                  stage={stage}
                  down={down}
                  progress={state.progress}
                  hintId={hintId}
                  onDrop={onDrop}
                  onLift={onLift}
                />
              )}
            </div>
            <p className="deck-hint" id={hintId}>
              {sealed
                ? "The platter is empty. This record is still sealed."
                : "Click the tone arm, or press Space or Enter on it, to drop the needle. You can also drag it onto the record."}
            </p>
            {sealed && record.freeOn !== undefined ? (
              <p className="free-on">Free on {longDate(record.freeOn)}.</p>
            ) : null}
            <p className="sr-only" role="status">
              {announcement(state)}
            </p>
          </div>
        </div>

        {sealed ? null : (
          <PlayerPanel
            wave={wave}
            elapsed={state.progress * state.duration}
            duration={state.duration}
            phase={state.phase}
            versions={state.versions}
            version={state.version}
            onSummon={onSummon}
            onRetry={() => onDrop()}
            onVersion={onVersion}
            offering={exportHash(record.id)}
            dev={dev}
          />
        )}

        <Details record={record} />
      </div>
    </article>
  );
}

interface PanelProps {
  wave: RefObject<HTMLDivElement | null>;
  elapsed: number;
  duration: number;
  phase: PlaybackState["phase"];
  versions: readonly Version[];
  version: Version;
  offering: string;
  dev: ReactNode;
  onVersion: (version: Version) => void;
  onSummon: () => void;
  onRetry: () => void;
}

// The waveform, the clock, the clean / with dust switch (only when the API lists both), Summon
// and Leave an offering. Only a cleared record gets this panel.
function PlayerPanel({ wave, elapsed, duration, phase, versions, version, offering, dev, onVersion, onSummon, onRetry }: PanelProps) {
  const name = useId();
  return (
    <section className="tt-panel" aria-label="Playback">
      <div className="tt-wave" ref={wave} aria-hidden="true" />
      <p className="tt-clock">
        <span>{clock(elapsed)}</span>
        {duration > 0 ? <span> / {clock(duration)}</span> : null}
      </p>
      {phase === "loading" ? (
        <p className="shop-note" role="status">
          Loading the record…
        </p>
      ) : null}
      {phase === "error" ? (
        <p className="shop-note" role="alert">
          The needle skipped and the record would not play.{" "}
          <button type="button" className="link-button" onClick={onRetry}>
            Try again
          </button>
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
        <div className="tt-actions">
          <button type="button" className="summon" onClick={onSummon}>
            Summon
          </button>
          <a className="offering" href={offering}>
            Leave an offering
          </a>
        </div>
      </div>
      {dev}
    </section>
  );
}
