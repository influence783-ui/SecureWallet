CREATE TABLE webauthn_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  credential_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'This device',
  created_at INTEGER NOT NULL
);
