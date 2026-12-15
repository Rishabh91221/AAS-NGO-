-- Form metrics: daily counts of public form submissions and rejections, per form. Counts only, never a person's details.
CREATE TABLE form_metrics_daily (
  day       TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  form      TEXT NOT NULL CHECK (form IN ('membership', 'volunteer', 'contact')),
  submitted INTEGER NOT NULL DEFAULT 0 CHECK (submitted >= 0),
  rejected  INTEGER NOT NULL DEFAULT 0 CHECK (rejected >= 0),
  PRIMARY KEY (day, form)
);

-- Schema version record. Each migration that changes the schema adds one row, so the running database
-- can be compared with the code. Versions before 28 are identified by their migration file names.
CREATE TABLE schema_version (
  version     INTEGER PRIMARY KEY CHECK (version > 0),
  description TEXT NOT NULL,
  applied_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO schema_version (version, description) VALUES (28, 'form metrics and schema version record');
