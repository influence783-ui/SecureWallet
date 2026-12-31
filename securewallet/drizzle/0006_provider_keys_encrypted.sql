CREATE TABLE provider_keys (
  provider TEXT PRIMARY KEY,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  last4 TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);
