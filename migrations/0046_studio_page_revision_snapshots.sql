-- Keep Studio block data and its page template with each recoverable page revision.
ALTER TABLE page_revisions ADD COLUMN draft_blocks TEXT;
ALTER TABLE page_revisions ADD COLUMN template TEXT;

INSERT INTO schema_versions(version, name)
VALUES (46, 'studio_page_revision_snapshots');
