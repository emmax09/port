-- SEO: a focus keyword per article and project, plus monitoring data
-- (daily score history and visits from search-engine and AI crawlers).
ALTER TABLE blog_posts ADD COLUMN focus_keyword TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN focus_keyword TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS seo_snapshots (
  day TEXT PRIMARY KEY,
  score INTEGER NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  good INTEGER NOT NULL DEFAULT 0,
  warnings INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS seo_crawls (
  day TEXT NOT NULL,
  bot TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  last_path TEXT NOT NULL DEFAULT '',
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (day, bot)
);
