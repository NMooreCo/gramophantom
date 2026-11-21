// The shapes the Worker's /api routes return, as the app reads them.
// Written out here on purpose: the app never imports catalog code or catalog data.
// The source of truth is src/worker/routes/api.ts and src/catalog/listing.ts; client.ts
// checks every response against these shapes.

export interface CrateSummary {
  /** The URL key, for example "hot-jazz". */
  crate: string;
  /** The display name, for example "Hot Jazz". */
  name: string;
  /** Listed records in the crate, cleared and arriving together. */
  count: number;
}

export type RecordStatus = "cleared" | "arriving";

export interface ListItem {
  id: string;
  artist: string;
  title: string;
  year: number;
  style: string;
  status: RecordStatus;
  /** YYYY-MM-DD. Present when the record is arriving. */
  freeOn?: string;
  /** Present only for a mild content rating. */
  contentNote?: string;
}

export interface CrateContents {
  crate: string;
  name: string;
  records: ListItem[];
}

export interface Arrivals {
  year: number;
  records: ListItem[];
}
