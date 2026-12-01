-- Admin profile, two-factor authentication, login history and session details.
ALTER TABLE admin_users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_users ADD COLUMN totp_secret TEXT;
ALTER TABLE admin_users ADD COLUMN totp_pending_secret TEXT;
ALTER TABLE admin_users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE admin_users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE admin_users ADD COLUMN totp_last_step INTEGER;
ALTER TABLE admin_users ADD COLUMN recovery_codes_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE admin_users ADD COLUMN password_changed_at TEXT;

ALTER TABLE admin_sessions ADD COLUMN id TEXT;
ALTER TABLE admin_sessions ADD COLUMN ip TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_sessions ADD COLUMN last_seen_at TEXT;
ALTER TABLE admin_sessions ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'password';
UPDATE admin_sessions SET id = lower(hex(randomblob(16))), last_seen_at = created_at WHERE id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admin_sessions_id_idx ON admin_sessions(id);

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  email TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_login_attempts_created_idx ON admin_login_attempts(created_at DESC);

CREATE TABLE IF NOT EXISTS admin_login_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
