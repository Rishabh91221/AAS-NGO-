-- The root address is reserved for the administration SPA.
-- Public home remains /s/en and /s/hi.
DELETE FROM redirects WHERE id = 'alias-root';
