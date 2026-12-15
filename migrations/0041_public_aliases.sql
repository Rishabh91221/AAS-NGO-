-- English root and public discovery aliases.
-- Existing language routes remain the canonical pages. These exact redirects provide
-- simple, memorable public addresses and do not expose unpublished content.
INSERT OR IGNORE INTO redirects (id, from_path, to_path, status_code) VALUES
  ('alias-about', '/about', '/s/en/our-story', 301),
  ('alias-mission', '/mission', '/s/en/mission', 301),
  ('alias-vision', '/vision', '/s/en/vision', 301),
  ('alias-initiatives', '/initiatives', '/s/en/projects', 301),
  ('alias-impact', '/impact', '/s/en/impact', 301),
  ('alias-events', '/events', '/s/en/events', 301),
  ('alias-gallery', '/gallery', '/s/en/gallery', 301),
  ('alias-stories', '/stories', '/s/en/stories', 301),
  ('alias-volunteer', '/volunteer', '/s/en/join', 301),
  ('alias-support', '/support', '/s/en/support', 301),
  ('alias-contact', '/contact', '/s/en/contact', 301),
  ('alias-privacy', '/privacy', '/s/en/privacy', 301),
  ('alias-terms', '/terms', '/s/en/terms', 301);
