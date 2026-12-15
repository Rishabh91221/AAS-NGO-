-- Form builder: editors define forms with their own fields. A form is public only when it is
-- approved (by someone other than its author) and accepting submissions. Submissions are kept
-- for staff to review.
CREATE TABLE form_definitions (
  id            TEXT PRIMARY KEY,
  key           TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 2 AND 40),
  title         TEXT NOT NULL,
  intro         TEXT NOT NULL DEFAULT '',
  fields_json   TEXT NOT NULL DEFAULT '[]',
  accepting     INTEGER NOT NULL DEFAULT 0 CHECK (accepting IN (0, 1)),
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by  TEXT REFERENCES users(id),
  reviewed_by   TEXT REFERENCES users(id),
  review_note   TEXT,
  created_by    TEXT REFERENCES users(id),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE form_submissions (
  id            TEXT PRIMARY KEY,
  form_id       TEXT NOT NULL REFERENCES form_definitions(id),
  data_json     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'handled')),
  submitted_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_form_submissions_form ON form_submissions(form_id, submitted_at);

CREATE TRIGGER form_definitions_no_self_approval BEFORE UPDATE OF review_status ON form_definitions
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;
