// Communication centre: email templates (approved before use), single sends, bulk campaigns,
// the suppression list, and the log of every notification.
import { Hono } from 'hono';
import type { AppEnv, Env } from '../types';
import { randomToken } from '../lib/crypto';
import { isValidEmail } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { sendMail } from '../email/send';
import { approveRecord, checkApproval, returnRecord, submitRecord, REVIEW_ERROR_STATUS } from '../workflow/review';
import { EMAIL_TEMPLATES, buildCentreRoutes } from './centres';

export const MAX_CAMPAIGN_RECIPIENTS = 2000;
const CHUNK = 50;

export const communicationRoutes = new Hono<AppEnv>();
communicationRoutes.use('*', requireSession, requireCsrf);

// Template management: create, edit, submit, approve and return (same rules as website pages).
communicationRoutes.route('/templates', buildCentreRoutes(EMAIL_TEMPLATES));

/** Fills the only allowed placeholders. Values are plain text, so no HTML escaping applies. */
export function renderTemplate(text: string, values: { name: string; org: string }): string {
  return text.replace(/\{\{\s*(name|org)\s*\}\}/g, (_m, key: 'name' | 'org') => values[key]);
}

/** A name from a recipient or request, with control characters removed so it cannot change the message. */
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return 'Friend';
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
  return cleaned || 'Friend';
}

/** Reads "email, name" lines. Returns unique valid recipients and a count of lines that were not valid. */
export function parseRecipients(input: string): { valid: { email: string; name: string | null }[]; invalid: number } {
  const seen = new Set<string>();
  const valid: { email: string; name: string | null }[] = [];
  let invalid = 0;
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[,\t;]/).map((p) => p.trim());
    const email = (parts[0] ?? '').toLowerCase();
    if (!isValidEmail(email)) {
      invalid += 1;
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    const name = parts.length > 1 ? parts.slice(1).join(', ').slice(0, 80) : null;
    valid.push({ email, name: name || null });
  }
  return { valid, invalid };
}

async function suppressedAddresses(db: D1Database, emails: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < emails.length; i += CHUNK) {
    const chunk = emails.slice(i, i + CHUNK);
    const rows = await db
      .prepare(`SELECT email FROM email_suppressions WHERE email IN (${chunk.map(() => '?').join(', ')})`)
      .bind(...chunk)
      .all<{ email: string }>();
    for (const r of rows.results) found.add(r.email);
  }
  return found;
}

/** Sends one approved template to one recipient and records the attempt. */
communicationRoutes.post('/send', requirePermission('comms.send'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { templateId?: unknown; recipient?: unknown; name?: unknown }
    | null;
  if (!body) return c.json({ error: 'invalid_json' }, 400);

  const recipient = typeof body.recipient === 'string' ? body.recipient.trim().toLowerCase() : '';
  if (!isValidEmail(recipient)) return c.json({ error: 'invalid_recipient' }, 400);
  const templateId = typeof body.templateId === 'string' ? body.templateId : '';

  const template = await c.env.DB
    .prepare('SELECT id, template_key, lang, subject, body, review_status FROM email_templates WHERE id = ?')
    .bind(templateId)
    .first<{ id: string; template_key: string; lang: string; subject: string; body: string; review_status: string }>();
  if (!template) return c.json({ error: 'not_found' }, 404);
  if (template.review_status !== 'approved') return c.json({ error: 'template_not_approved' }, 409);
  if ((await suppressedAddresses(c.env.DB, [recipient])).has(recipient)) return c.json({ error: 'recipient_suppressed' }, 409);

  const values = { name: cleanName(body.name), org: c.env.ORG_NAME };
  const subject = renderTemplate(template.subject, values);
  const text = renderTemplate(template.body, values);

  const result = await sendMail(c.env, { to: recipient, subject, text });
  const status = result.sent ? 'sent' : result.reason === 'provider_error' ? 'failed' : 'not_sent';
  const reason = result.sent ? null : result.reason ?? null;

  const user = c.get('user');
  const id = randomToken(12);
  await c.env.DB
    .prepare(
      `INSERT INTO notifications (id, template_id, template_key, lang, recipient, subject, body, status, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, template.id, template.template_key, template.lang, recipient, subject, text, status, reason, user.id)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'notification.send', entity: 'notification', entityId: id, detail: { status, template: template.template_key } });
  return c.json({ id, status, reason }, status === 'sent' ? 200 : 202);
});

/** Notification log. Shows what was sent, to whom, and whether delivery succeeded. */
communicationRoutes.get('/notifications', requirePermission('comms.write'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT id, template_key, lang, recipient, subject, status, reason, created_at
         FROM notifications ORDER BY created_at DESC LIMIT 200`,
    )
    .all();
  return c.json({ items: rows.results });
});

