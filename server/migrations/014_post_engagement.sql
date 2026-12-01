-- Reader engagement on articles: how many times each was viewed, shared and liked.
ALTER TABLE blog_posts ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN share_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;

-- One row per reader who currently likes an article, so a like can be taken back and never counted twice.
-- The reader is a random id made by their browser, stored here only as a one-way fingerprint.
CREATE TABLE IF NOT EXISTS blog_post_likes (
  post_id TEXT NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, visitor_hash)
);
CREATE INDEX IF NOT EXISTS blog_post_likes_visitor_idx ON blog_post_likes(visitor_hash);
