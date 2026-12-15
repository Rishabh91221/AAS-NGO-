-- Consent withdrawal is a first-class media lifecycle state.
-- Keep the original consent record for audit; a non-NULL revocation timestamp blocks public delivery.
ALTER TABLE media ADD COLUMN consent_revoked_at INTEGER;
CREATE INDEX idx_media_consent_revoked ON media(consent_revoked_at, created_at DESC);

INSERT INTO schema_versions(version, name)
VALUES (35, 'media_consent_revocation');
