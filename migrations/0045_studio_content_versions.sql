-- Versioned draft writes let the Studio reject stale autosaves instead of overwriting newer edits.
ALTER TABLE pages ADD COLUMN content_version INTEGER NOT NULL DEFAULT 0 CHECK (content_version >= 0);
ALTER TABLE saved_sections ADD COLUMN content_version INTEGER NOT NULL DEFAULT 0 CHECK (content_version >= 0);

INSERT INTO schema_versions(version, name)
VALUES (45, 'studio_content_versions');
