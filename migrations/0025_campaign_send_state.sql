-- Each recipient is claimed once before its email is sent. A claim that never records an
-- outcome is not retried automatically: it is marked failed with reason 'outcome_unknown'
-- so staff can check whether the message went out. This avoids sending the same email twice.
ALTER TABLE campaign_recipients ADD COLUMN send_state TEXT NOT NULL DEFAULT 'none'
  CHECK (send_state IN ('none', 'sending', 'done'));
CREATE INDEX idx_campaign_recipients_claim ON campaign_recipients(campaign_id, status, send_state);
