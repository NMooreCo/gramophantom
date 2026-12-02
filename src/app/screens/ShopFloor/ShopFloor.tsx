import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Ref } from "react";
import { api } from "../../api/index.js";
import type { Arrivals, CrateSummary, ListItem, RecordDetail, SearchResult } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { RecordLabel } from "../../components/RecordLabel.js";
import { RecordMark } from "../../components/RecordMark.js";
import { Sleeve } from "../../components/Sleeve.js";
import { SpiritBadge } from "../../components/SpiritBadge.js";
import { unlockAudio } from "../../engine/audioUnlock.js";
import { preview } from "../../engine/preview.js";
import { setHearIntent } from "../../lib/hearIntent.js";
import { allPressed, listRecords, pressChip } from "../../lib/chips.js";
import type { ChipPress, ChipRecord, ChipState, StemChip } from "../../lib/chips.js";
import { classHeading, classYear, countdown, nextUnlockMs } from "../../lib/countdown.js";
import { arrivalsPhase, FEATURED_SIDE_IDS, featuredPhase, pickFeatured } from "../../lib/featured.js";
import type { DetailState, FeaturedPhase } from "../../lib/featured.js";
import { FLOOR_HASH, recordHash, seanceHash } from "../../lib/route.js";
import { prefetchRoute } from "../../lib/routeChunks.js";
import { MAX_QUERY_UNITS, normalizeQuery } from "../../lib/search.js";
import { sleeveSpec } from "../../lib/sleeve.js";
import { catalogNumberOnly, longDate, nextArrivalYear } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import type { Load } from "../../lib/useLoad.js";
import { spirits as spiritsStore, spiritKinds, spiritsStatusText, useSpirits } from "../../lib/useSpirits.js";
import type { UseSpirits } from "../../lib/useSpirits.js";
import { RULE_TEXT } from "../../lib/whyFree.js";
import { ListeningRoom } from "./ListeningRoom.js";
import "./shop.css";

// The shop floor, Look v2: a header, the hero with tonight's record, the countdown band with the sealed
// sleeves, the crate tabs and spirit filters, and the shelf of paper sleeves. Everything shown here comes
// from the Worker's /api routes. The featured record is a short curated list (lib/featured.ts).

const ARRIVAL_YEAR = nextArrivalYear(new Date());
/** steady-floor R1, R2: the quiet lines that hold a box until, or instead of, its data. */
export const TONIGHT_WAITING = "Choosing tonight\u2019s record\u2026";
export const TONIGHT_NONE = "No record is on the counter tonight.";
export const SHELF_WAITING = "Counting the sealed records\u2026";
export const SHELF_NONE = "No sealed records are waiting on this shelf yet.";
export const SHELF_ERROR = "The shelf of arriving records is out of reach.";
const SEARCH_DEBOUNCE_MS = 500;
/** The launch catalogue is the records published in this year; they went free on January 1 of this year plus 101. */
const LAUNCH_YEAR = 1925;
const SEALED_SHOWN = 4;
const NO_CHIPS: ChipState = { crate: null, stems: [] };
const STEM_CHIPS: readonly { chip: StemChip; label: string }[] = [
  { chip: "voice", label: "Has a voice" },
  { chip: "band", label: "Has a band" },
  { chip: "instrumental", label: "Single instruments" },
];

/** Sends the search only when there is a non-empty query. An empty or space-only query sends nothing. */
export function startSearch(active: string | null, run: () => void): void {
  if (active !== null) run();
}

/** A record with the crate key it was listed under. */
export interface Entry {
  item: ListItem;
  crate: string;
}

/** The crates' records as one list, in crate order, each id once. */
export function entriesOf(crates: readonly CrateSummary[], byCrate: Readonly<Record<string, Load<ListItem[]>>>): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const c of crates) {
    const loaded = byCrate[c.crate];
    if (loaded?.state !== "ready") continue;
    for (const item of loaded.value) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({ item, crate: c.crate });
    }
  }
  return out;
}