// ---------- Suppression list ----------

communicationRoutes.get('/suppressions', requirePermission('comms.write'), async (c) => {
  const rows = await c.env.DB.prepare('SELECT email, reason, created_at FROM email_suppressions ORDER BY created_at DESC LIMIT 500').all();
  return c.json({ items: rows.results });
});

/** Adds an address to the suppression list and removes it from any campaign that has not sent yet. */
communicationRoutes.post('/suppressions', requirePermission('comms.write'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) return c.json({ error: 'invalid_email' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT OR IGNORE INTO email_suppressions (email, reason) VALUES (?, 'manual')`).bind(email),
    c.env.DB.prepare(`UPDATE campaign_recipients SET status = 'suppressed', reason = 'suppressed' WHERE email = ? AND status = 'pending'`).bind(email),
  ]);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'suppression.add', entity: 'email', entityId: null });
  return c.json({ ok: true }, 201);
});

// ---------- Subscribers ----------

const SUBSCRIBER_COLUMNS = 'id, email, name, lang, consent_source, consent_at, status, unsubscribed_at, created_at';
const CONSENT_SOURCE_MAX = 120;

communicationRoutes.get('/subscribers', requirePermission('comms.write'), async (c) => {
  const status = c.req.query('status') === 'unsubscribed' ? 'unsubscribed' : 'active';
  const rows = await c.env.DB.prepare(
    `SELECT ${SUBSCRIBER_COLUMNS} FROM subscribers WHERE status = ? ORDER BY created_at DESC LIMIT 500`,
  ).bind(status).all();
  return c.json({ items: rows.results });
});

/**
 * Adds a subscriber. Staff must record where consent came from (for example "website form" or "event sign-up").
 * Addresses on the suppression list are refused, so an unsubscribed person cannot be re-added by accident.
 */
communicationRoutes.post('/subscribers', requirePermission('comms.write'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { email?: unknown; name?: unknown; lang?: unknown; consentSource?: unknown }
    | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : null;
  const lang = body?.lang === 'hi' ? 'hi' : 'en';
  const consentSource = typeof body?.consentSource === 'string' ? body.consentSource.trim() : '';
  if (!isValidEmail(email)) return c.json({ error: 'invalid_email' }, 400);
  if (!consentSource || consentSource.length > CONSENT_SOURCE_MAX) return c.json({ error: 'consent_source_required' }, 400);

  const suppressed = await c.env.DB.prepare('SELECT 1 AS hit FROM email_suppressions WHERE email = ?').bind(email).first();
  if (suppressed) return c.json({ error: 'recipient_suppressed' }, 409);

  const id = randomToken(12);
  const result = await c.env.DB.prepare(
    `INSERT INTO subscribers (id, email, name, lang, consent_source) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (email) DO NOTHING`,
  ).bind(id, email, name, lang, consentSource).run();
  if (!result.meta.changes) return c.json({ error: 'already_subscribed' }, 409);

  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'subscriber.add', entity: 'subscriber', entityId: id });
  return c.json({ item: { id, email, name, lang, consent_source: consentSource, status: 'active' } }, 201);
});

/** Unsubscribes a person and suppresses their address, so no campaign can reach them afterwards. */
communicationRoutes.post('/subscribers/:id/unsubscribe', requirePermission('comms.write'), async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(`SELECT email, status FROM subscribers WHERE id = ?`).bind(id).first<{ email: string; status: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status === 'unsubscribed') return c.json({ error: 'already_unsubscribed' }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = unixepoch() WHERE id = ?`).bind(id),
    c.env.DB.prepare(`INSERT OR IGNORE INTO email_suppressions (email, reason) VALUES (?, 'unsubscribed')`).bind(row.email),
    c.env.DB.prepare(`UPDATE campaign_recipients SET status = 'suppressed', reason = 'suppressed' WHERE email = ? AND status = 'pending'`).bind(row.email),
  ]);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'subscriber.unsubscribe', entity: 'subscriber', entityId: id });
  return c.json({ ok: true });
});

