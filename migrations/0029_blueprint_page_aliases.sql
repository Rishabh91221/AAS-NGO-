-- Blueprint page names as web addresses. Each sends visitors to the page this site already has.
-- Redirects are exact-match and only apply when no page matches, so they cannot hide a real page.
-- Staff can edit or remove these under Redirects. Hindi visitors reach the Hindi page through /s/hi/... links.
INSERT OR IGNORE INTO redirects (id, from_path, to_path, status_code) VALUES
  ('alias-team',          '/team',          '/s/en/people',       301),
  ('alias-get-involved',  '/get-involved',  '/s/en/join',         301),
  ('alias-donate',        '/donate',        '/s/en/support',      301),
  ('alias-reports',       '/reports',       '/s/en/transparency', 301),
  ('alias-news',          '/news',          '/s/en/stories',      301);