/** The entries that match every pressed chip. `kindsOf` gives a record's published kinds, or undefined while unknown. */
export function visibleEntries(entries: readonly Entry[], chips: ChipState, kindsOf: (id: string) => readonly string[] | undefined): Entry[] {
  const byId = new Map(entries.map((e) => [e.item.id, e] as const));
  const records: ChipRecord[] = entries.map((e) => ({ id: e.item.id, crate: e.crate, kinds: kindsOf(e.item.id) }));
  return listRecords(records, chips).flatMap((r) => {
    const e = byId.get(r.id);
    return e === undefined ? [] : [e];
  });
}

function useCrateRecords(crates: Load<CrateSummary[]>) {
  const [byCrate, setByCrate] = useState<Record<string, Load<ListItem[]>>>({});
  const controllers = useRef(new Map<string, AbortController>());

  const loadCrate = useCallback((key: string) => {
    controllers.current.get(key)?.abort();
    const controller = new AbortController();
    controllers.current.set(key, controller);
    setByCrate((prev) => ({ ...prev, [key]: { state: "loading" } }));
    api.crate(key, controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) setByCrate((prev) => ({ ...prev, [key]: { state: "ready", value: answer.records } }));
      },
      () => {
        if (!controller.signal.aborted) setByCrate((prev) => ({ ...prev, [key]: { state: "error" } }));
      },
    );
  }, []);

  // Every crate is read once the list of crates is known.
  useEffect(() => {
    if (crates.state !== "ready") return;
    for (const summary of crates.value) loadCrate(summary.crate);
  }, [crates, loadCrate]);

  useEffect(() => {
    const open = controllers.current;
    return () => open.forEach((c) => c.abort());
  }, []);

  return { byCrate, loadCrate };
}

/** What the hero shows about tonight's record. */
export interface FeaturedInfo {
  id: string;
  title: string;
  /** The performers line exactly as stored. */
  performers: string;
  /** The catalogue number alone, for the drawn label. */
  catalogShort: string | null;
  /** The catalogue number as stored, with its label name, for the plain-text details line. */
  catalog: string | null;
  recorded: string | null;
  crate: string;
  /** Published stem kinds, in spirit order; empty while unknown or when there are none. */
  kinds: readonly string[];
}

/**
 * steady-floor R1.7: true once nothing more can arrive from the crates: the crate list failed, or it is ready and
 * every crate's records are ready or failed.
 */
export function cratesSettled(crates: Load<CrateSummary[]>, byCrate: Readonly<Record<string, Load<ListItem[]>>>): boolean {
  if (crates.state === "error") return true;
  if (crates.state !== "ready") return false;
  return crates.value.every((c) => {
    const s = byCrate[c.crate]?.state;
    return s === "ready" || s === "error";
  });
}

/** Chooses tonight's record and reads its detail. The choice follows lib/featured.ts; the phase, featuredPhase. */
function useFeatured(entries: readonly Entry[], spirits: UseSpirits, settled: boolean): { info: FeaturedInfo | null; phase: FeaturedPhase } {
  const { snapshot } = spirits;
  const kindsOf = useCallback(
    (id: string): readonly string[] | undefined => {
      const cached = snapshot.cache.get(id);
      return cached === "failed" ? [] : cached;
    },
    [snapshot],
  );
  const choice = useMemo(
    () => pickFeatured(FEATURED_SIDE_IDS, entries.map((e) => ({ id: e.item.id, status: e.item.status })), kindsOf),
    [entries, kindsOf],
  );
  const fallbackToCheck = choice.kind === "checking" ? (choice.ids[0] ?? null) : null;
  useEffect(() => {
    if (fallbackToCheck !== null) spiritsStore.enqueue({ id: fallbackToCheck, status: "cleared" });
  }, [fallbackToCheck]);

  const id = choice.kind === "chosen" ? choice.id : null;
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  // Which id the request state belongs to, so a new choice starts as loading, not as the last one's result.
  const [request, setRequest] = useState<{ id: string | null; state: DetailState }>({ id: null, state: "idle" });
  useEffect(() => {
    if (id === null) {
      setDetail(null);
      setRequest({ id: null, state: "idle" });
      return undefined;
    }
    setRequest({ id, state: "loading" });
    const controller = new AbortController();
    api.record(id, controller.signal).then(
      (d) => {
        if (controller.signal.aborted) return;
        setDetail(d);
        setRequest({ id, state: "ready" });
      },
      () => {
        if (controller.signal.aborted) return;
        setDetail(null);
        setRequest({ id, state: "error" });
      },
    );
    return () => controller.abort();
  }, [id]);

  const detailState: DetailState = id === null ? "idle" : request.id === id ? request.state : "loading";
  const phase = featuredPhase(choice, settled, detailState === "ready" && (detail === null || detail.id !== id) ? "loading" : detailState);
  if (id === null || detail === null || detail.id !== id || phase !== "ready") return { info: null, phase };
  const crate = entries.find((e) => e.item.id === id)?.crate ?? detail.sleeve.crate;
  const info: FeaturedInfo = {
    id,
    title: detail.title,
    performers: detail.sleeve.performers !== "" ? detail.sleeve.performers : detail.artist,
    catalogShort: catalogNumberOnly(detail.sleeve.catalogNumber, detail.sleeve.label),
    catalog: detail.sleeve.catalogNumber,
    recorded: detail.sleeve.recorded,
    crate,
    kinds: spiritKinds(detail.stems),
  };
  return { info, phase };
}

