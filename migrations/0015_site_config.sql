-- Site configuration: navigation, footer, identity, interface text and themes.
-- One document, edited as a draft and published after review (same rules as website pages).
-- The live site reads published_json only; a draft never changes what visitors see.
CREATE TABLE site_config (
  id             TEXT PRIMARY KEY CHECK (id = 'site'),
  draft_json     TEXT NOT NULL,
  published_json TEXT,
  published_at   INTEGER,
  review_status  TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by   TEXT REFERENCES users(id),
  reviewed_by    TEXT REFERENCES users(id),
  review_note    TEXT,
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_by     TEXT REFERENCES users(id)
);

INSERT INTO site_config (id, draft_json) VALUES ('site', '{}');

CREATE TRIGGER site_config_no_self_approval BEFORE UPDATE OF review_status ON site_config
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN
  SELECT RAISE(ABORT, 'self_approval_not_allowed');
END;
