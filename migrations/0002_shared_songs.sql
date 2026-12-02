-- Shared songs and the counters the abuse limits need. No change to any existing table.
-- project_text is the Canonical_Text; its limit is in bytes (UTF-8), not characters.

CREATE TABLE shared_songs (
  id           TEXT PRIMARY KEY
               CHECK (length(id) = 16 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
  project_text TEXT NOT NULL CHECK (length(CAST(project_text AS BLOB)) <= 262144),
  stored_at    INTEGER NOT NULL  -- ms since epoch, deps.now() at store time
);

-- One row per Visitor_Key per hour window. Rows are deleted once their hour has passed.
CREATE TABLE song_rate_limits (
  visitor_key  TEXT NOT NULL,
  window_start INTEGER NOT NULL, -- ms since epoch, start of the UTC hour
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (visitor_key, window_start)
);

-- One row per UTC day. Rows are deleted once the day has passed.
CREATE TABLE song_daily_counts (
  day   TEXT PRIMARY KEY,        -- "YYYY-MM-DD"
  count INTEGER NOT NULL DEFAULT 0
);

-- The salt that hashes a visitor's IP into a Visitor_Key. Exactly one row.
CREATE TABLE song_rate_salt (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  salt TEXT NOT NULL
);
