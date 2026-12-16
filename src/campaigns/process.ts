// Sends running campaigns in small batches. The cron job calls this every five minutes.
// Each send is checked against the suppression list and the template's current approval.
import type { Env } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { sendMail } from '../email/send';
import { cleanName, renderTemplate } from '../api/communication';
import { fill } from '../site/copy';
import { loadCopy } from '../site/config';

/** Messages per cron run. Keeps each run well inside Worker limits; a campaign of 2,000 takes about four hours. */
export const CAMPAIGN_BATCH = 40;

/**
 * A claim older than this with no recorded outcome means the run stopped mid-send. Such a recipient is
 * NOT sent again: the outcome is unknown, so it is marked failed with reason 'outcome_unknown' for staff.
 * Overlapping cron runs cannot claim a recipient that is already claimed, so nobody is emailed twice.
 */
export const SEND_LEASE_SECONDS = 900;

interface RunningCampaign {
  id: string;
  template_id: string;
}

export async function processCampaigns(env: Env, budget = CAMPAIGN_BATCH): Promise<number> {
  const running = await env.DB
    .prepare(`SELECT id, template_id FROM campaigns WHERE run_status = 'sending' ORDER BY started_at LIMIT 10`)
    .all<RunningCampaign>();

  let left = budget;
  let sent = 0;
  for (const campaign of running.results) {
    if (left <= 0) break;

    const template = await env.DB
      .prepare('SELECT id, template_key, lang, subject, body, review_status FROM email_templates WHERE id = ?')
      .bind(campaign.template_id)
      .first<{ id: string; template_key: string; lang: string; subject: string; body: string; review_status: string }>();
    if (!template || template.review_status !== 'approved') {
      // A template edited after approval must be approved again before anyone else is contacted.
      await env.DB
        .prepare(
          `UPDATE campaigns SET run_status = 'stopped', review_note = 'Stopped: the email template changed after approval.', updated_at = unixepoch()
            WHERE id = ?`,
        )
        .bind(campaign.id)
        .run();
      await logAudit(env.DB, { actorId: null, action: 'campaign.stopped', entity: 'campaign', entityId: campaign.id, detail: { reason: 'template_changed' } });
      continue;
    }

    // The footer wording comes from the published site settings, in the language of the template.
    const wording = await loadCopy(env, template.lang === 'hi' ? 'hi' : 'en');

    // Claims that stopped without an outcome are closed, never retried.
    await env.DB
      .prepare(
        `UPDATE campaign_recipients SET status = 'failed', reason = 'outcome_unknown', send_state = 'done', attempted_at = unixepoch()
          WHERE campaign_id = ? AND status = 'pending' AND send_state = 'sending' AND attempted_at < unixepoch() - ?`,
      )
      .bind(campaign.id, SEND_LEASE_SECONDS)
      .run();

    const recipients = await env.DB
      .prepare(
        `SELECT id, email, name, unsubscribe_token FROM campaign_recipients
          WHERE campaign_id = ? AND status = 'pending' AND send_state = 'none' LIMIT ?`,
      )
      .bind(campaign.id, left)
      .all<{ id: string; email: string; name: string | null; unsubscribe_token: string }>();

    for (const r of recipients.results) {
      left -= 1;
      // Atomic claim: only one run can move a recipient from 'none' to 'sending'.
      const claim = await env.DB
        .prepare(`UPDATE campaign_recipients SET send_state = 'sending', attempted_at = unixepoch() WHERE id = ? AND status = 'pending' AND send_state = 'none'`)
        .bind(r.id)
        .run();
      if (!claim.meta.changes) continue;

      const suppressed = await env.DB.prepare('SELECT 1 AS hit FROM email_suppressions WHERE email = ?').bind(r.email).first();
      if (suppressed) {
        await env.DB
          .prepare(`UPDATE campaign_recipients SET status = 'suppressed', reason = 'suppressed', send_state = 'done' WHERE id = ?`)
          .bind(r.id)
          .run();
        continue;
      }

      const values = { name: cleanName(r.name), org: env.ORG_NAME };
      const subject = renderTemplate(template.subject, values);
      const footer = fill(wording.campaignFooter, { url: `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/unsubscribe/${r.unsubscribe_token}` });
      const text = `${renderTemplate(template.body, values)}\n\n---\n${footer}`;

      const result = await sendMail(env, { to: r.email, subject, text });
      const status = result.sent ? 'sent' : result.reason === 'provider_error' ? 'failed' : 'not_sent';
      if (result.sent) sent += 1;

      await env.DB.batch([
        env.DB
          .prepare(`UPDATE campaign_recipients SET status = ?, reason = ?, attempted_at = unixepoch(), send_state = 'done' WHERE id = ?`)
          .bind(status, result.sent ? null : result.reason ?? null, r.id),
        env.DB
          .prepare(
            `INSERT INTO notifications (id, template_id, template_key, lang, recipient, subject, body, status, reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(randomToken(12), template.id, template.template_key, template.lang, r.email, subject, text, status, result.sent ? null : result.reason ?? null),
      ]);
    }

    // Recount from the recipient rows so the totals are always exact, even after a partial run.
    await env.DB
      .prepare(
        `UPDATE campaigns SET
           sent = (SELECT COUNT(*) FROM campaign_recipients WHERE campaign_id = campaigns.id AND status = 'sent'),
           not_sent = (SELECT COUNT(*) FROM campaign_recipients WHERE campaign_id = campaigns.id AND status = 'not_sent'),
           failed = (SELECT COUNT(*) FROM campaign_recipients WHERE campaign_id = campaigns.id AND status = 'failed'),
           updated_at = unixepoch()
         WHERE id = ?`,
      )
      .bind(campaign.id)
      .run();

    const pending = await env.DB
      .prepare(`SELECT COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? AND status = 'pending'`)
      .bind(campaign.id)
      .first<{ n: number }>();
    if ((pending?.n ?? 0) === 0) {
      await env.DB
        .prepare(`UPDATE campaigns SET run_status = 'completed', completed_at = unixepoch(), updated_at = unixepoch() WHERE id = ? AND run_status = 'sending'`)
        .bind(campaign.id)
        .run();
      await logAudit(env.DB, { actorId: null, action: 'campaign.completed', entity: 'campaign', entityId: campaign.id });
    }
  }
  return sent;
}
