-- Separate security state; does not alter visitor records.
CREATE TABLE IF NOT EXISTS admin_login_limit (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 1)
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  session_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  credential_generation INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_credentials (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  fingerprint TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK (generation >= 1)
);
