-- Track explicit staff replies sent to a contact-message sender.
-- The message itself remains in the existing response field; this migration adds delivery metadata.
ALTER TABLE contact_messages ADD COLUMN response_email_status TEXT NOT NULL DEFAULT 'not_sent'
  CHECK (response_email_status IN ('not_sent', 'sent'));
ALTER TABLE contact_messages ADD COLUMN response_email_sent_at INTEGER;

INSERT INTO schema_versions(version, name)
VALUES (34, 'contact_response_delivery');
