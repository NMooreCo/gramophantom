-- Catalog schema. Dates are TEXT (YYYY-MM-DD). Booleans are INTEGER 0 or 1.
-- A fact that was not researched has both its value and confidence columns NULL.
-- CHECK constraints stand in for STRICT tables.

CREATE TABLE discs (
  id               TEXT PRIMARY KEY
                   CHECK (length(id) BETWEEN 1 AND 100 AND id NOT GLOB '*[^a-z0-9-]*'),
  label            TEXT,
  catalog_number   TEXT,
  issue_year       INTEGER CHECK (issue_year IS NULL OR (typeof(issue_year) = 'integer' AND issue_year BETWEEN 1800 AND 2100)),
  issue_year_conf  TEXT    CHECK (issue_year_conf IS NULL OR issue_year_conf IN ('high','medium','low')),
  is_us_issue      INTEGER CHECK (is_us_issue IS NULL OR is_us_issue IN (0,1)),
  is_us_issue_conf TEXT    CHECK (is_us_issue_conf IS NULL OR is_us_issue_conf IN ('high','medium','low')),
  issue_evidence_json TEXT NOT NULL,
  issue_notes      TEXT,
  us_issue_notes   TEXT,
  CHECK ((issue_year IS NULL) = (issue_year_conf IS NULL)),
  CHECK ((is_us_issue IS NULL) = (is_us_issue_conf IS NULL))
);

CREATE TABLE sides (
  id               TEXT PRIMARY KEY
                   CHECK (length(id) BETWEEN 1 AND 100 AND id NOT GLOB '*[^a-z0-9-]*'),
  disc_id          TEXT NOT NULL REFERENCES discs(id) ON DELETE CASCADE,
  position         INTEGER NOT NULL CHECK (position IN (0,1)),
  title            TEXT NOT NULL,
  performers       TEXT NOT NULL,
  personnel_json   TEXT NOT NULL,
  matrix           TEXT,
  recorded         TEXT,
  crate            TEXT NOT NULL CHECK (crate IN ('blues','hot-jazz','dance-band','old-time','stage-and-parlor')),
  vocal            INTEGER NOT NULL CHECK (vocal IN (0,1)),
  source_url       TEXT,
  source_url_conf  TEXT CHECK (source_url_conf IS NULL OR source_url_conf IN ('high','medium','low')),
  composers_json   TEXT NOT NULL,
  rights_year      INTEGER CHECK (rights_year IS NULL OR (typeof(rights_year) = 'integer' AND rights_year BETWEEN 1800 AND 2100)),
  rights_year_conf TEXT CHECK (rights_year_conf IS NULL OR rights_year_conf IN ('high','medium','low')),
  is_traditional      INTEGER CHECK (is_traditional IS NULL OR is_traditional IN (0,1)),
  is_traditional_conf TEXT CHECK (is_traditional_conf IS NULL OR is_traditional_conf IN ('high','medium','low')),
  vr_state         TEXT NOT NULL CHECK (vr_state IN ('unchecked','none','registered')),
  vr_year          INTEGER CHECK (vr_year IS NULL OR (typeof(vr_year) = 'integer' AND vr_year BETWEEN 1800 AND 2100)),
  vr_conf          TEXT CHECK (vr_conf IS NULL OR vr_conf IN ('high','medium','low')),
  song_evidence_json TEXT NOT NULL,
  song_notes       TEXT,
  rating           TEXT NOT NULL CHECK (rating IN ('none','mild','serious','pending')),
  content_note     TEXT,
  credit           TEXT NOT NULL,
  bio_text         TEXT,
  bio_sources_json TEXT,
  withdrawn        INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn IN (0,1)),
  UNIQUE (disc_id, position),
  CHECK ((source_url IS NULL) = (source_url_conf IS NULL)),
  CHECK ((rights_year IS NULL) = (rights_year_conf IS NULL)),
  CHECK ((is_traditional IS NULL) = (is_traditional_conf IS NULL)),
  CHECK ((vr_state = 'unchecked') = (vr_conf IS NULL)),
  CHECK ((vr_state = 'registered') = (vr_year IS NOT NULL)),
  CHECK ((bio_text IS NULL) = (bio_sources_json IS NULL))
);
CREATE INDEX sides_disc  ON sides(disc_id);
CREATE INDEX sides_crate ON sides(crate);

-- Stored result: a cache for the unlock log and for display, never an authority.
CREATE TABLE gate_results (
  side_id            TEXT PRIMARY KEY REFERENCES sides(id) ON DELETE CASCADE,
  status             TEXT NOT NULL CHECK (status IN ('cleared','locked')),
  recording_rule     TEXT,
  recording_free_on  TEXT,
  song_rule          TEXT,
  song_free_on       TEXT,
  lock_reason        TEXT,
  free_on            TEXT,
  reason             TEXT NOT NULL,
  evaluated_on       TEXT NOT NULL,
  CHECK ((status = 'cleared') = (lock_reason IS NULL))
);

CREATE TABLE stems (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  side_id       TEXT NOT NULL REFERENCES sides(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('original','clean','dust','voice','band')
                                     OR (kind GLOB 'instrument-*' AND kind NOT GLOB '*[^a-z0-9-]*')),
  format        TEXT NOT NULL CHECK (format IN ('wav','mp3')),
  r2_key        TEXT NOT NULL UNIQUE,
  bytes         INTEGER NOT NULL CHECK (bytes >= 0),
  sha256        TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  duration_sec  REAL,
  kbps          INTEGER,
  source_url    TEXT NOT NULL,
  model         TEXT,
  model_version TEXT,
  settings_json TEXT NOT NULL,
  quality_json  TEXT,
  status        TEXT NOT NULL CHECK (status IN ('published','withheld')),
  tempo_map_json   TEXT,
  musical_key      TEXT,
  loop_points_json TEXT,
  UNIQUE (side_id, kind, format),
  CHECK (r2_key = side_id || '/' || kind || '.' || format),
  CHECK (status <> 'published' OR (model IS NOT NULL AND model <> '' AND model_version IS NOT NULL AND model_version <> ''))
);
CREATE INDEX stems_side ON stems(side_id);

CREATE TABLE unlock_runs (
  run_date          TEXT PRIMARY KEY,
  evaluated         INTEGER NOT NULL,
  became_cleared    INTEGER NOT NULL,
  stayed_locked     INTEGER NOT NULL,
  failed            INTEGER NOT NULL,
  failed_sides_json TEXT NOT NULL
);
