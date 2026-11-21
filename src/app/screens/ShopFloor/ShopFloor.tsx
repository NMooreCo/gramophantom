import { api } from "../../api/index.js";
import { Dust } from "../../components/Dust.js";
import { Sleeve } from "../../components/Sleeve.js";
import { recordHash } from "../../lib/route.js";
import { longDate, nextArrivalYear } from "../../lib/text.js";
import { Crate } from "./Crate.js";
import { useLoad } from "../../lib/useLoad.js";
import "./shop.css";

// The shop floor: a record shop at midnight, seen from just inside the door.
// Everything shown here comes from the Worker's /api routes.

const ARRIVAL_YEAR = nextArrivalYear(new Date());

export function ShopFloor() {
  const crates = useLoad((signal) => api.crates(signal), true);
  const arrivals = useLoad((signal) => api.arrivals(ARRIVAL_YEAR, signal), true);
  const sealed = arrivals.result.state === "ready" ? arrivals.result.value.records : [];
  // /api/arrivals items carry the style name ("Hot Jazz"), not the crate key. /api/crates has both.
  const keyByName = new Map(crates.result.state === "ready" ? crates.result.value.map((c) => [c.name, c.crate] as const) : []);

  return (
    <div className="shop">
      <Dust />
      <header className="door">
        <p className="door-sign">Open all night</p>
        <h1 className="shop-title">Gramophantom</h1>
        <p className="door-line">A record shop after midnight. Every record on these tables is public domain in the US.</p>
      </header>

      <main className="floor">
        {crates.result.state === "loading" ? (
          <p className="shop-note" role="status">
            Lighting the candles…
          </p>
        ) : null}
        {crates.result.state === "error" ? (
          <p className="shop-note" role="alert">
            The door is stuck and the lamps will not light.{" "}
            <button type="button" className="link-button" onClick={crates.load}>
              Try again
            </button>
          </p>
        ) : null}
        {crates.result.state === "ready" ? (
          <div className="tables">
            {crates.result.value.map((summary, i) => (
              <Crate key={summary.crate} summary={summary} index={i} />
            ))}
          </div>
        ) : null}

        {sealed.length > 0 ? (
          <section className="shelf" aria-labelledby="shelf-title">
            <h2 className="shelf-title" id="shelf-title">
              Arriving {longDate(`${ARRIVAL_YEAR}-01-01`)}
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
