-- Second-factor attempts are counted in D1 with one atomic statement per attempt.
-- The earlier KV counter was read-then-write, so parallel requests could exceed the cap.
ALTER TABLE users ADD COLUMN mfa_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN mfa_attempt_reset_at INTEGER;
INSERT INTO schema_versions(version, name) VALUES (39, 'mfa_attempt_counter');
