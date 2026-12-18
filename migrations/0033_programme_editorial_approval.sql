-- Projects and events use the same two-person editorial approval rule as other public content.
ALTER TABLE projects ADD COLUMN review_status TEXT NOT NULL DEFAULT 'draft'
  CHECK (review_status IN ('draft', 'submitted', 'approved'));
ALTER TABLE projects ADD COLUMN submitted_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN review_note TEXT;

ALTER TABLE events ADD COLUMN review_status TEXT NOT NULL DEFAULT 'draft'
  CHECK (review_status IN ('draft', 'submitted', 'approved'));
ALTER TABLE events ADD COLUMN submitted_by TEXT REFERENCES users(id);
ALTER TABLE events ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE events ADD COLUMN review_note TEXT;
ALTER TABLE events ADD COLUMN updated_at INTEGER NOT NULL DEFAULT (unixepoch());

-- Preserve the visibility decision for content that was already live before this workflow existed.
UPDATE projects SET review_status = 'approved' WHERE status = 'published';
UPDATE events SET review_status = 'approved' WHERE status = 'published';

CREATE TRIGGER projects_no_self_approval
BEFORE UPDATE OF review_status ON projects
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

CREATE TRIGGER events_no_self_approval
BEFORE UPDATE OF review_status ON events
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;

CREATE INDEX idx_projects_review_status ON projects(review_status, updated_at DESC);
CREATE INDEX idx_events_review_status ON events(review_status, updated_at DESC);

INSERT INTO schema_versions(version, name)
VALUES (33, 'programme_editorial_approval');
