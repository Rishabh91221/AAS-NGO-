-- Documents: receipts, letters and certificates. Numbers are sequential per series and never reused.
CREATE TABLE document_sequences (
  series     TEXT PRIMARY KEY,
  last_value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE documents (
  id                TEXT PRIMARY KEY,
  type              TEXT NOT NULL CHECK (type IN ('receipt', 'appreciation', 'membership', 'volunteer_certificate', 'letter')),
  number            TEXT NOT NULL UNIQUE,
  subject_name      TEXT NOT NULL,
  amount_paise      INTEGER,
  language          TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi')),
  status            TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'revoked')),
  verification_code TEXT NOT NULL UNIQUE,
  storage_key       TEXT,
  related_type      TEXT,
  related_id        TEXT,
  issued_at         INTEGER NOT NULL DEFAULT (unixepoch()),
  revoked_at        INTEGER,
  revoked_reason    TEXT
);

CREATE INDEX idx_documents_related ON documents(related_type, related_id);
