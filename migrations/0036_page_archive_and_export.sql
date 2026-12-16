-- Soft archival for website pages and safe form-submission export support.
-- Archived pages remain in the database with full revision history.
-- They are excluded from public rendering and from the default CMS list.
-- Restore clears the archive markers and returns the page to draft so an
-- administrator must re-approve before the content is public again.

ALTER TABLE pages ADD COLUMN archived_at INTEGER;
ALTER TABLE pages ADD COLUMN archived_by TEXT REFERENCES users(id);
CREATE INDEX idx_pages_archived ON pages(archived_at, slug, lang);

-- Optional redaction configuration for form exports (JSON array of field keys to omit).
ALTER TABLE form_definitions ADD COLUMN export_redact_fields TEXT NOT NULL DEFAULT '[]';

INSERT INTO schema_versions(version, name)
VALUES (36, 'page_archive_and_export');