/** first-visit R1: unlock audio inside the click, leave a one-shot intent, then go. No stems: the record page says so. */
export function hearItBuilt(
  featured: Pick<FeaturedInfo, "id" | "kinds">,
  deps: { unlock(): void; intent(id: string, kind: "play" | "no-stems"): void; go(hash: string): void } = {
    unlock: unlockAudio,
    intent: setHearIntent,
    go: (hash) => {
      window.location.hash = hash;
    },
  },
): void {
  deps.unlock();
  if (featured.kinds.length === 0) {
    deps.intent(featured.id, "no-stems");
    deps.go(recordHash(featured.id));
    return;
  }
  deps.intent(featured.id, "play");
  deps.go(seanceHash(featured.id));
}
export function ShopFloor() {
  const crates = useLoad((signal) => api.crates(signal), true);
  const arrivals = useLoad((signal) => api.arrivals(ARRIVAL_YEAR, signal), true);
  const { byCrate, loadCrate } = useCrateRecords(crates.result);
  const [chips, setChips] = useState<ChipState>(NO_CHIPS);
  const [text, setText] = useState("");
  const [settled, setSettled] = useState("");
  const spirits = useSpirits();
  // The request goes out 500 ms after the last keystroke; an empty or space-only query sends nothing.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const active = normalizeQuery(settled);
  const search = useLoad((signal) => api.search(active ?? "", signal), false);
  const runSearch = search.load;
  useEffect(() => {
    startSearch(active, runSearch);
  }, [active, runSearch]);

  const crateList = crates.result.state === "ready" ? crates.result.value : [];
  const { checkAll } = spirits;
  const onChip = (press: ChipPress): void => {
    setChips((prev) => pressChip(prev, press));
    if (press.type === "stem") {
      const listed = [...entriesOf(crateList, byCrate).map((e) => e.item), ...(search.result.state === "ready" ? search.result.value.records : [])];
      checkAll(listed);
    }
  };
  const { info: featured, phase: featuredPhaseNow } = useFeatured(entriesOf(crateList, byCrate), spirits, cratesSettled(crates.result, byCrate));

  return (
    <ShopFloorView
      crates={crates.result}
      arrivals={arrivals.result}
      search={search.result}
      text={text}
      active={active}
      arrivalYear={ARRIVAL_YEAR}
      chips={chips}
      crateRecords={byCrate}
      spirits={spirits}
      featured={featured}
      featuredPhase={featuredPhaseNow}
      onText={setText}
      onChip={onChip}
      onRetryCrates={crates.load}
      onRetryCrate={loadCrate}
      onRetryArrivals={arrivals.load}
      onRetrySearch={search.load}
    />
  );
}

