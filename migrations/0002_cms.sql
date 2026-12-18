-- CMS domain: pages, revisions. Draft and published content are separate columns.
CREATE TABLE pages (
  id              TEXT PRIMARY KEY,
  slug            TEXT NOT NULL,
  lang            TEXT NOT NULL CHECK (lang IN ('en', 'hi')),
  title           TEXT NOT NULL,
  draft_body      TEXT NOT NULL DEFAULT '',
  published_title TEXT,
  published_body  TEXT,
  published_at    INTEGER,
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_by      TEXT REFERENCES users(id),
  UNIQUE (slug, lang)
);

CREATE TABLE page_revisions (
  id         TEXT PRIMARY KEY,
  page_id    TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  created_by TEXT REFERENCES users(id)
);

CREATE INDEX idx_revisions_page ON page_revisions(page_id, created_at);
