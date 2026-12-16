-- Step-up re-authentication: a sensitive action needs a fresh two-factor code within a short window.
ALTER TABLE sessions ADD COLUMN step_up_until INTEGER NOT NULL DEFAULT 0;

-- Page approval: an editor submits, a different administrator approves (publish now or schedule).
ALTER TABLE pages ADD COLUMN review_status TEXT NOT NULL DEFAULT 'draft'
  CHECK (review_status IN ('draft', 'in_review', 'scheduled'));
ALTER TABLE pages ADD COLUMN submitted_by TEXT REFERENCES users(id);
ALTER TABLE pages ADD COLUMN review_note TEXT;
ALTER TABLE pages ADD COLUMN publish_at INTEGER;
CREATE INDEX idx_pages_scheduled ON pages(review_status, publish_at);
