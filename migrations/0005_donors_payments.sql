-- Donors. Only the name and contact details needed for receipts are kept.
CREATE TABLE donors (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL COLLATE NOCASE,
  phone      TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_donors_email ON donors(email);

ALTER TABLE donation_orders ADD COLUMN provider TEXT NOT NULL DEFAULT 'razorpay' CHECK (provider IN ('razorpay', 'cashfree'));
ALTER TABLE donation_orders ADD COLUMN donor_id TEXT REFERENCES donors(id);
ALTER TABLE donation_orders ADD COLUMN donor_email_snapshot TEXT;
