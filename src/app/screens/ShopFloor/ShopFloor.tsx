import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { api } from "../../api/index.js";
import type { Arrivals, CrateSummary, ListItem, SearchResult } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Motif } from "../../components/Motif.js";
import { Sleeve } from "../../components/Sleeve.js";
import { SpiritBadge } from "../../components/SpiritBadge.js";
import { preview } from "../../engine/preview.js";
import { allPressed, listRecords, pressChip } from "../../lib/chips.js";
import type { ChipPress, ChipRecord, ChipState, StemChip } from "../../lib/chips.js";
import { arrivalTargetMs, countdown } from "../../lib/countdown.js";
import { recordHash } from "../../lib/route.js";
import { MAX_QUERY_UNITS, normalizeQuery } from "../../lib/search.js";
import { sleeveSpec } from "../../lib/sleeve.js";
import { longDate, nextArrivalYear } from "../../lib/text.js";
import { useLoad } from "../../lib/useLoad.js";
import type { Load } from "../../lib/useLoad.js";
import { spiritsStatusText, useSpirits } from "../../lib/useSpirits.js";
import type { UseSpirits } from "../../lib/useSpirits.js";
import "./shop.css";

// The shop floor: a compact header, a chip bar, one grid of sleeves and the arrivals shelf.
// Everything shown here comes from the Worker's /api routes.

