-- Everything the auto-blog connection (MCP) did: published, saved as a draft, turned away, or updated.
CREATE TABLE IF NOT EXISTS autoblog_log (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  words INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS autoblog_log_created_idx ON autoblog_log(created_at DESC);
CREATE INDEX IF NOT EXISTS autoblog_log_post_idx ON autoblog_log(post_id);
