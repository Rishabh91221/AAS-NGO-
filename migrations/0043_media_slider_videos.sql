-- Media library support for consented short videos.
-- Rebuild media to extend the mime constraint while preserving its rows.
PRAGMA foreign_keys = OFF;

CREATE TABLE media_usage_backup AS SELECT * FROM media_usage;
CREATE TABLE media_variants_backup AS SELECT * FROM media_variants;
DROP TABLE IF EXISTS media_usage;
DROP TABLE IF EXISTS media_variants;

CREATE TABLE media_slider_media (
  id              TEXT PRIMARY KEY,
  storage_key     TEXT NOT NULL UNIQUE,
  mime            TEXT NOT NULL CHECK (mime IN (
    'image/jpeg', 'image/png', 'image/webp',
    'video/mp4', 'video/webm'
  )),
  size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0),
  alt_text_en     TEXT NOT NULL,
  alt_text_hi     TEXT,
  consent_recorded INTEGER NOT NULL CHECK (consent_recorded = 1),
  consent_revoked_at INTEGER,
  uploaded_by     TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT INTO media_slider_media
  (id, storage_key, mime, size_bytes, alt_text_en, alt_text_hi, consent_recorded, consent_revoked_at, uploaded_by, created_at)
SELECT id, storage_key, mime, size_bytes, alt_text_en, alt_text_hi, consent_recorded, consent_revoked_at, uploaded_by, created_at
FROM media;

DROP TABLE media;
ALTER TABLE media_slider_media RENAME TO media;

CREATE TABLE media_usage (
  id          TEXT PRIMARY KEY,
  media_id    TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('page', 'section', 'content_entry', 'project', 'site_config')),
  entity_id   TEXT NOT NULL,
  field_key   TEXT NOT NULL CHECK (length(field_key) BETWEEN 1 AND 80),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(media_id, entity_type, entity_id, field_key)
);
CREATE INDEX idx_media_usage_media ON media_usage(media_id);
CREATE INDEX idx_media_usage_entity ON media_usage(entity_type, entity_id);
INSERT INTO media_usage
  (id, media_id, entity_type, entity_id, field_key, created_at)
SELECT id, media_id, entity_type, entity_id, field_key, created_at
FROM media_usage_backup;
DROP TABLE media_usage_backup;

CREATE TABLE media_variants (
  id           TEXT PRIMARY KEY,
  media_id     TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  variant_key  TEXT NOT NULL CHECK (variant_key IN ('thumb', 'small', 'medium', 'large', 'original')),
  width        INTEGER CHECK (width IS NULL OR width > 0),
  height       INTEGER CHECK (height IS NULL OR height > 0),
  format       TEXT CHECK (format IS NULL OR format IN ('jpeg', 'png', 'webp', 'avif', 'original')),
  storage_key  TEXT,
  status       TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'ready', 'failed', 'fallback')),
  error_note   TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(media_id, variant_key)
);
CREATE INDEX idx_media_variants_media ON media_variants(media_id, variant_key);
INSERT INTO media_variants
  (id, media_id, variant_key, width, height, format, storage_key, status, error_note, created_at, updated_at)
SELECT id, media_id, variant_key, width, height, format, storage_key, status, error_note, created_at, updated_at
FROM media_variants_backup;
DROP TABLE media_variants_backup;
CREATE INDEX idx_media_consent_revoked ON media(consent_revoked_at, created_at DESC);

INSERT INTO schema_versions(version, name)
VALUES (43, 'media_slider_videos');
