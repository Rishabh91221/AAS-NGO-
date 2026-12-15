-- Phase 5 item 3: record who restored an archived page and when.
-- Existing rows keep NULL here (they were never restored under this schema).
-- archived_by (from 0036) now means the administrator who last archived the page; restoring no longer clears it.
-- Forward-only. No existing data is changed or removed.

ALTER TABLE pages ADD COLUMN restored_at INTEGER;
ALTER TABLE pages ADD COLUMN restored_by TEXT REFERENCES users(id);
