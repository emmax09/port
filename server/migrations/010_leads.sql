-- Leads: the stage and private note the owner keeps for each contact.
-- The contacts themselves are read from enquiries, chats and comments.
CREATE TABLE IF NOT EXISTS lead_meta (
  email TEXT PRIMARY KEY,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contacted', 'qualified', 'won', 'lost')),
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