// ---------- Campaigns ----------

const CAMPAIGN_COLUMNS =
  'id, name, template_id, basis, basis_note, review_status, review_note, run_status, total, sent, not_sent, failed, started_at, completed_at, created_at';

communicationRoutes.get('/campaigns', requirePermission('comms.write'), async (c) => {
  const rows = await c.env.DB.prepare(`SELECT ${CAMPAIGN_COLUMNS} FROM campaigns ORDER BY created_at DESC LIMIT 200`).all();
  return c.json({ items: rows.results });
});

communicationRoutes.get('/campaigns/:id', requirePermission('comms.write'), async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${CAMPAIGN_COLUMNS} FROM campaigns WHERE id = ?`).bind(c.req.param('id')).first();
  if (!row) return c.json({ error: 'not_found' }, 404);
  return c.json({ item: row });
});

/**
 * Creates a draft campaign from a pasted list ("email, name" per line). Suppressed addresses are kept
 * on record as suppressed and are never sent to. The list is fixed once created: start a new campaign to change it.
 */
communicationRoutes.post('/campaigns', requirePermission('comms.write'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'invalid_json' }, 400);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const templateId = typeof body.template_id === 'string' ? body.template_id : '';
  const basis = typeof body.basis === 'string' ? body.basis : '';
  const basisNote = typeof body.basis_note === 'string' ? body.basis_note.trim() : '';
  const recipientsText = typeof body.recipients === 'string' ? body.recipients : '';
  if (!name || name.length > 120) return c.json({ error: 'invalid_name' }, 400);
  if (!['service', 'consent'].includes(basis)) return c.json({ error: 'invalid_basis' }, 400);
  if (!basisNote || basisNote.length > 500) return c.json({ error: 'invalid_basis_note' }, 400);

  const template = await c.env.DB.prepare('SELECT id FROM email_templates WHERE id = ?').bind(templateId).first();
  if (!template) return c.json({ error: 'invalid_template' }, 400);

  const parsed = parseRecipients(recipientsText);
  if (parsed.valid.length === 0) return c.json({ error: 'no_valid_recipients', invalid: parsed.invalid }, 400);
  if (parsed.valid.length > MAX_CAMPAIGN_RECIPIENTS) return c.json({ error: 'too_many_recipients', max: MAX_CAMPAIGN_RECIPIENTS }, 400);

  const suppressed = await suppressedAddresses(c.env.DB, parsed.valid.map((r) => r.email));
  const user = c.get('user');
  const id = randomToken(12);
  const statements = [
    c.env.DB
      .prepare(
        `INSERT INTO campaigns (id, name, template_id, basis, basis_note, total, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, name, templateId, basis, basisNote, parsed.valid.length, user.id),
    ...parsed.valid.map((r) =>
      c.env.DB
        .prepare(
          `INSERT INTO campaign_recipients (id, campaign_id, email, name, unsubscribe_token, status, reason) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          randomToken(12),
          id,
          r.email,
          r.name,
          randomToken(18),
          suppressed.has(r.email) ? 'suppressed' : 'pending',
          suppressed.has(r.email) ? 'suppressed' : null,
        ),
    ),
  ];
  for (let i = 0; i < statements.length; i += CHUNK) {
    await c.env.DB.batch(statements.slice(i, i + CHUNK));
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'campaign.create', entity: 'campaign', entityId: id, detail: { recipients: parsed.valid.length } });
  return c.json(
    { id, recipients: parsed.valid.length - suppressed.size, suppressed: suppressed.size, invalid: parsed.invalid },
    201,
  );
});

communicationRoutes.post('/campaigns/:id/submit', requirePermission('comms.write'), async (c) => {
  const id = c.req.param('id') ?? '';
  const result = await submitRecord(c.env.DB, 'campaigns', id, c.get('user').id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'campaign.submit', entity: 'campaign', entityId: id });
  return c.json({ ok: true });
});

communicationRoutes.post('/campaigns/:id/return', requirePermission('comms.approve'), async (c) => {
  const id = c.req.param('id') ?? '';
  const body = (await c.req.json().catch(() => ({}))) as { reason?: unknown; note?: unknown };
  const note = typeof body.note === 'string' ? body.note : typeof body.reason === 'string' ? body.reason : '';
  const result = await returnRecord(c.env.DB, 'campaigns', id, c.get('user').id, note);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  return c.json({ ok: true });
});

/** Approval needs step-up, and the template must be approved at this point too. */
communicationRoutes.post('/campaigns/:id/approve', requirePermission('comms.approve'), requireStepUp, async (c) => {
  const id = c.req.param('id') ?? '';
  const user = c.get('user');
  const check = await checkApproval(c.env.DB, 'campaigns', id, user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);
  const template = await c.env.DB
    .prepare(`SELECT t.review_status FROM campaigns c JOIN email_templates t ON t.id = c.template_id WHERE c.id = ?`)
    .bind(id)
    .first<{ review_status: string }>();
  if (template?.review_status !== 'approved') return c.json({ error: 'template_not_approved' }, 409);
  const result = await approveRecord(c.env.DB, 'campaigns', id, user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'campaign.approve', entity: 'campaign', entityId: id });
  return c.json({ ok: true });
});

/** Starting a bulk send needs step-up and a configured email provider. Sending happens in batches. */
communicationRoutes.post('/campaigns/:id/start', requirePermission('comms.send'), requireStepUp, async (c) => {
  const id = c.req.param('id') ?? '';
  if (!c.env.RESEND_API_KEY || !c.env.MAIL_FROM) return c.json({ error: 'email_not_configured' }, 409);
  const row = await c.env.DB
    .prepare(
      `SELECT c.review_status, c.run_status, t.review_status AS template_status FROM campaigns c
         JOIN email_templates t ON t.id = c.template_id WHERE c.id = ?`,
    )
    .bind(id)
    .first<{ review_status: string; run_status: string; template_status: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.review_status !== 'approved' || row.run_status !== 'not_started') return c.json({ error: 'not_ready_to_start' }, 409);
  if (row.template_status !== 'approved') return c.json({ error: 'template_not_approved' }, 409);
  await c.env.DB
    .prepare(`UPDATE campaigns SET run_status = 'sending', started_at = unixepoch(), updated_at = unixepoch() WHERE id = ? AND run_status = 'not_started'`)
    .bind(id)
    .run();
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'campaign.start', entity: 'campaign', entityId: id });
  return c.json({ ok: true });
});

/** Stops a running campaign. Recipients not yet sent to stay pending and are not contacted. */
communicationRoutes.post('/campaigns/:id/stop', requirePermission('comms.approve'), async (c) => {
  const id = c.req.param('id') ?? '';
  const result = await c.env.DB
    .prepare(`UPDATE campaigns SET run_status = 'stopped', review_note = 'Stopped by a reviewer.', updated_at = unixepoch() WHERE id = ? AND run_status = 'sending'`)
    .bind(id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_running' }, 409);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'campaign.stop', entity: 'campaign', entityId: id });
  return c.json({ ok: true });
});
