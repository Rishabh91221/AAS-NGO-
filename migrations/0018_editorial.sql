-- Editorial content: hero imagery on CMS pages, stories, and public profiles.
-- Every image comes from the media library, which requires recorded consent (media.consent_recorded = 1).
-- Stories and profiles use the shared review workflow: draft, submitted, approved. Only approved records are public.

ALTER TABLE pages ADD COLUMN hero_media_id TEXT REFERENCES media(id);
ALTER TABLE pages ADD COLUMN published_hero_media_id TEXT REFERENCES media(id);

CREATE TABLE stories (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title_en      TEXT NOT NULL,
  title_hi      TEXT,
  summary_en    TEXT NOT NULL,
  summary_hi    TEXT,
  body_en       TEXT NOT NULL DEFAULT '',
  body_hi       TEXT,
  hero_media_id TEXT REFERENCES media(id),
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by  TEXT REFERENCES users(id),
  reviewed_by   TEXT REFERENCES users(id),
  review_note   TEXT,
  created_by    TEXT REFERENCES users(id),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX stories_review ON stories (review_status, updated_at);

-- Public profiles are for leaders and members who have agreed to be shown. Volunteer records are never public.
CREATE TABLE public_profiles (
  id               TEXT PRIMARY KEY,
  name_en          TEXT NOT NULL,
  name_hi          TEXT,
  role_en          TEXT NOT NULL,
  role_hi          TEXT,
  bio_en           TEXT,
  bio_hi           TEXT,
  photo_media_id   TEXT REFERENCES media(id),
  consent_recorded INTEGER NOT NULL CHECK (consent_recorded = 1),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  review_status    TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'submitted', 'approved')),
  submitted_by     TEXT REFERENCES users(id),
  reviewed_by      TEXT REFERENCES users(id),
  review_note      TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at       INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX public_profiles_review ON public_profiles (review_status, sort_order);
