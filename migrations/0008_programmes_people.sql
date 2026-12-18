-- Programmes, events, membership, volunteers, media and contact messages.
CREATE TABLE projects (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title_en      TEXT NOT NULL,
  title_hi      TEXT,
  summary_en    TEXT NOT NULL DEFAULT '',
  summary_hi    TEXT,
  location      TEXT,
  beneficiaries INTEGER NOT NULL DEFAULT 0 CHECK (beneficiaries >= 0),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE events (
  id             TEXT PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  title_en       TEXT NOT NULL,
  title_hi       TEXT,
  description_en TEXT NOT NULL DEFAULT '',
  description_hi TEXT,
  venue          TEXT,
  starts_at      INTEGER NOT NULL,
  ends_at        INTEGER,
  project_id     TEXT REFERENCES projects(id),
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);

CREATE INDEX idx_events_starts ON events(starts_at);

CREATE TABLE members (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL COLLATE NOCASE,
  phone                TEXT,
  membership_type      TEXT NOT NULL CHECK (membership_type IN ('individual', 'family', 'student', 'corporate')),
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  consent_public_listing INTEGER NOT NULL DEFAULT 0 CHECK (consent_public_listing IN (0, 1)),
  applied_at           INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at           INTEGER,
  decided_by           TEXT REFERENCES users(id)
);

CREATE INDEX idx_members_status ON members(status);

CREATE TABLE volunteers (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL COLLATE NOCASE,
  phone        TEXT,
  skills       TEXT NOT NULL DEFAULT '',
  availability TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'inactive')),
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE volunteer_hours (
  id           TEXT PRIMARY KEY,
  volunteer_id TEXT NOT NULL REFERENCES volunteers(id) ON DELETE CASCADE,
  hours        REAL NOT NULL CHECK (hours > 0 AND hours <= 24),
  activity     TEXT NOT NULL,
  logged_on    TEXT NOT NULL,
  logged_by    TEXT REFERENCES users(id)
);

CREATE INDEX idx_volunteer_hours_volunteer ON volunteer_hours(volunteer_id);

CREATE TABLE media (
  id              TEXT PRIMARY KEY,
  storage_key     TEXT NOT NULL UNIQUE,
  mime            TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0),
  alt_text_en     TEXT NOT NULL,
  alt_text_hi     TEXT,
  consent_recorded INTEGER NOT NULL CHECK (consent_recorded = 1),
  uploaded_by     TEXT REFERENCES users(id),
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE contact_messages (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  message    TEXT NOT NULL,
  handled    INTEGER NOT NULL DEFAULT 0 CHECK (handled IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
