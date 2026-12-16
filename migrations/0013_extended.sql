-- Attachments: PDFs held privately. A file is public only when its owner is approved
-- and an approver has marked the file public. Storage keys are never shown to visitors.
CREATE TABLE attachments (
  id            TEXT PRIMARY KEY,
  owner_table   TEXT NOT NULL CHECK (owner_table IN ('reports', 'governance_items')),
  owner_id      TEXT NOT NULL,
  filename      TEXT NOT NULL,
  content_type  TEXT NOT NULL DEFAULT 'application/pdf' CHECK (content_type = 'application/pdf'),
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  storage_key   TEXT NOT NULL UNIQUE,
  sha256        TEXT NOT NULL,
  source        TEXT NOT NULL CHECK (source IN ('upload', 'generated')),
  is_public     INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  uploaded_by   TEXT REFERENCES users(id),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_attachments_owner ON attachments(owner_table, owner_id);

-- Addresses that must not receive bulk email: unsubscribed, bounced, or added by staff.
CREATE TABLE email_suppressions (
  email       TEXT PRIMARY KEY,
  reason      TEXT NOT NULL CHECK (reason IN ('unsubscribed', 'bounced', 'manual')),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Bulk email campaigns. Same review rule as other centres, then started by a person
-- with step-up. The cron job sends in small batches and stops if the template changes.
CREATE TABLE campaigns (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  template_id     TEXT NOT NULL REFERENCES email_templates(id),
  basis           TEXT NOT NULL CHECK (basis IN ('service', 'consent')),
  basis_note      TEXT NOT NULL,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  run_status      TEXT NOT NULL DEFAULT 'not_started' CHECK (run_status IN ('not_started', 'sending', 'completed', 'stopped')),
  total           INTEGER NOT NULL DEFAULT 0,
  sent            INTEGER NOT NULL DEFAULT 0,
  not_sent        INTEGER NOT NULL DEFAULT 0,
  failed          INTEGER NOT NULL DEFAULT 0,
  started_at      INTEGER,
  completed_at    INTEGER,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER campaigns_no_self_approval BEFORE UPDATE OF review_status ON campaigns
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

CREATE TABLE campaign_recipients (
  id                TEXT PRIMARY KEY,
  campaign_id       TEXT NOT NULL REFERENCES campaigns(id),
  email             TEXT NOT NULL,
  name              TEXT,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'not_sent', 'failed', 'suppressed')),
  reason            TEXT,
  attempted_at      INTEGER,
  UNIQUE (campaign_id, email)
);
CREATE INDEX idx_campaign_recipients_pending ON campaign_recipients(campaign_id, status);
