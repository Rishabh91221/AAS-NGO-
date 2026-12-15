-- Content model: custom content types with typed fields, categories, tags, and entries.
-- Entries follow the same review rules as every other reviewed record. The trigger repeats the
-- self-approval rule in the database, as migration 0012 does for centre records.

CREATE TABLE content_types (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 2 AND 40),
  label       TEXT NOT NULL,
  created_by  TEXT REFERENCES users(id),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE content_fields (
  id           TEXT PRIMARY KEY,
  type_id      TEXT NOT NULL REFERENCES content_types(id) ON DELETE CASCADE,
  key          TEXT NOT NULL CHECK (length(key) BETWEEN 1 AND 40),
  label        TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('text', 'longtext', 'number', 'date', 'url', 'boolean', 'select')),
  required     INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1)),
  options_json TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (type_id, key)
);

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE tags (
  id          TEXT PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE content_entries (
  id            TEXT PRIMARY KEY,
  type_id       TEXT NOT NULL REFERENCES content_types(id),
  slug          TEXT NOT NULL,
  title         TEXT NOT NULL,
  data_json     TEXT NOT NULL DEFAULT '{}',
  category_id   TEXT REFERENCES categories(id),
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by  TEXT REFERENCES users(id),
  reviewed_by   TEXT REFERENCES users(id),
  review_note   TEXT,
  created_by    TEXT REFERENCES users(id),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (type_id, slug)
);
CREATE INDEX idx_content_entries_type_status ON content_entries(type_id, review_status);

CREATE TABLE entry_tags (
  entry_id  TEXT NOT NULL REFERENCES content_entries(id) ON DELETE CASCADE,
  tag_id    TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY (entry_id, tag_id)
);

CREATE TRIGGER content_entries_no_self_approval BEFORE UPDATE OF review_status ON content_entries
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN SELECT RAISE(ABORT, 'self_approval_not_allowed'); END;
