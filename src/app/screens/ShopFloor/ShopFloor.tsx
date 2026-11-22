import { useEffect, useState } from "react";
import { api } from "../../api/index.js";
import type { Arrivals, CrateSummary, SearchResult } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Sleeve } from "../../components/Sleeve.js";
import { recordHash } from "../../lib/route.js";
import { MAX_QUERY_UNITS, normalizeQuery } from "../../lib/search.js";
import { longDate, nextArrivalYear } from "../../lib/text.js";
import { Crate } from "./Crate.js";
import { useLoad } from "../../lib/useLoad.js";
import type { Load } from "../../lib/useLoad.js";
import "./shop.css";

// The shop floor: a record shop at midnight, seen from just inside the door.
// Everything shown here comes from the Worker's /api routes.

const ARRIVAL_YEAR = nextArrivalYear(new Date());
const SEARCH_DEBOUNCE_MS = 500;

/** Sends the search only when there is a non-empty query. An empty or space-only query sends nothing. */
export function startSearch(active: string | null, run: () => void): void {
  if (active !== null) run();
}

export function ShopFloor() {
  const crates = useLoad((signal) => api.crates(signal), true);
  const arrivals = useLoad((signal) => api.arrivals(ARRIVAL_YEAR, signal), true);
  const [text, setText] = useState("");
  const [settled, setSettled] = useState("");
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
  return (
    <ShopFloorView
      crates={crates.result}
      arrivals={arrivals.result}
      search={search.result}
      text={text}
      active={active}
      arrivalYear={ARRIVAL_YEAR}
      onText={setText}
      onRetryCrates={crates.load}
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
  onText: (text: string) => void;
  onRetryCrates: () => void;
  onRetryArrivals: () => void;
  onRetrySearch: () => void;
}

export function ShopFloorView(props: ShopFloorViewProps) {
  const { crates, arrivals, search, text, active, arrivalYear, onText } = props;
  const sealed = arrivals.state === "ready" ? arrivals.value.records : [];
  // /api/arrivals items carry the style name ("Hot Jazz"), not the crate key. /api/crates has both.
  const keyByName = new Map(crates.state === "ready" ? crates.value.map((c) => [c.name, c.crate] as const) : []);

  return (
    <div className="shop">
      <Dust />
      <header className="door">
        <p className="door-sign">Open all night</p>
        <h1 className="shop-title">Gramophantom</h1>
        <p className="door-line">A record shop after midnight. Every record on these tables is public domain in the US.</p>
      </header>

      <main className="floor">
        <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
          <label className="search-label" htmlFor="shop-search">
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
            {search.state === "ready" && search.value.records.length === 0 ? (
              <p className="shop-note" role="status">
                Nothing on the shelves matches &ldquo;{active}&rdquo;.
              </p>
            ) : null}
            {search.state === "ready" && search.value.records.length > 0 ? (
              <ul className="shelf-row">
                {search.value.records.map((record) => (
                  <li key={record.id} className="shelf-item">
                    <a className="sleeve-link" href={recordHash(record.id)}>
                      <Sleeve record={record} crate={keyByName.get(record.style) ?? ""} />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {active === null ? (
          <>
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
          <div className="tables">
            {crates.value.map((summary, i) => (
              <Crate key={summary.crate} summary={summary} index={i} />
            ))}
          </div>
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
            <p className="shelf-line">Sealed until their date. The sleeves stay shut.</p>
            <ul className="shelf-row">
              {sealed.map((record) => (
                <li key={record.id} className="shelf-item">
                  <a className="sleeve-link" href={recordHash(record.id)}>
                    <Sleeve record={record} crate={keyByName.get(record.style) ?? ""} />
                  </a>
                </li>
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
