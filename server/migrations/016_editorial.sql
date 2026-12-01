-- Editorial intelligence: search and analytics data pulled from Google, trending topics, scored
-- topic ideas, improvement tasks, reports and the social media queue. Everything here is additive.

-- Google Search Console, one row per page per day.
CREATE TABLE IF NOT EXISTS search_pages_daily (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  position_sum REAL NOT NULL DEFAULT 0,          -- position × impressions, so averages can be weighted
  PRIMARY KEY (day, page)
);
-- Google Search Console, one row per search phrase per page per day.
CREATE TABLE IF NOT EXISTS search_queries_daily (
  day TEXT NOT NULL,
  query TEXT NOT NULL,
  page TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  position_sum REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day, query, page)
);
CREATE INDEX IF NOT EXISTS search_queries_query_idx ON search_queries_daily(query);

-- Google Analytics 4, one row per page per day.
CREATE TABLE IF NOT EXISTS ga_pages_daily (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  users INTEGER NOT NULL DEFAULT 0,
  engaged_seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page)
);
-- Google Analytics 4, one row per channel (Organic Search, Direct, Social…) per day.
CREATE TABLE IF NOT EXISTS ga_channels_daily (
  day TEXT NOT NULL,
  channel TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  users INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, channel)
);

-- What people are searching for right now, from Google's public trending feed.
CREATE TABLE IF NOT EXISTS trend_items (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  region TEXT NOT NULL,                           -- a country code, e.g. NG, ZA, US
  title TEXT NOT NULL,
  traffic INTEGER NOT NULL DEFAULT 0,             -- approximate searches, as the feed reports it
  news_json TEXT NOT NULL DEFAULT '[]',           -- [{title, url, source}]
  is_tech INTEGER NOT NULL DEFAULT 0,
  seen_at TEXT NOT NULL,
  UNIQUE (day, region, title)
);
CREATE INDEX IF NOT EXISTS trend_items_day_idx ON trend_items(day DESC);

-- Every attempt to fetch data from an outside source, successful or not.
CREATE TABLE IF NOT EXISTS analytics_sync_log (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,                           -- search-console, analytics, trends
  status TEXT NOT NULL,                           -- ok, failed, skipped
  detail TEXT NOT NULL DEFAULT '',
  rows INTEGER NOT NULL DEFAULT 0,
  trigger TEXT NOT NULL DEFAULT 'schedule',       -- schedule, manual
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS analytics_sync_log_started_idx ON analytics_sync_log(started_at DESC);

-- Article ideas, each scored before anything is written.
CREATE TABLE IF NOT EXISTS editorial_topics (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  angle TEXT NOT NULL DEFAULT '',
  beat TEXT NOT NULL DEFAULT '',                  -- the subject area, used to keep coverage balanced
  kind TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT 'global',          -- global, africa, nigeria
  evidence TEXT NOT NULL DEFAULT 'emerging',      -- verified, emerging, speculation
  origin TEXT NOT NULL DEFAULT 'writer',          -- writer, search, trends, gap, admin
  reader_value INTEGER NOT NULL DEFAULT 0,        -- 0 to 100, with the reason below
  reader_value_reason TEXT NOT NULL DEFAULT '',
  sources_json TEXT NOT NULL DEFAULT '[]',        -- [{title, url, published_at}]
  score INTEGER NOT NULL DEFAULT 0,
  score_json TEXT NOT NULL DEFAULT '{}',          -- every part of the score, and what was missing
  eligible INTEGER NOT NULL DEFAULT 0,
  blockers_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'proposed',        -- proposed, approved, written, dismissed, expired
  post_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS editorial_topics_status_idx ON editorial_topics(status, score DESC);

-- Suggested improvements to articles that are already published. Nothing is changed until approved.
CREATE TABLE IF NOT EXISTS editorial_tasks (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  type TEXT NOT NULL,                             -- headline, refresh, internal-links, cannibalization
  summary TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'proposed',        -- proposed, approved, dismissed, done
  decided_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS editorial_tasks_status_idx ON editorial_tasks(status);
CREATE UNIQUE INDEX IF NOT EXISTS editorial_tasks_open_idx ON editorial_tasks(post_id, type) WHERE status IN ('proposed', 'approved');

-- Saved weekly and monthly analyses.
CREATE TABLE IF NOT EXISTS editorial_reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                             -- weekly, monthly
  period TEXT NOT NULL,                           -- e.g. 2026-W49, 2026-12
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (kind, period)
);

-- Ready-to-post promotion for each published article, one row per platform.
CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  platform TEXT NOT NULL,                         -- facebook, instagram, linkedin, x, threads
  caption TEXT NOT NULL,
  hashtags TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  written_by TEXT NOT NULL DEFAULT 'template',    -- template, writer, admin
  status TEXT NOT NULL DEFAULT 'pending',         -- pending, approved, published, failed
  error TEXT NOT NULL DEFAULT '',
  external_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT '',
  UNIQUE (post_id, platform)
);
CREATE INDEX IF NOT EXISTS social_posts_status_idx ON social_posts(status, created_at DESC);
