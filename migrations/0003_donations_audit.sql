-- Donations: amounts are integer paise. Provider events are stored once (idempotency).
CREATE TABLE donation_orders (
  id            TEXT PRIMARY KEY,
  amount_paise  INTEGER NOT NULL CHECK (amount_paise >= 100 AND amount_paise <= 100000000),
  currency      TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  designation   TEXT NOT NULL DEFAULT 'general',
  status        TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'refunded')),
  provider_ref  TEXT UNIQUE,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  paid_at       INTEGER
);

CREATE TABLE payment_events (
  provider_event_id TEXT PRIMARY KEY,
  order_id          TEXT REFERENCES donation_orders(id),
  event_type        TEXT NOT NULL,
  payload           TEXT NOT NULL,
  received_at       INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Audit log is append-only: updates and deletes are rejected by the database.
CREATE TABLE audit_log (
  id         TEXT PRIMARY KEY,
  actor_id   TEXT,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  detail     TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only');
END;

CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only');
END;
