-- Media variant metadata and authenticated content preview tokens.
-- Variants are derived descriptors; actual bytes may be produced by Cloudflare Image
-- Resizing (URL transform) or served as the original when transforms are unavailable.
-- Preview tokens are short-lived capability tokens stored in KV; this table is the
-- durable audit trail of issuance and consumption.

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

CREATE TABLE preview_tokens (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  entity_type  TEXT NOT NULL CHECK (entity_type IN ('page', 'content_entry', 'section')),
  entity_id    TEXT NOT NULL,
  locale       TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  viewport     TEXT NOT NULL DEFAULT 'desktop' CHECK (viewport IN ('desktop', 'tablet', 'mobile')),
  issued_by    TEXT REFERENCES users(id),
  expires_at   INTEGER NOT NULL,
  consumed_at  INTEGER,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_preview_tokens_hash ON preview_tokens(token_hash);
CREATE INDEX idx_preview_tokens_entity ON preview_tokens(entity_type, entity_id, expires_at);

INSERT INTO schema_versions(version, name)
VALUES (37, 'media_variants_and_preview');