const ARRIVAL_YEAR = nextArrivalYear(new Date());
const SEARCH_DEBOUNCE_MS = 500;
const NO_CHIPS: ChipState = { crate: null, stems: [] };
const STEM_CHIPS: readonly { chip: StemChip; label: string }[] = [
  { chip: "voice", label: "Has voice" },
  { chip: "band", label: "Has band" },
  { chip: "instrumental", label: "Instrumental" },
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

/** Days, hours, minutes and seconds to the arrivals, re-read once per second. */
function ArrivalCountdown({ year }: { year: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = countdown(now, arrivalTargetMs(year));
  const words = `${unit(left.days, "day")}, ${unit(left.hours, "hour")}, ${unit(left.minutes, "minute")}, ${unit(left.seconds, "second")}`;
  return (
    <p className="countdown" role="timer">
      {left.arrived ? `The class of ${year} has arrived. ` : "Opens in "}
      {words}
    </p>
  );
}

/** The sleeve link, with a Preview button on a cleared record. */
function PreviewSlot({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const [failure, setFailure] = useState<string | null>(null);
  const press = (): void => {
    setFailure(null);
    void preview.press(id, { title, onFailure: setFailure });
  };
  return (
    <>
      <div className="sleeve-wrap">
        {children}
        <button type="button" className="preview-btn" aria-label={`Preview ${title.trim() === "" ? "this record" : title}`} onClick={press}>
          Preview
        </button>
      </div>
      <p className="preview-msg" role="status">
        {failure}
      </p>
    </>
  );
}

function SleeveCard({ entry, kinds, observeRef }: { entry: Entry; kinds: readonly string[] | undefined; observeRef?: Ref<HTMLLIElement> }) {
  const { item, crate } = entry;
  const link = (
    <a className="sleeve-link" href={recordHash(item.id)}>
      <Sleeve record={item} crate={crate} />
    </a>
  );
  return (
    <li className="card-item" ref={observeRef}>
      {item.status === "arriving" ? (
        <div className="sleeve-wrap">{link}</div>
      ) : (
        <PreviewSlot id={item.id} title={item.title}>
          {link}
        </PreviewSlot>
      )}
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

export function ShopFloorView(props: ShopFloorViewProps) {
  const { crates, arrivals, search, text, active, arrivalYear, onText } = props;
  const chips = props.chips ?? NO_CHIPS;
  const crateRecords = props.crateRecords ?? {};
  const spirits = props.spirits;
  const onChip = props.onChip ?? (() => {});
  const kindsOf = spirits?.kindsOf ?? (() => undefined);
  const crateList = crates.state === "ready" ? crates.value : [];
  const sealed = arrivals.state === "ready" ? arrivals.value.records : [];
  // /api/arrivals items carry the style name ("Hot Jazz"), not the crate key. /api/crates has both.
  const keyByName = new Map(crateList.map((c) => [c.name, c.crate] as const));
  const stemPressed = chips.stems.length > 0;
  const checking = stemPressed && spirits?.snapshot.outstanding === true;
  const checkingText = spirits === undefined ? null : spiritsStatusText(spirits.snapshot, stemPressed);

  const listed = visibleEntries(entriesOf(crateList, crateRecords), chips, kindsOf);
  const crateStates = crateList.map((c) => ({ summary: c, load: crateRecords[c.crate] ?? ({ state: "loading" } as const) }));
  const stillLoading = crateStates.some((c) => c.load.state === "loading");
  const failedCrates = crateStates.filter((c) => c.load.state === "error");

  const searchEntries: Entry[] =
    search.state === "ready" ? search.value.records.map((item) => ({ item, crate: keyByName.get(item.style) ?? "" })) : [];
  const searchListed = visibleEntries(searchEntries, chips, kindsOf);

  const pressedCrate = chips.crate === null ? undefined : crateList.find((c) => c.crate === chips.crate);
  const card = (e: Entry) => (
    <SleeveCard key={e.item.id} entry={e} kinds={kindsOf(e.item.id)} observeRef={spirits?.observe(e.item) as Ref<HTMLLIElement> | undefined} />
  );

  return (
    <div className="shop">
      <Dust />
      <header className="floor-head">
        <div className="floor-brand">
          <h1 className="wordmark">Gramophantom</h1>
          <p className="promise">A record shop after midnight. Every record on these tables is public domain in the US.</p>
        </div>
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
            placeholder="Artist, title or style"
            value={text}
            onChange={(e) => onText(e.target.value)}
          />
        </form>
      </header>

      <main className="floor">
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
            <div className="chips" role="group" aria-label="Filter the shelves">
              <button type="button" className="chip" aria-pressed={allPressed(chips)} onClick={() => onChip({ type: "all" })}>
                All
              </button>
              {crateList.map((c) => (
                <button key={c.crate} type="button" className="chip" aria-pressed={chips.crate === c.crate} onClick={() => onChip({ type: "crate", key: c.crate })}>
                  {c.name}
                </button>
              ))}
              {STEM_CHIPS.map(({ chip, label }) => (
                <button key={chip} type="button" className="chip" aria-pressed={chips.stems.includes(chip)} onClick={() => onChip({ type: "stem", chip })}>
                  {label}
                </button>
              ))}
            </div>
            <p className="spirits-status shop-note" role="status">
              {checkingText}
            </p>
          </>
        ) : null}

        {pressedCrate !== undefined ? (
          <div className="crate-banner">
            <svg
              className="crate-motif"
              viewBox="-40 -40 80 80"
              aria-hidden="true"
              focusable="false"
              style={{ color: `var(--${sleeveSpec("", pressedCrate.crate).crateToken})` }}
            >
              <Motif crate={pressedCrate.crate} />
            </svg>
            <h2 className="crate-name">{pressedCrate.name}</h2>
          </div>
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
            {sealed.length > 0 ? (
              <section className="shelf" aria-labelledby="shelf-title">
                <h2 className="shelf-title" id="shelf-title">
                  Arriving {longDate(`${arrivalYear}-01-01`)}
                </h2>
                <ArrivalCountdown year={arrivalYear} />
                <p className="shelf-line">Sealed until their date. The sleeves stay shut.</p>
                <ul className="grid">
                  {sealed.map((item) => (
                    <SleeveCard key={item.id} entry={{ item, crate: keyByName.get(item.style) ?? "" }} kinds={undefined} />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : null}
      </main>

      <footer className="shop-foot">
        <p>Public domain in the US on today&rsquo;s date. Our reading of US law, not legal advice.</p>
        <p>
          Transfers from the{" "}
          <a href="https://adp.library.ucsb.edu/" rel="noreferrer">
            UCSB Library&rsquo;s Discography of American Historical Recordings
          </a>
          .
        </p>
      </footer>
    </div>
  );
}
