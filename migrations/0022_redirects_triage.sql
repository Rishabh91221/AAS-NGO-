-- Redirects: old or short public addresses sent to the page they now belong to. Set by admins only.
CREATE TABLE redirects (
  id          TEXT PRIMARY KEY,
  from_path   TEXT NOT NULL UNIQUE,
  to_path     TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302)),
  created_by  TEXT REFERENCES users(id),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Contact triage: who is handling a message, and what was replied. Replies are recorded here, not emailed.
ALTER TABLE contact_messages ADD COLUMN triage_status TEXT NOT NULL DEFAULT 'new'
  CHECK (triage_status IN ('new', 'in_progress', 'responded', 'closed'));
ALTER TABLE contact_messages ADD COLUMN assigned_to TEXT REFERENCES users(id);
ALTER TABLE contact_messages ADD COLUMN response TEXT;
ALTER TABLE contact_messages ADD COLUMN responded_at INTEGER;

-- Messages already marked handled before this change are closed.
UPDATE contact_messages SET triage_status = 'closed' WHERE handled = 1;