export interface ShopFloorViewProps {
  crates: Load<CrateSummary[]>;
  arrivals: Load<Arrivals>;
  search: Load<SearchResult>;
  text: string;
  /** The normalized, settled query, or null when nothing is being searched. */
  active: string | null;
  arrivalYear: number;
  /** The pressed chips. Defaults to "All". */
  chips?: ChipState;
  /** Each crate's records, by crate key. */
  crateRecords?: Readonly<Record<string, Load<ListItem[]>>>;
  /** The spirits cache and its observer. Without it no sleeve shows badges. */
  spirits?: UseSpirits;
  /** Tonight's record for the hero. Absent: the hero shows a bare record and no card. */
  featured?: FeaturedInfo | null;
  /** steady-floor R1: where tonight's record stands. Absent: ready with a featured record, none without. */
  featuredPhase?: FeaturedPhase;
  /** The Listening_Room's song ids. Absent: the real featured list. */
  featuredSongIds?: readonly string[];
  onText: (text: string) => void;
  onChip?: (press: ChipPress) => void;
  onRetryCrates: () => void;
  onRetryCrate?: (key: string) => void;
  onRetryArrivals: () => void;
  onRetrySearch: () => void;
}

function unit(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function two(n: number): string {
  return String(n).padStart(2, "0");
}

/** "January 1, 2027" without the year, for the nav. */
function monthDay(iso: string): string {
  return longDate(iso).replace(/, \d{4}$/, "");
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function scrollToId(id: string): void {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Days, hours, minutes and seconds to the next unlock, re-read once per second. */
function ArrivalCountdown({ targetMs, year }: { targetMs: number; year: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = countdown(now, targetMs);
  const words = `${unit(left.days, "day")}, ${unit(left.hours, "hour")}, ${unit(left.minutes, "minute")}, ${unit(left.seconds, "second")}`;
  if (left.arrived) {
    return (
      <p className="countdown countdown-arrived" role="timer">
        The class of {year} has arrived.
      </p>
    );
  }
  const cells: readonly [string, string][] = [
    [String(left.days), "days"],
    [two(left.hours), "hours"],
    [two(left.minutes), "minutes"],
    [two(left.seconds), "seconds"],
  ];
  return (
    <div className="countdown" role="timer">
      <p className="visually-hidden">Opens in {words}</p>
      <div className="countdown-cells" aria-hidden="true">
        {cells.map(([n, label]) => (
          <div className="countdown-cell" key={label}>
            <div className="countdown-n">{n}</div>
            <div className="countdown-u">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** first-load R3: hovering or focusing anything that opens a record page starts loading that page's chunk. */
const prefetchRecord = (): void => prefetchRoute("record");
const prefetchSeance = (): void => prefetchRoute("seance");

/** The sleeve's card: the sleeve, a Preview button on a cleared record, the title as the link, artist and year, spirits. */
function PreviewButton({ id, title }: { id: string; title: string }) {
  const [failure, setFailure] = useState<string | null>(null);
  const press = (): void => {
    setFailure(null);
    void preview.press(id, { title, onFailure: setFailure });
  };
  return (
    <>
      <button
        type="button"
        className="preview-btn"
        aria-label={`Preview ${title.trim() === "" ? "this record" : title} for 15 seconds`}
        onClick={press}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" focusable="false">
          <path d="M5 3.5v11l9-5.5z" fill="currentColor" />
        </svg>
      </button>
      {failure !== null ? (
        <p className="preview-msg" role="status">
          {failure}
        </p>
      ) : null}
    </>
  );
}

function SleeveCard({
  entry,
  kinds,
  catalogNumber,
  observeRef,
}: {
  entry: Entry;
  kinds: readonly string[] | undefined;
  catalogNumber?: string | null | undefined;
  observeRef?: Ref<HTMLLIElement>;
}) {
  const { item, crate } = entry;
  const sealed = item.status === "arriving";
  return (
    <li className={`card-item${sealed ? " card-sealed" : ""}`} ref={observeRef} onPointerEnter={prefetchRecord} onFocus={prefetchRecord}>
      <div className="sleeve-wrap">
        <Sleeve record={item} crate={crate} catalogNumber={catalogNumber} />
        {sealed ? null : <PreviewButton id={item.id} title={item.title} />}
      </div>
      <h3 className="card-title">
        <a className="card-link" href={recordHash(item.id)}>
          {item.title}
        </a>
      </h3>
      <p className="card-meta">
        {item.artist}
        {item.year > 0 ? ` · ${item.year}` : ""}
      </p>
      {kinds !== undefined && kinds.length > 0 ? (
        <ul className="badges" aria-label="Spirits">
          {kinds.map((kind) => (
            <li key={kind}>
              <SpiritBadge kind={kind} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The big 78 beside the hero: grooves, sheen, a drawn label, and a faint glow above it. */
function HeroRecord({ featured }: { featured: FeaturedInfo | null }) {
  const spec = sleeveSpec(featured?.id ?? "", featured?.crate);
  return (
    <div className="hero-record-wrap">
      <div className="hero-record">
        <div className="hero-ecto glow-pulse" aria-hidden="true" />
        <div
          className="hero-disc"
          role="img"
          aria-label={featured === null ? "A 78 rpm record" : `A 78 rpm record of ${featured.title}`}
          style={{ "--sleeve-tint": `var(--${spec.crateToken})` } as CSSProperties}
        >
          <div className="hero-sheen" aria-hidden="true" />
          {featured === null ? null : (
            <div className="hero-label">
              <RecordLabel catalogNumber={featured.catalogShort} title={featured.title} artist={featured.performers} size="large" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ShopFloorView(props: ShopFloorViewProps) {
  const { crates, arrivals, search, text, active, arrivalYear, onText } = props;
  const chips = props.chips ?? NO_CHIPS;
  const crateRecords = props.crateRecords ?? {};
  const spirits = props.spirits;
  const featured = props.featured ?? null;
  const onChip = props.onChip ?? (() => {});
  const kindsOf = spirits?.kindsOf ?? (() => undefined);
  const catalogOf = spirits?.catalogOf ?? (() => undefined);
  const crateList = crates.state === "ready" ? crates.value : [];
  const sealed = arrivals.state === "ready" ? arrivals.value.records : [];
  // /api/arrivals items carry the style name ("Hot Jazz"), not the crate key. /api/crates has both.
  const keyByName = new Map(crateList.map((c) => [c.name, c.crate] as const));
  const stemPressed = chips.stems.length > 0;
  const checking = stemPressed && spirits?.snapshot.outstanding === true;
  const checkingText = spirits === undefined ? null : spiritsStatusText(spirits.snapshot, stemPressed);

  // The shelf holds the records that are free today; the sealed ones wait in the arriving band above it.
  const allEntries = entriesOf(crateList, crateRecords).filter((e) => e.item.status === "cleared");
  const listed = visibleEntries(allEntries, chips, kindsOf);
  const crateStates = crateList.map((c) => ({ summary: c, load: crateRecords[c.crate] ?? ({ state: "loading" } as const) }));
  const stillLoading = crateStates.some((c) => c.load.state === "loading");
  const failedCrates = crateStates.filter((c) => c.load.state === "error");

  const searchEntries: Entry[] =
    search.state === "ready" ? search.value.records.map((item) => ({ item, crate: keyByName.get(item.style) ?? "" })) : [];
  const searchListed = visibleEntries(searchEntries, chips, kindsOf);

  const card = (e: Entry) => (
    <SleeveCard
      key={e.item.id}
      entry={e}
      kinds={kindsOf(e.item.id)}
      catalogNumber={catalogOf(e.item.id)}
      observeRef={spirits?.observe(e.item) as Ref<HTMLLIElement> | undefined}
    />
  );

  const clearedCount = allEntries.filter((e) => e.item.status === "cleared").length;
  const unlockAt = nextUnlockMs(
    sealed.flatMap((r) => (r.freeOn === undefined ? [] : [r.freeOn])),
    arrivalYear,
  );
  const unlockDate = isoOf(unlockAt);
  // The class is named by its recording year (1926 unlocks on January 1, 2027), not by the unlock year.
  const recordingClass = classYear(
    sealed.map((r) => r.year),
    new Date(unlockAt).getUTCFullYear(),
  );
  const moreSealed = Math.max(0, sealed.length - SEALED_SHOWN);
  const age = new Date().getUTCFullYear() - LAUNCH_YEAR;
  const freeSince = longDate(`${LAUNCH_YEAR + 101}-01-01`);
  const spiritsKnown = featured !== null && featured.kinds.length > 0;
  // steady-floor: the hero and the arriving band hold their boxes from the first render (lib/featured.ts phases).
  const phase: FeaturedPhase = featured !== null ? "ready" : (props.featuredPhase === "waiting" ? "waiting" : "none");
  const arrivalsNow = arrivalsPhase(arrivals);

  return (
    <div className="shop">
      <Dust />
      <header className="floor-head">
        <div className="floor-head-in">
          <a className="brand" href={FLOOR_HASH}>
            <RecordMark />
            <span className="wordmark">Gramophantom</span>
          </a>
          <nav className="floor-nav" aria-label="Main">
            <button type="button" className="nav-link nav-current" onClick={() => scrollToId("crates")}>
              The crates
            </button>
            {/* steady-floor R2.2: always here, so the nav does not grow (and wrap) when the arrivals load. */}
            <button type="button" className="nav-link" onClick={() => scrollToId("arriving")}>
              Arriving {monthDay(unlockDate)}
            </button>
            <button type="button" className="nav-link" onClick={() => scrollToId("why-free")}>
              Why it&rsquo;s free
            </button>
          </nav>
          <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
            <label className="visually-hidden" htmlFor="shop-search">
              Look for a record
            </label>
            <input
              id="shop-search"
              className="search-input"
              type="search"
              maxLength={MAX_QUERY_UNITS}
              autoComplete="off"
              placeholder={`Search ${LAUNCH_YEAR}: artist, title or style`}
              value={text}
              onChange={(e) => onText(e.target.value)}
            />
          </form>
        </div>
      </header>

      <main className="floor">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy" aria-busy={phase === "waiting" ? true : undefined}>
            <p className="kicker caps">
              Free since {freeSince} · {age} years old
            </p>
            <h1 className="hero-title" id="hero-title">
              The records of {LAUNCH_YEAR} are free.
              <br />
              <em>Come raise their spirits.</em>
            </h1>
            <p className="hero-intro">
              Every record in this shop entered the US public domain this year. Drop the needle, split a record into its voice and instruments,
              and play them from your keyboard. Every download carries the proof of why it&rsquo;s free.
            </p>
            <div className="hero-actions">
              {/* steady-floor R1: until tonight's record is known, dim inert shapes hold the two brass controls' boxes. */}
              {featured === null ? (
                <>
                  <span className={`btn btn-brass ${phase === "waiting" ? "btn-wait" : "btn-gone"}`} aria-hidden="true">
                    Hear it built
                  </span>
                  <span className={`btn btn-brass ${phase === "waiting" ? "btn-wait" : "btn-gone"}`} aria-hidden="true">
                    Summon tonight&rsquo;s spirits
                  </span>
                </>
              ) : null}
              {featured !== null ? (
                <button
                  type="button"
                  className="btn btn-brass"
                  onClick={() => hearItBuilt(featured)}
                  onPointerEnter={spiritsKnown ? prefetchSeance : prefetchRecord}
                  onFocus={spiritsKnown ? prefetchSeance : prefetchRecord}
                >
                  Hear it built
                </button>
              ) : null}
              {featured !== null ? (
                <a
                  className="btn btn-brass"
                  href={spiritsKnown ? seanceHash(featured.id) : recordHash(featured.id)}
                  onPointerEnter={spiritsKnown ? prefetchSeance : prefetchRecord}
                  onFocus={spiritsKnown ? prefetchSeance : prefetchRecord}
                >
                  Summon tonight&rsquo;s spirits
                </a>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => scrollToId("crates")}>
                Browse the crates
              </button>
            </div>
            {featured === null ? (
              <aside className="tonight tonight-quiet" aria-label="Tonight">
                <div className="tonight-tag caps" aria-hidden="true">
                  Tonight
                </div>
                <div className="tonight-body">
                  <p className="tonight-title">{phase === "waiting" ? TONIGHT_WAITING : TONIGHT_NONE}</p>
                  <p className="tonight-line" aria-hidden="true">
                    {"\u00a0"}
                  </p>
                  <div className="badges" aria-hidden="true" />
                </div>
              </aside>
            ) : null}
            {featured !== null ? (
              <aside className="tonight" aria-label="Tonight">
                <div className="tonight-tag caps" aria-hidden="true">
                  Tonight
                </div>
                <div className="tonight-body">
                  <h2 className="tonight-title" title={featured.title}>
                    <a href={recordHash(featured.id)} onPointerEnter={prefetchRecord} onFocus={prefetchRecord}>
                      {featured.title}
                    </a>
                  </h2>
                  <p className="tonight-line">
                    {[
                      featured.performers,
                      featured.catalog,
                      featured.recorded !== null && featured.recorded !== "" ? `recorded ${longDate(featured.recorded)}` : null,
                    ]
                      .filter((s): s is string => s !== null && s !== "")
                      .join(" · ")}
                  </p>
                  {spiritsKnown ? (
                    <ul className="badges" aria-label="Spirits">
                      {featured.kinds.map((kind) => (
                        <li key={kind}>
                          <SpiritBadge kind={kind} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="badges" aria-hidden="true" />
                  )}
                </div>
              </aside>
            ) : null}
          </div>
          <HeroRecord featured={featured} />
        </section>

        {active === null ? (
          <section className="arriving" id="arriving" aria-labelledby="arr-h" aria-busy={arrivalsNow === "waiting" ? true : undefined}>
            <div className="arriving-in">
              <div className="arriving-copy">
                <h2 id="arr-h" className="band-title">
                  {classHeading(recordingClass)}
                </h2>
                <ArrivalCountdown targetMs={unlockAt} year={recordingClass} />
                {arrivalsNow === "ready" ? (
                  <p className="arriving-line">
                    {sealed.length} sealed {sealed.length === 1 ? "record unseals itself" : "records unseal themselves"} on {longDate(unlockDate)}, the day{" "}
                    {sealed.length === 1 ? "it turns" : "they turn"} free in the US. Nobody has to press a button.
                  </p>
                ) : (
                  <p className="arriving-line arriving-quiet">
                    {arrivalsNow === "waiting" ? SHELF_WAITING : arrivalsNow === "none" ? SHELF_NONE : SHELF_ERROR}
                  </p>
                )}
              </div>
              {arrivalsNow === "ready" ? (
                <ul className="sealed-grid">
                  {sealed.slice(0, SEALED_SHOWN).map((item) => (
                    <SleeveCard key={item.id} entry={{ item, crate: keyByName.get(item.style) ?? "" }} kinds={undefined} />
                  ))}
                  {moreSealed > 0 ? (
                    <li className="sealed-more">
                      <p>and {moreSealed} more</p>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <ul className={`sealed-grid${arrivalsNow === "waiting" ? "" : " shelf-gone"}`} aria-hidden="true">
                  {Array.from({ length: SEALED_SHOWN }, (_, i) => (
                    <li key={i} className="card-item card-sealed card-wait">
                      <div className="sleeve-wrap">
                        <div className="sleeve sleeve-sealed">
                          <div className="sleeve-paper" />
                        </div>
                      </div>
                      <p className="card-title">{"\u00a0"}</p>
                      <p className="card-meta">{"\u00a0"}</p>
                    </li>
                  ))}
                  <li className="sealed-more" />
                </ul>
              )}
            </div>
          </section>
        ) : null}

        {/* song-sharing 9.3, 9.4: renders its own section only when a featured song loads; nothing, and no wrapper, otherwise. */}
        {active === null ? <ListeningRoom {...(props.featuredSongIds ? { ids: props.featuredSongIds } : {})} /> : null}

        <section className="crates" id="crates" aria-labelledby="crates-h">
          <div className="crates-head">
            <h2 id="crates-h" className="band-title">
              The crates
            </h2>
            <p className="crates-credit">
              {crates.state === "ready" && !stillLoading ? `${clearedCount} records free today · ` : ""}audio from UCSB Library&rsquo;s Discography of
              American Historical Recordings
            </p>
          </div>

          {crates.state === "loading" ? (
            <p className="shop-note" role="status">
              Lighting the candles…
            </p>
          ) : null}
          {crates.state === "error" ? (
            <p className="shop-note" role="alert">
              The door is stuck and the lamps will not light.{" "}
              <button type="button" className="link-button" onClick={props.onRetryCrates}>
                Try again
              </button>
            </p>
          ) : null}

          {crates.state === "ready" ? (
            <>
              <div className="chips crate-chips" role="group" aria-label="Crates">
                <button type="button" className="chip chip-all" aria-pressed={allPressed(chips)} onClick={() => onChip({ type: "all" })}>
                  Every crate
                </button>
                {crateList.map((c) => (
                  <button
                    key={c.crate}
                    type="button"
                    className="chip chip-crate"
                    style={{ "--chip-dot": `var(--${sleeveSpec("", c.crate).crateToken})` } as CSSProperties}
                    aria-pressed={chips.crate === c.crate}
                    onClick={() => onChip({ type: "crate", key: c.crate })}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
              <div className="chips spirit-chips" role="group" aria-label="Spirit filters">
                <span className="chips-label" aria-hidden="true">
                  Spirits:
                </span>
                {STEM_CHIPS.map(({ chip, label }) => (
                  <button key={chip} type="button" className="chip chip-spirit" aria-pressed={chips.stems.includes(chip)} onClick={() => onChip({ type: "stem", chip })}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="spirits-status shop-note" role="status">
                {checkingText}
              </p>
            </>
          ) : null}

          {active !== null ? (
            <section className="results" aria-label="Search results">
              {search.state === "loading" ? (
                <p className="shop-note" role="status">
                  Searching the shelves…
                </p>
              ) : null}
              {search.state === "error" ? (
                <p className="shop-note" role="alert">
                  The shelves are too dark to search just now.{" "}
                  <button type="button" className="link-button" onClick={props.onRetrySearch}>
                    Try again
                  </button>
                </p>
              ) : null}
              {search.state === "ready" && searchEntries.length === 0 ? (
                <p className="shop-note" role="status">
                  Nothing on the shelves matches &ldquo;{active}&rdquo;.
                </p>
              ) : null}
              {search.state === "ready" && searchEntries.length > 0 && searchListed.length === 0 && !checking ? (
                <p className="shop-note" role="status">
                  Nothing on the shelves matches &ldquo;{active}&rdquo; with the chips pressed.
                </p>
              ) : null}
              {searchListed.length > 0 ? <ul className="grid">{searchListed.map(card)}</ul> : null}
            </section>
          ) : null}

          {active === null ? (
            <>
              {failedCrates.map(({ summary }) => (
                <p key={summary.crate} className="shop-note" role="alert">
                  The {summary.name} crate would not open.{" "}
                  <button type="button" className="link-button" onClick={() => props.onRetryCrate?.(summary.crate)}>
                    Try again
                  </button>
                </p>
              ))}
              {crates.state === "ready" && stillLoading ? (
                <p className="shop-note" role="status">
                  Flipping through the crates…
                </p>
              ) : null}
              {listed.length > 0 ? <ul className="grid">{listed.map(card)}</ul> : null}
              {crates.state === "ready" && !stillLoading && listed.length === 0 && !checking ? (
                <p className="shop-note" role="status">
                  Nothing on the shelves matches the chips pressed.
                </p>
              ) : null}
              {arrivals.state === "error" ? (
                <p className="shop-note" role="alert">
                  The shelf of arriving records is out of reach.{" "}
                  <button type="button" className="link-button" onClick={props.onRetryArrivals}>
                    Try again
                  </button>
                </p>
              ) : null}
            </>
          ) : null}
        </section>

        <section className="why" id="why-free" aria-labelledby="why-h">
          <h2 id="why-h" className="band-title">
            Why it&rsquo;s free
          </h2>
          <p className="why-lead">
            A record is downloadable only when both the recording and the song are public domain in the US on the date asked. Each record page shows its
            own evidence. These are the rules we apply.
          </p>
          <div className="why-rules">
            <div className="why-rule">
              <h3 className="caps">The recording</h3>
              <p>{RULE_TEXT["1923-1946"]}</p>
            </div>
            <div className="why-rule">
              <h3 className="caps">The song</h3>
              <p>{RULE_TEXT["song-term"]}</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="shop-foot">
        <p>
          Audio courtesy of{" "}
          <a href="https://adp.library.ucsb.edu/" rel="noreferrer">
            UCSB Library&rsquo;s Discography of American Historical Recordings
          </a>
          .
        </p>
        <p>Public domain in the US on today&rsquo;s date. Our reading of US law, not legal advice. Outside the US, a song may still be protected.</p>
      </footer>
    </div>
  );
}
