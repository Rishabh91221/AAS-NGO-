-- Every stored attachment records the result of its malware scan. Only 'clean' files can be downloaded or shown publicly.
ALTER TABLE attachments ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (scan_status IN ('pending', 'clean', 'infected'));
ALTER TABLE attachments ADD COLUMN scanned_at INTEGER;
