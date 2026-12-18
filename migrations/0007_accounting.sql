-- Double-entry accounting. Amounts are integer paise. Postings are append-only.
CREATE TABLE accounts (
  code  TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  type  TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'fund', 'income', 'expense')),
  fund  TEXT NOT NULL DEFAULT 'unrestricted' CHECK (fund IN ('unrestricted', 'restricted'))
);

-- Chart of accounts (seed). Finance may add accounts later through the admin.
INSERT INTO accounts (code, name, type, fund) VALUES
  ('1010', 'Bank account', 'asset', 'unrestricted'),
  ('1020', 'Payment gateway receivable', 'asset', 'unrestricted'),
  ('3000', 'General fund', 'fund', 'unrestricted'),
  ('3100', 'Restricted fund (designated)', 'fund', 'restricted'),
  ('4000', 'Donation income (general)', 'income', 'unrestricted'),
  ('4100', 'Donation income (designated)', 'income', 'restricted'),
  ('4200', 'Payment gateway fees', 'expense', 'unrestricted'),
  ('5000', 'Programme expenses', 'expense', 'unrestricted'),
  ('5100', 'Administrative expenses', 'expense', 'unrestricted');

CREATE TABLE journal_entries (
  id          TEXT PRIMARY KEY,
  entry_date  TEXT NOT NULL,
  description TEXT NOT NULL,
  source_type TEXT,
  source_id   TEXT,
  posted_by   TEXT,
  posted_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  -- One posting per source event: a replayed webhook or double-click cannot post twice.
  UNIQUE (source_type, source_id)
);

CREATE TABLE journal_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id     TEXT NOT NULL REFERENCES journal_entries(id),
  account_code TEXT NOT NULL REFERENCES accounts(code),
  debit_paise  INTEGER NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  -- Each line is either a debit or a credit, never both and never empty.
  CHECK ((debit_paise = 0) <> (credit_paise = 0))
);

CREATE INDEX idx_journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines(account_code);

CREATE TRIGGER journal_entries_no_update BEFORE UPDATE ON journal_entries
BEGIN SELECT RAISE(ABORT, 'journal entries are append-only'); END;
CREATE TRIGGER journal_entries_no_delete BEFORE DELETE ON journal_entries
BEGIN SELECT RAISE(ABORT, 'journal entries are append-only'); END;
CREATE TRIGGER journal_lines_no_update BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'journal lines are append-only'); END;
CREATE TRIGGER journal_lines_no_delete BEFORE DELETE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'journal lines are append-only'); END;

-- Entries that do not balance. Should always return zero rows.
CREATE VIEW v_unbalanced_entries AS
  SELECT entry_id, SUM(debit_paise) AS debits, SUM(credit_paise) AS credits
    FROM journal_lines
   GROUP BY entry_id
  HAVING SUM(debit_paise) <> SUM(credit_paise);

CREATE TABLE expenses (
  id           TEXT PRIMARY KEY,
  payee        TEXT NOT NULL,
  description  TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  account_code TEXT NOT NULL REFERENCES accounts(code),
  project_id   TEXT,
  status       TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'paid')),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  approved_by  TEXT REFERENCES users(id),
  submitted_at INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at   INTEGER
);

-- Database-level rule: nobody approves their own expense, even if the application is bypassed.
CREATE TRIGGER expenses_no_self_approval BEFORE UPDATE OF status ON expenses
WHEN NEW.status = 'approved' AND (NEW.approved_by IS NULL OR NEW.approved_by = NEW.submitted_by)
BEGIN SELECT RAISE(ABORT, 'an expense must be approved by someone other than its submitter'); END;
