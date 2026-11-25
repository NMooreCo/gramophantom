import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { RecordMark } from "../../components/RecordMark.js";
import { Sleeve } from "../../components/Sleeve.js";
import { SpiritBadge } from "../../components/SpiritBadge.js";
import { takeHearIntent } from "../../lib/hearIntent.js";
import { setOpener } from "../../lib/overlay.js";
import { announcement, audioPath, clock, needleIsDown, versionLabel, versionsOf } from "../../lib/playback.js";
import type { PlaybackState, Version } from "../../lib/playback.js";
import { exportHash, FLOOR_HASH, seanceHash } from "../../lib/route.js";
import { ribbonLabel } from "../../lib/seance.js";
import { catalogNumberOnly, longDate, playerCredit, webUrl } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import { spiritKinds } from "../../lib/useSpirits.js";
import { whyFree, whySummary } from "../../lib/whyFree.js";
import type { WhyFreeBlock } from "../../lib/whyFree.js";
import { sleeveSpec } from "../../lib/sleeve.js";
import { Details } from "./Details.js";
import { Platter } from "./Platter.js";
import { ToneArm } from "./ToneArm.js";
import { usePlayer } from "./usePlayer.js";
import "./turntable.css";

// The turntable, Look v2: on the left the plinth with a big 78 that turns slowly while it plays and a brass
// tone arm; on the right the crate, catalogue number and year, the title, the artist and personnel lines,
// Summon the spirits and Leave an offering, the player (waveform, time, cleaned / with the crackle), the
// spirits waiting, and the "Why it's free" card. Dropping the needle plays /audio/:id/original. A sealed
// (arriving) record opens the same screen with no arm, no audio request and neither button.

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

