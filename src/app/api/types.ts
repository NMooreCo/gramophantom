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

/** The sleeve block of GET /api/records/:id. */
export interface RecordSleeve {
  title: string;
  performers: string;
  personnel: string[];
  year: number;
  label: string | null;
  catalogNumber: string | null;
  recorded: string | null;
  /** The crate key, which chooses the motif. */
  crate: string;
}

/** One published stem listed by GET /api/records/:id. Only a cleared record has any. */
export interface StemInfo {
  kind: string;
  format: string;
  bytes: number;
  /** Always a same-origin path under /audio/. */
  url: string;
  /** The stem's tempo in beats per minute, when the pipeline measured one. */
  tempoBpm?: number;
  /** Beat times in seconds: 2 to 20,000 finite numbers, 0 or more, strictly increasing. */
  beats?: number[];
  /** 1 to 16 loop points, each ending after it starts. */
  loopPoints?: LoopPoint[];
  /** The stem's musical key, such as "C minor -18c": sharps only, signed whole cents from -50 to +50. */
  musicalKey?: string;
}

/** A loop the pipeline found in a stem, in seconds. */
export interface LoopPoint {
  startSec: number;
  endSec: number;
}

/** A stem the quality check kept back. Only the kind is ever sent. */
export interface WithheldStem {
  kind: string;
}

/** The rights block of GET /api/records/:id. */
export interface RecordRights {
  rule: { recording: string | null; song: string | null };
  freeOn: string | null;
  reason: string;
  evaluatedOn: string;
}

/** One piece of dated evidence behind a rights fact, as stored. */
export interface EvidenceItem {
  url: string;
  quote: string;
  kind: string;
}

/** The evidence for one side of the rights question (the recording's issue, or the song). */
export interface SideEvidence {
  items: EvidenceItem[];
  notes: string | null;
}

/** The evidence block of GET /api/records/:id, read for display only. Absent or malformed: not shown. */
export interface RecordEvidence {
  issue: SideEvidence;
  song: SideEvidence & { composers: string[] };
}

/** GET /api/search?q=. */
export interface SearchResult {
  query: string;
  records: ListItem[];
}

/**
 * GET /api/records/:id, reduced to what the shop reads. The evidence block is not read here.
 */
export interface RecordDetail extends ListItem {
  sleeve: RecordSleeve;
  credit: string;
  archiveCredit: { text: string; url: string | null };
  /** Present only when an approved bio exists. */
  bio?: { text: string; sources: string[] };
  /** Present only for a cleared record. */
  stems?: StemInfo[];
  /** Stems that failed the quality check. Present only when the API sends it. */
  withheld?: WithheldStem[];
  /** Present when the API sends its rights block. */
  rights?: RecordRights;
  /** Present when the API sends its evidence block and it reads cleanly. */
  evidence?: RecordEvidence;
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
