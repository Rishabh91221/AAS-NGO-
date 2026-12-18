-- Completion layer: immutable content-entry revisions, explicit translations,
-- privacy-preserving content/form metrics, media usage references, and schema ledger.

CREATE TABLE content_entry_revisions (
  id              TEXT PRIMARY KEY,
  entry_id        TEXT NOT NULL REFERENCES content_entries(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  snapshot_json   TEXT NOT NULL,
  change_note     TEXT NOT NULL DEFAULT '',
  created_by      TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(entry_id, revision_number)
);
CREATE INDEX idx_content_entry_revisions_entry ON content_entry_revisions(entry_id, revision_number DESC);

CREATE TABLE content_entry_translations (
  source_entry_id     TEXT NOT NULL REFERENCES content_entries(id) ON DELETE CASCADE,
  locale              TEXT NOT NULL CHECK (locale IN ('en', 'hi')),
  translated_entry_id TEXT NOT NULL UNIQUE REFERENCES content_entries(id) ON DELETE CASCADE,
  created_by          TEXT REFERENCES users(id),
  created_at          INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(source_entry_id, locale),
  CHECK(source_entry_id <> translated_entry_id)
);
CREATE INDEX idx_content_translations_target ON content_entry_translations(translated_entry_id);

CREATE TABLE analytics_content_daily (
  day       TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  slug      TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 160),
  locale    TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  views     INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  PRIMARY KEY(day, slug, locale)
);
CREATE INDEX idx_analytics_content_day ON analytics_content_daily(day DESC, views DESC);

CREATE TABLE analytics_form_daily (
  day          TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  form_id      TEXT NOT NULL,
  submissions  INTEGER NOT NULL DEFAULT 0 CHECK (submissions >= 0),
  PRIMARY KEY(day, form_id)
);
CREATE INDEX idx_analytics_form_day ON analytics_form_daily(day DESC, submissions DESC);

CREATE TABLE media_usage (
  id          TEXT PRIMARY KEY,
  media_id    TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('page', 'section', 'content_entry', 'project', 'site_config')),
  entity_id   TEXT NOT NULL,
  field_key   TEXT NOT NULL CHECK (length(field_key) BETWEEN 1 AND 80),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(media_id, entity_type, entity_id, field_key)
);
CREATE INDEX idx_media_usage_media ON media_usage(media_id);
CREATE INDEX idx_media_usage_entity ON media_usage(entity_type, entity_id);

CREATE TABLE schema_versions (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO schema_versions(version, name) VALUES
  (1, 'identity'), (2, 'cms'), (3, 'donations_audit'), (4, 'mfa'),
  (5, 'donors_payments'), (6, 'documents'), (7, 'accounting'), (8, 'programmes_people'),
  (9, 'site_content'), (10, 'review_stepup'), (11, 'site_content_hi'), (12, 'centres'),
  (13, 'extended'), (14, 'scanning'), (15, 'site_config'), (16, 'templates_sections'),
  (17, 'transparency_pages'), (18, 'editorial'), (19, 'site_menu'), (20, 'page_seo'),
  (21, 'analytics_outbox'), (22, 'redirects_triage'), (23, 'recovery_codes'), (24, 'content_model'),
  (25, 'campaign_send_state'), (26, 'form_builder'), (27, 'subscribers'),
  (28, 'form_metrics_schema'), (29, 'blueprint_page_aliases'), (30, 'platform_completion');

-- Give pre-existing entries a baseline revision so history is useful immediately after migration.
INSERT INTO content_entry_revisions(id, entry_id, revision_number, snapshot_json, change_note, created_by)
SELECT
  'baseline-' || e.id,
  e.id,
  1,
  json_object(
    'id', e.id,
    'type_id', e.type_id,
    'slug', e.slug,
    'title', e.title,
    'data_json', e.data_json,
    'category_id', e.category_id,
    'review_status', e.review_status,
    'submitted_by', e.submitted_by,
    'reviewed_by', e.reviewed_by,
    'review_note', e.review_note,
    'updated_at', e.updated_at,
    'tagIds', json(COALESCE((SELECT json_group_array(et.tag_id) FROM entry_tags et WHERE et.entry_id = e.id), '[]'))
  ),
  'Baseline snapshot created during platform upgrade',
  e.created_by
FROM content_entries e;
