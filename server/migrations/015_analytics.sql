-- Site analytics, kept as daily totals only. No individual visit, address or person is stored.
CREATE TABLE IF NOT EXISTS analytics_site_daily (
  day TEXT PRIMARY KEY,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS analytics_pages_daily (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
-- kind is one of: source (direct, search, social, ai, referral), referrer (a site name),
-- device (desktop, tablet, phone), browser.
CREATE TABLE IF NOT EXISTS analytics_dimensions_daily (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, value)
);
CREATE TABLE IF NOT EXISTS analytics_posts_daily (
  day TEXT NOT NULL,
  post_id TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, post_id)
);
CREATE INDEX IF NOT EXISTS analytics_posts_post_idx ON analytics_posts_daily(post_id);
