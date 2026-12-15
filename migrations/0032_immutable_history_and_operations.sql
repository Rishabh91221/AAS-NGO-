-- Operational hardening: immutable content history and append-only submission notes.
-- Existing `internal_note` remains as a compatibility summary of the latest note.

CREATE TRIGGER content_entry_revisions_no_update
BEFORE UPDATE ON content_entry_revisions
BEGIN
  SELECT RAISE(ABORT, 'content entry revisions are immutable');
END;

CREATE TRIGGER content_entry_revisions_no_delete
BEFORE DELETE ON content_entry_revisions
BEGIN
  SELECT RAISE(ABORT, 'content entry revisions are immutable');
END;

CREATE TABLE form_submission_notes (
  id            TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES form_submissions(id) ON DELETE CASCADE,
  author_id     TEXT REFERENCES users(id),
  note          TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 2000),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_form_submission_notes_submission
  ON form_submission_notes(submission_id, created_at DESC);

-- Preserve the previous single-note field when upgrading to the append-only timeline.
INSERT INTO form_submission_notes(id, submission_id, author_id, note, created_at)
SELECT 'legacy-note-' || id, id, NULL, internal_note, submitted_at
  FROM form_submissions
 WHERE internal_note IS NOT NULL AND length(trim(internal_note)) > 0;

CREATE TRIGGER form_submission_notes_no_update
BEFORE UPDATE ON form_submission_notes
BEGIN
  SELECT RAISE(ABORT, 'submission notes are immutable');
END;

CREATE TRIGGER form_submission_notes_no_delete
BEFORE DELETE ON form_submission_notes
BEGIN
  SELECT RAISE(ABORT, 'submission notes are immutable');
END;

ALTER TABLE volunteers ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE volunteers ADD COLUMN reviewed_at INTEGER;
ALTER TABLE volunteers ADD COLUMN internal_note TEXT;

INSERT INTO schema_versions(version, name)
VALUES (32, 'immutable_history_and_operations');
