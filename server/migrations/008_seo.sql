-- SEO tools: redirects for moved pages, and a log of addresses visitors
-- (or other sites' links) asked for that do not exist.
CREATE TABLE IF NOT EXISTS seo_redirects (
  id TEXT PRIMARY KEY,
  from_path TEXT NOT NULL UNIQUE,
  to_path TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 301 CHECK (status IN (301, 302)),
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS seo_not_found (
  path TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 1,
  referrer TEXT NOT NULL DEFAULT '',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS seo_not_found_seen_idx ON seo_not_found(last_seen_at);
