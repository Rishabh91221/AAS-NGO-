-- Phase 2: page templates, reusable saved sections, and the homepage as a CMS page.
-- A page's template is part of its draft; the published template is copied on publish, like the blocks.
ALTER TABLE pages ADD COLUMN template TEXT NOT NULL DEFAULT 'article' CHECK (template IN ('article', 'landing', 'narrow'));
ALTER TABLE pages ADD COLUMN published_template TEXT;

-- Saved sections: reusable blocks placed on many pages. They follow the same review as pages.
-- Pages show the published version only, so an edit to a section cannot go live unreviewed.
CREATE TABLE saved_sections (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  lang             TEXT NOT NULL CHECK (lang IN ('en', 'hi')),
  draft_blocks     TEXT NOT NULL,
  published_blocks TEXT,
  published_at     INTEGER,
  review_status    TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by     TEXT REFERENCES users(id),
  reviewed_by      TEXT REFERENCES users(id),
  review_note      TEXT,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_by       TEXT REFERENCES users(id)
);

CREATE TRIGGER saved_sections_no_self_approval BEFORE UPDATE OF review_status ON saved_sections
WHEN NEW.review_status = 'approved' AND NEW.submitted_by IS NOT NULL AND NEW.submitted_by = NEW.reviewed_by
BEGIN
  SELECT RAISE(ABORT, 'self_approval_not_allowed');
END;
