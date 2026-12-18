-- Two-factor authentication (TOTP). The secret is stored encrypted with AES-GCM.
ALTER TABLE users ADD COLUMN mfa_secret_enc TEXT;
ALTER TABLE users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0, 1));
-- Last accepted time-step, so a code cannot be reused within its validity window.
ALTER TABLE users ADD COLUMN mfa_last_step INTEGER NOT NULL DEFAULT -1;
