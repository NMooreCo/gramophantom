import type { RecordDetail } from "../../api/index.js";
import { longDate, webUrl } from "../../lib/text.js";

// The sleeve's details, beside the deck. Everything comes from GET /api/records/:id; a field the
// API leaves out leaves its place out too.

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="detail-row">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Link({ href, children }: { href: string | null; children: React.ReactNode }) {
  const safe = webUrl(href);
  return safe === null ? <>{children}</> : <a href={safe} rel="noreferrer">{children}</a>;
}

export function Details({ record }: { record: RecordDetail }) {
  const { sleeve } = record;
  const sealed = record.status === "arriving";
  const showPerformers = sleeve.performers !== "" && sleeve.performers !== record.artist;
  const issue = [sleeve.label, sleeve.catalogNumber].filter((s): s is string => s !== null && s !== "").join(", ");

  return (
    <aside className="details" aria-label="About this record">
      <dl className="detail-list">
        <Row term="Artist">{record.artist}</Row>
        {showPerformers ? <Row term="Performers">{sleeve.performers}</Row> : null}
        {sleeve.personnel.length > 0 ? (
          <Row term="Players">
            <ul className="players">
              {sleeve.personnel.map((p, i) => (
                <li key={`${i}-${p}`}>{p}</li>
              ))}
            </ul>
          </Row>
        ) : null}
        <Row term="Issued">{sleeve.year}</Row>
        {sleeve.recorded !== null && sleeve.recorded !== "" ? <Row term="Recorded">{longDate(sleeve.recorded)}</Row> : null}
        {issue !== "" ? <Row term="On the disc">{issue}</Row> : null}
        {sealed && record.freeOn !== undefined ? <Row term="Arrives">{longDate(record.freeOn)}</Row> : null}
        <Row term="Credit">{record.credit}</Row>
        <Row term="Transfer from">
          <Link href={record.archiveCredit.url}>{record.archiveCredit.text}</Link>
        </Row>
      </dl>

      {sealed ? (
        <p className="seal-note">
          This sleeve stays sealed until its date. Until then there is nothing to play.
        </p>
      ) : (
        <p className="rights-line">Public domain in the US on today&rsquo;s date. Our reading of US law, not legal advice.</p>
      )}

      {record.contentNote !== undefined ? (
        <p className="sleeve-note detail-note">
          <span className="note-label">Content note.</span> {record.contentNote}
        </p>
      ) : null}

      {record.bio !== undefined ? (
        <section className="bio" aria-labelledby="bio-title">
          <h2 id="bio-title">About the music</h2>
          <p>{record.bio.text}</p>
          {record.bio.sources.length > 0 ? (
            <p className="bio-sources">
              Sources:{" "}
              {record.bio.sources.map((s, i) => (
                <span key={`${i}-${s}`}>
                  {i > 0 ? ", " : ""}
                  <Link href={s}>{webUrl(s) === null ? s : `source ${i + 1}`}</Link>
                </span>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}
    </aside>
  );
}
