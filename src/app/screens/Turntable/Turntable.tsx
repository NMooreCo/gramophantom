import { lazy, Suspense, useId, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Sleeve } from "../../components/Sleeve.js";
import { SpiritBadge } from "../../components/SpiritBadge.js";
import { setOpener } from "../../lib/overlay.js";
import { announcement, audioPath, clock, needleIsDown, versionLabel, versionsOf } from "../../lib/playback.js";
import type { PlaybackState, Version } from "../../lib/playback.js";
import { exportHash, FLOOR_HASH, seanceHash } from "../../lib/route.js";
import { longDate } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { spiritKinds } from "../../lib/useSpirits.js";
import { Details } from "./Details.js";
import { Platter } from "./Platter.js";
import { ToneArm } from "./ToneArm.js";
import { usePlayer } from "./usePlayer.js";
import "./turntable.css";

// The turntable: the record sits on the platter under the tone arm on the left; on the right are
// the title block, the spirit badges, Summon the spirits and Leave an offering, then the waveform
// and the clean / with-dust switch, with the details card below. Dropping the needle plays
// /audio/:id/original. A sealed (arriving) record opens the same screen with no arm, no audio
// request and neither button.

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
  const { state, drop, lift, switchTake } = usePlayer(wave, (v) => audioPath(record.id, v, record.stems), playable, versions, {
    id: record.id,
    title: record.title,
  });

  return (
    <DeckView
      record={record}
      state={state}
      stage={stage}
      wave={wave}
      onDrop={drop}
      onLift={lift}
      onVersion={switchTake}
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
  dev?: ReactNode;
}

/** The record on the deck with its details. Presentational: the player state comes in as props. */
export function DeckView({ record, state, stage, wave, onDrop, onLift, onVersion, dev = null }: DeckViewProps) {
  const sealed = record.status === "arriving";
  const hintId = useId();
  const down = needleIsDown(state);
  // The content note is shown once, in the title block; the sleeve here is drawn without it.
  const { contentNote: _note, ...forSleeve } = record;

  return (
    <article className="tt-ready" aria-labelledby="tt-title">
      <div className="tt-layout">
        <div className="tt-deck">
          <div className="deck-stage" ref={stage}>
            <Platter spinning={state.phase === "playing"} hasRecord={!sealed} year={record.year} />
            {sealed ? null : (
              <ToneArm stage={stage} down={down} progress={state.progress} hintId={hintId} onDrop={onDrop} onLift={onLift} />
            )}
          </div>
          <p className="deck-hint" id={hintId}>
            {sealed
              ? "The platter is empty. This record is still sealed."
              : "Click the tone arm, or press Space or Enter on it, to drop the needle. You can also drag it onto the record."}
          </p>
          {sealed && record.freeOn !== undefined ? <p className="free-on">Free on {longDate(record.freeOn)}.</p> : null}
          <p className="sr-only" role="status">
            {announcement(state)}
          </p>
        </div>

        <div className="tt-side">
          <TitleBlock record={record} sealed={sealed} />
          {sealed ? null : (
            <PlayerPanel
              wave={wave}
              elapsed={state.progress * state.duration}
              duration={state.duration}
              phase={state.phase}
              versions={state.versions}
              version={state.version}
              onRetry={() => onDrop()}
              onVersion={onVersion}
              dev={dev}
            />
          )}
          <Details record={record} />
        </div>

        <div className={`tt-sleeve${sealed ? "" : " tt-sleeve-aside"}`}>
          <Sleeve record={forSleeve} crate={record.sleeve.crate} />
        </div>
      </div>
    </article>
  );
}

// Title, artist and year, the content note (mild records), the spirit badges, and the two
// actions. A sealed record shows the title only: no badges, no buttons.
function TitleBlock({ record, sealed }: { record: RecordDetail; sealed: boolean }) {
  const noSpiritsId = useId();
  const kinds = sealed ? [] : spiritKinds(record.stems);
  const separated = kinds.length > 0;
  return (
    <header className="tt-title-block">
      <h1 className="tt-title" id="tt-title">
        {record.title}
      </h1>
      <p className="tt-artist">
        {record.artist}, {record.year}
      </p>
      {record.contentNote !== undefined ? (
        <p className="tt-note">
          <span className="note-label">Content note.</span> {record.contentNote}
        </p>
      ) : null}
      {separated ? (
        <ul className="tt-badges" aria-label="Spirits on this record">
          {kinds.map((k) => (
            <li key={k}>
              <SpiritBadge kind={k} />
            </li>
          ))}
        </ul>
      ) : null}
      {sealed ? null : (
        <div className="tt-actions">
          {separated ? (
            <a className="summon" href={seanceHash(record.id)}>
              Summon the spirits
            </a>
          ) : (
            <>
              <button type="button" className="summon" disabled aria-describedby={noSpiritsId}>
                Summon the spirits
              </button>
              <p className="tt-no-spirits" id={noSpiritsId}>
                This record&rsquo;s spirits haven&rsquo;t been separated yet.
              </p>
            </>
          )}
          <a
            className="offering"
            href={exportHash(record.id)}
            onClick={(e) => setOpener({ element: e.currentTarget, id: record.id })}
          >
            Leave an offering
          </a>
        </div>
      )}
    </header>
  );
}

interface PanelProps {
  wave: RefObject<HTMLDivElement | null>;
  elapsed: number;
  duration: number;
  phase: PlaybackState["phase"];
  versions: readonly Version[];
  version: Version;
  dev: ReactNode;
  onVersion: (version: Version) => void;
  onRetry: () => void;
}

// The waveform with its progress, the clock, and the clean / with dust switch (only when the API
// lists both). Only a cleared record gets this panel.
function PlayerPanel({ wave, elapsed, duration, phase, versions, version, dev, onVersion, onRetry }: PanelProps) {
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
      {versions.length > 1 ? (
        <div className="tt-controls">
          <fieldset className="version-switch">
            <legend>Sound</legend>
            {versions.map((v) => (
              <label key={v} className={v === version ? "on" : ""}>
                <input type="radio" name={name} value={v} checked={v === version} onChange={() => onVersion(v)} />
                <span>{versionLabel(v)}</span>
              </label>
            ))}
          </fieldset>
        </div>
      ) : null}
      {dev}
    </section>
  );
}
