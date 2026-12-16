-- Recovery codes for two-factor sign-in. Each code is random, shown once, and stored only as a SHA-256 hash.
-- A code is single-use: used_at is set atomically when it is redeemed.
CREATE TABLE recovery_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  used_at     INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (user_id, code_hash)
);
CREATE INDEX idx_recovery_codes_user ON recovery_codes(user_id);
