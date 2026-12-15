-- Form-response triage: private assignment and internal notes, separate from visitor-submitted answers.
ALTER TABLE form_submissions ADD COLUMN assigned_to TEXT REFERENCES users(id);
ALTER TABLE form_submissions ADD COLUMN internal_note TEXT;
ALTER TABLE form_submissions ADD COLUMN handled_by TEXT REFERENCES users(id);
ALTER TABLE form_submissions ADD COLUMN handled_at INTEGER;
CREATE INDEX idx_form_submissions_status ON form_submissions(form_id, status, submitted_at DESC);
INSERT INTO schema_versions(version, name) VALUES (31, 'submission_workflows');
