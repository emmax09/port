CREATE TABLE IF NOT EXISTS inquiry_status_history (
  id TEXT PRIMARY KEY,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('new', 'in_progress', 'closed')),
  actor_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inquiry_history_created_idx ON inquiry_status_history(inquiry_id, created_at DESC);

INSERT INTO inquiry_status_history (id, inquiry_id, status, actor_id, created_at)
SELECT lower(hex(randomblob(16))), id, status, NULL, created_at
FROM inquiries
WHERE NOT EXISTS (
  SELECT 1 FROM inquiry_status_history WHERE inquiry_id = inquiries.id
);