/** The development readout shows only when the address has ?debug=1, so normal use and screenshots never see it. */
function debugRequested(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("debug") === "1";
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
      <header className="floor-head">
        <div className="floor-head-in">
          <a className="brand" href={FLOOR_HASH}>
            <RecordMark />
            <span className="wordmark">Gramophantom</span>
          </a>
          <a className="back-link" href={FLOOR_HASH}>
            <span aria-hidden="true">&larr; </span>Back to the shop floor
          </a>
        </div>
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
  // first-visit R1.10: Hear it built on a record with no spirits lands here with a short note.
  const [noSpirits, setNoSpirits] = useState(false);
  useEffect(() => {
    if (takeHearIntent(record.id)?.kind === "no-stems") setNoSpirits(true);
  }, [record.id]);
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
      notice={noSpirits ? NO_SPIRITS_NOTICE : null}
      dev={
        DevReadout === null || !debugRequested() ? null : (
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
  /** A short status line above the player (first-visit R1.10). */
  notice?: string | null;
  dev?: ReactNode;
}

/** The record on the deck with its details. Presentational: the player state comes in as props. */
export const NO_SPIRITS_NOTICE = "This record has no spirits yet, but you can still hear the record.";
export function DeckView({ record, state, stage, wave, onDrop, onLift, onVersion, notice = null, dev = null }: DeckViewProps) {
  const sealed = record.status === "arriving";
  const hintId = useId();
  const down = needleIsDown(state);
  // The content note is shown once, in the title block; the sleeve here is drawn without it.
  const { contentNote: _note, ...forSleeve } = record;
  const spec = sleeveSpec(record.id, record.sleeve.crate);

  return (
    <article className="tt-ready" aria-labelledby="tt-title">
      <div className="tt-layout">
        <div className="tt-deck">
          <div className="deck-stage" ref={stage}>
            <Platter
              spinning={state.phase === "playing"}
              hasRecord={!sealed}
              year={record.year}
              crateToken={spec.crateToken}
              label={{
                catalogNumber: catalogNumberOnly(record.sleeve.catalogNumber, record.sleeve.label),
                title: record.title,
                artist: record.artist,
              }}
            />
            {sealed ? null : (
              <ToneArm stage={stage} down={down} progress={state.progress} hintId={hintId} onDrop={onDrop} onLift={onLift} />
            )}
            {sealed ? null : (
              <p className="deck-speed" aria-hidden="true">
                <span className="caps">Speed</span>
                <span className="mono-chip">78</span>
              </p>
            )}
          </div>
          <p className="deck-hint" id={hintId}>
            {sealed
              ? "The platter is empty. This record is still sealed."
              : "Click the tone arm, or press Space or Enter on it, to drop the needle. You can also drag it onto the record."}
          </p>
          {sealed && record.freeOn !== undefined ? <p className="free-on">Free on {longDate(record.freeOn)}.</p> : null}
          {sealed ? (
            <div className="tt-sleeve">
              <Sleeve record={forSleeve} crate={record.sleeve.crate} />
            </div>
          ) : null}
          <p className="sr-only" role="status">
            {announcement(state)}
          </p>
        </div>

        <div className="tt-side">
          <TitleBlock record={record} sealed={sealed} />
          {!sealed && notice !== null ? (
            <p className="shop-note" role="status">
              {notice}
            </p>
          ) : null}
          {sealed ? null : (
            <PlayerPanel
              wave={wave}
              elapsed={state.progress * state.duration}
              duration={state.duration}
              phase={state.phase}
              down={down}
              versions={state.versions}
              version={state.version}
              onDrop={onDrop}
              onLift={onLift}
              onRetry={() => onDrop()}
              onVersion={onVersion}
              dev={dev}
            />
          )}
          {sealed ? null : <SpiritsWaiting record={record} />}
          {sealed ? null : <WhyFreeCard record={record} />}
          <Details record={record} />
        </div>
      </div>
    </article>
  );
}

// Crate, catalogue number and year; the title; the artist and personnel lines; the content note (mild
// records); and the two actions. A sealed record shows the title only: no buttons.
function TitleBlock({ record, sealed }: { record: RecordDetail; sealed: boolean }) {
  const noSpiritsId = useId();
  const separated = spiritKinds(record.stems).length > 0;
  const kicker = [record.style, record.sleeve.catalogNumber, record.year > 0 ? String(record.year) : null]
    .filter((s): s is string => s !== null && s.trim() !== "")
    .join(" · ");
  const players = record.sleeve.personnel.map(playerCredit).filter((s) => s !== "");
  const recorded = record.sleeve.recorded !== null && record.sleeve.recorded !== "" ? `recorded ${longDate(record.sleeve.recorded)}` : null;
  const personnelLine = [...players, ...(recorded === null ? [] : [recorded])].join(" · ");
  return (
    <header className="tt-title-block">
      <p className="tt-kicker caps">{kicker}</p>
      <h1 className="tt-title" id="tt-title">
        {record.title}
      </h1>
      <p className="tt-artist">{record.artist}</p>
      {personnelLine !== "" ? <p className="tt-personnel">{personnelLine}</p> : null}
      {record.contentNote !== undefined ? (
        <p className="tt-note">
          <span className="note-label">Content note.</span> {record.contentNote}
        </p>
      ) : null}
      {sealed ? null : (
        <div className="tt-actions">
          {separated ? (
            <a className="summon btn btn-brass" href={seanceHash(record.id)}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" focusable="false">
                <path
                  d="M10 2c-3.3 0-6 2.7-6 6v9l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5V8c0-3.3-2.7-6-6-6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="7.6" cy="8.5" r="1.2" fill="currentColor" />
                <circle cx="12.4" cy="8.5" r="1.2" fill="currentColor" />
              </svg>
              Summon the spirits
            </a>
          ) : (
            <>
              <button type="button" className="summon btn btn-brass" disabled aria-describedby={noSpiritsId}>
                Summon the spirits
              </button>
              <p className="tt-no-spirits" id={noSpiritsId}>
                This record&rsquo;s spirits haven&rsquo;t been separated yet.
              </p>
            </>
          )}
          <a
            className="offering btn btn-ghost"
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
  down: boolean;
  versions: readonly Version[];
  version: Version;
  dev: ReactNode;
  onDrop: (at?: number) => void;
  onLift: () => void;
  onVersion: (version: Version) => void;
  onRetry: () => void;
}

// A play / pause button, the waveform with its progress, the clock, and the cleaned / with the crackle
// switch (only when the API lists both). Only a cleared record gets this panel.
function PlayerPanel({ wave, elapsed, duration, phase, down, versions, version, dev, onDrop, onLift, onVersion, onRetry }: PanelProps) {
  const name = useId();
  return (
    <section className="tt-panel" aria-label="Playback">
      <div className="tt-panel-row">
        <button
          type="button"
          className="tt-play"
          aria-label={down ? "Pause" : "Play"}
          onClick={(e) => (down ? onLift() : onDrop(e.timeStamp))}
        >
          {down ? (
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" focusable="false">
              <rect x="4" y="3" width="3.4" height="12" rx="1" fill="currentColor" />
              <rect x="10.6" y="3" width="3.4" height="12" rx="1" fill="currentColor" />
            </svg>
          ) : (
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" focusable="false">
              <path d="M5 3.5v11l9-5.5z" fill="currentColor" />
            </svg>
          )}
        </button>
        <div className="tt-wave" ref={wave} aria-hidden="true" />
      </div>
      <div className="tt-panel-foot">
        <p className="tt-clock">
          <span>{clock(elapsed)}</span>
          {duration > 0 ? <span> / {clock(duration)}</span> : null}
        </p>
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
      </div>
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
      {dev}
    </section>
  );
}

/** The published spirits, then the ones that did not come through (dashed, hatched). Kinds only, never notes. */
function SpiritsWaiting({ record }: { record: RecordDetail }) {
  const live = spiritKinds(record.stems);
  const liveSet = new Set(live);
  const gone = (record.withheld ?? []).map((w) => w.kind).filter((k) => !liveSet.has(k));
  if (live.length === 0 && gone.length === 0) return null;
  return (
    <section className="spirits-waiting" aria-label="Spirits waiting">
      <h2 className="sw-label">Spirits waiting:</h2>
      <ul className="badges">
        {live.map((k) => (
          <li key={k}>
            <SpiritBadge kind={k} />
          </li>
        ))}
        {gone.map((k) => (
          <li key={k}>
            <span className="spirit-gone" data-withheld={k}>
              <span className="spirit-gone-dot" aria-hidden="true" />
              {ribbonLabel(k) ?? k}, didn&rsquo;t come through
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WhyBlock({ block }: { block: WhyFreeBlock }) {
  return (
    <div className="why-block">
      <h3 className="why-block-h caps">{block.heading}</h3>
      {block.ruleText !== null ? <p className="why-rule-text">{block.ruleText}</p> : null}
      {block.freeOn !== null ? <p className="why-free-on">Free in the US since {longDate(block.freeOn)}.</p> : null}
      {block.composers.length > 0 ? <p className="why-notes">Composer: {block.composers.join(", ")}.</p> : null}
      {block.items.length > 0 ? (
        <ul className="why-evidence">
          {block.items.map((item) => {
            const href = webUrl(item.url);
            return (
              <li key={item.url + item.quote}>
                <span className="why-quote">{item.quote}</span>
                <span className="why-kind">
                  {item.kind}
                  {href !== null ? (
                    <>
                      {" · "}
                      <a href={href} rel="noreferrer">
                        source
                      </a>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {block.more > 0 ? <p className="why-notes">{block.more} more in the provenance file.</p> : null}
      {block.notes !== null ? <p className="why-notes">{block.notes}</p> : null}
    </div>
  );
}

/** "Why it's free": one block for the recording and one for the song, from stored evidence and the gate's own rule text. */
function WhyFreeCard({ record }: { record: RecordDetail }) {
  const [open, setOpen] = useState(false);
  const evidenceId = useId();
  const why = whyFree(record);
  if (why === null) return null;
  const credit = record.archiveCredit;
  const creditHref = webUrl(credit.url);
  const summary = whySummary(record, longDate);
  const sourceHref = summary.source === null ? null : webUrl(summary.source.url);
  return (
    <section className="why-card" aria-labelledby="why-free-h">
      <h2 id="why-free-h" className="why-card-h">
        Why it&rsquo;s free
      </h2>
      <p className="why-summary">
        {summary.sentences.join(" ")}
        {summary.source !== null ? (
          <>
            {" "}
            Source: {summary.source.kind}
            {sourceHref !== null ? (
              <>
                {" ("}
                <a href={sourceHref} rel="noreferrer">
                  link
                </a>
                {")"}
              </>
            ) : null}
            .
          </>
        ) : null}
      </p>
      <button
        type="button"
        className="why-disclosure"
        aria-expanded={open}
        aria-controls={evidenceId}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide the evidence" : "Show the evidence"}
      </button>
      <div id={evidenceId} className="why-evidence-panel" hidden={!open}>
        <div className="why-blocks">
          <WhyBlock block={why.recording} />
          <WhyBlock block={why.song} />
        </div>
        <p className="why-verdict">
          {why.reason} Checked on {longDate(why.evaluatedOn)}.
        </p>
      </div>
      <p className="why-credit">
        Our reading of US law, not legal advice. Audio:{" "}
        {creditHref === null ? credit.text : <a href={creditHref}>{credit.text}</a>}. This proof goes into every download.
      </p>
    </section>
  );
}
