-- Analytics: daily counts of business events. Counts only, never a person's details.
CREATE TABLE analytics_daily (
  day    TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  metric TEXT NOT NULL,
  value  INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0),
  PRIMARY KEY (day, metric)
);

-- Event outbox: an event is written in the same request as the change it describes, then delivered later.
-- Delivery retries with backoff and stops after a fixed number of attempts. Payloads carry ids, never personal details.
CREATE TABLE event_outbox (
  id              TEXT PRIMARY KEY,
  event_type      TEXT NOT NULL,
  payload         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  next_attempt_at INTEGER NOT NULL DEFAULT (unixepoch()),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  processed_at    INTEGER
);
CREATE INDEX idx_event_outbox_due ON event_outbox (status, next_attempt_at);
