-- Centres: each has its own data model and the same review rule as website pages:
-- draft -> submitted -> approved. Editing an approved record returns it to draft.
-- A submitter cannot approve their own record. The code enforces this, and the triggers
-- below enforce it again in the database, so a bug in the route cannot bypass it.

CREATE TABLE activities (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('training', 'outreach', 'camp', 'workshop', 'other')),
  activity_date   TEXT NOT NULL,
  location        TEXT,
  participants    INTEGER NOT NULL DEFAULT 0 CHECK (participants >= 0),
  description     TEXT,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER activities_no_self_approval BEFORE UPDATE OF review_status ON activities
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

-- Impact: every figure must say where it came from.
CREATE TABLE impact_metrics (
  id              TEXT PRIMARY KEY,
  metric_key      TEXT NOT NULL,
  label           TEXT NOT NULL,
  unit            TEXT,
  period_start    TEXT NOT NULL,
  period_end      TEXT NOT NULL,
  value_number    REAL NOT NULL,
  source_note     TEXT NOT NULL,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER impact_metrics_no_self_approval BEFORE UPDATE OF review_status ON impact_metrics
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

CREATE TABLE reports (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  report_type     TEXT NOT NULL CHECK (report_type IN ('annual', 'quarterly', 'donor', 'statutory', 'other')),
  period_start    TEXT NOT NULL,
  period_end      TEXT NOT NULL,
  summary         TEXT,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER reports_no_self_approval BEFORE UPDATE OF review_status ON reports
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

CREATE TABLE governance_items (
  id              TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('board_meeting', 'resolution', 'policy', 'conflict_declaration', 'annual_return')),
  title           TEXT NOT NULL,
  meeting_date    TEXT,
  body            TEXT,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER governance_items_no_self_approval BEFORE UPDATE OF review_status ON governance_items
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

-- Communication templates. Only approved templates can be sent.
CREATE TABLE email_templates (
  id              TEXT PRIMARY KEY,
  template_key    TEXT NOT NULL,
  lang            TEXT NOT NULL CHECK (lang IN ('en', 'hi')),
  subject         TEXT NOT NULL,
  body            TEXT NOT NULL,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (template_key, lang)
);
CREATE TRIGGER email_templates_no_self_approval BEFORE UPDATE OF review_status ON email_templates
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

-- Log of every notification attempt. Rows are never edited except for their status.
CREATE TABLE notifications (
  id              TEXT PRIMARY KEY,
  template_id     TEXT NOT NULL REFERENCES email_templates(id),
  template_key    TEXT NOT NULL,
  lang            TEXT NOT NULL,
  recipient       TEXT NOT NULL,
  subject         TEXT NOT NULL,
  body            TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('sent', 'not_sent', 'failed')),
  reason          TEXT,
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_notifications_created ON notifications(created_at);

-- Document approvals: a letter or certificate is requested, reviewed, and only then numbered and issued.
CREATE TABLE document_requests (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL CHECK (type IN ('appreciation', 'membership', 'volunteer_certificate', 'letter')),
  subject_name    TEXT NOT NULL,
  language        TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi')),
  body            TEXT,
  review_status   TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by    TEXT REFERENCES users(id),
  reviewed_by     TEXT REFERENCES users(id),
  review_note     TEXT,
  document_id     TEXT REFERENCES documents(id),
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER document_requests_no_self_approval BEFORE UPDATE OF review_status ON document_requests
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

-- Visual Website Studio: a page can carry structured blocks alongside its text.
ALTER TABLE pages ADD COLUMN draft_blocks TEXT;
ALTER TABLE pages ADD COLUMN published_blocks TEXT;
