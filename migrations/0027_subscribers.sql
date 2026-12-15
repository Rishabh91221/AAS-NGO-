-- Subscribers: people who asked to receive updates by email. Every subscriber records where and when
-- consent was given. Unsubscribing also adds the address to email_suppressions, so no campaign can reach it.
CREATE TABLE subscribers (
  id               TEXT PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE,
  name             TEXT,
  lang             TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'hi')),
  consent_source   TEXT NOT NULL,
  consent_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unsubscribed')),
  unsubscribed_at  INTEGER,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_subscribers_status ON subscribers (status, created_at);
