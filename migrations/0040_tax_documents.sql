-- Donor statements and 80G certificates are stored as letters with a kind. SQLite cannot alter the
-- existing type check in place, so the kind is a separate column. The donor and the financial year
-- come from the request.
ALTER TABLE document_requests ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN ('annual_statement', 'tax_certificate_80g'));
ALTER TABLE document_requests ADD COLUMN donor_id TEXT REFERENCES donors(id);
ALTER TABLE document_requests ADD COLUMN financial_year TEXT;
ALTER TABLE documents ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN ('annual_statement', 'tax_certificate_80g'));
INSERT INTO schema_versions(version, name) VALUES (40, 'tax_documents');
