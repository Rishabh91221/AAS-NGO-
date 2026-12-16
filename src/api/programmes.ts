import { requireStepUp } from '../security/stepup';
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken, sha256Hex } from '../lib/crypto';
import { clampText, isValidEmail, isValidName, isValidPhone, isValidSlugLike } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { checkApproval, returnRecord, submitRecord, REVIEW_ERROR_STATUS } from '../workflow/review';
import { sendMail } from '../email/send';

/**
 * Programmes module: projects, events, members, volunteers and contact messages.
 * Every route requires a session, CSRF, and an explicit permission.
 */
export const programmeRoutes = new Hono<AppEnv>();
programmeRoutes.use('*', requireSession, requireCsrf);

// ---------- Projects ----------
programmeRoutes.get('/projects', requirePermission('programmes.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, slug, title_en, title_hi, summary_en, summary_hi, location, beneficiaries, status, review_status, review_note, updated_at FROM projects ORDER BY updated_at DESC')
    .all();
  return c.json({ projects: rows.results });
});

programmeRoutes.post('/projects', requirePermission('programmes.write'), async (c) => {
  const b = await readBody(c.req.raw);
  const slug = str(b.slug);
  const titleEn = clampText(str(b.titleEn), 160);
  if (!isValidSlugLike(slug)) return c.json({ error: 'invalid_slug' }, 400);
  if (!titleEn) return c.json({ error: 'invalid_title' }, 400);
  const beneficiaries = Number(b.beneficiaries ?? 0);
  if (!Number.isInteger(beneficiaries) || beneficiaries < 0 || beneficiaries > 100_000_000) {
    return c.json({ error: 'invalid_beneficiaries' }, 400);
  }
  const id = randomToken(12);
  try {
    await c.env.DB
      .prepare(
        `INSERT INTO projects (id, slug, title_en, title_hi, summary_en, summary_hi, location, beneficiaries, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      )
      .bind(
        id,
        slug,
        titleEn,
        clampText(str(b.titleHi), 160) || null,
        clampText(str(b.summaryEn), 2000),
        clampText(str(b.summaryHi), 2000) || null,
        clampText(str(b.location), 160) || null,
        beneficiaries,
      )
      .run();
  } catch {
    return c.json({ error: 'slug_taken' }, 409);
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'project.create', entity: 'project', entityId: id });
  return c.json({ id }, 201);
});

programmeRoutes.put('/projects/:id', requirePermission('programmes.write'), async (c) => {
  const b = await readBody(c.req.raw);
  const id = c.req.param('id');
  const slug = str(b.slug);
  const titleEn = clampText(str(b.titleEn), 160);
  const beneficiaries = Number(b.beneficiaries ?? 0);
  if (!isValidSlugLike(slug)) return c.json({ error: 'invalid_slug' }, 400);
  if (!titleEn) return c.json({ error: 'invalid_title' }, 400);
  if (!Number.isInteger(beneficiaries) || beneficiaries < 0 || beneficiaries > 100_000_000) return c.json({ error: 'invalid_beneficiaries' }, 400);
  try {
    const result = await c.env.DB.prepare(
      `UPDATE projects SET slug = ?, title_en = ?, title_hi = ?, summary_en = ?, summary_hi = ?, location = ?, beneficiaries = ?,
              status = 'draft', review_status = 'draft', submitted_by = NULL, reviewed_by = NULL, review_note = NULL,
              updated_at = unixepoch() WHERE id = ?`,
    ).bind(slug, titleEn, clampText(str(b.titleHi), 160) || null, clampText(str(b.summaryEn), 2000),
      clampText(str(b.summaryHi), 2000) || null, clampText(str(b.location), 160) || null, beneficiaries, id).run();
    if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'project.update', entity: 'project', entityId: id });
  return c.json({ ok: true, reviewStatus: 'draft' });
});

programmeRoutes.post('/projects/:id/submit', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const result = await submitRecord(c.env.DB, 'projects', c.req.param('id'), user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'project.submit', entity: 'project', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

programmeRoutes.post('/projects/:id/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const check = await checkApproval(c.env.DB, 'projects', id, user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);
  const result = await c.env.DB.prepare(
    `UPDATE projects SET review_status = 'approved', reviewed_by = ?, review_note = NULL,
            status = 'published', updated_at = unixepoch()
      WHERE id = ? AND review_status = 'submitted' AND submitted_by IS NOT ?`,
  ).bind(user.id, id, user.id).run();
  if (!result.meta.changes) return c.json({ error: 'needs_review' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'project.approve', entity: 'project', entityId: id });
  return c.json({ ok: true });
});

programmeRoutes.post('/projects/:id/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const body = await readBody(c.req.raw);
  const result = await returnRecord(c.env.DB, 'projects', c.req.param('id'), user.id, str(body.reason));
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await c.env.DB.prepare("UPDATE projects SET status = 'draft' WHERE id = ?").bind(c.req.param('id')).run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'project.return', entity: 'project', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

programmeRoutes.post('/projects/:id/status', requirePermission('programmes.write'), requireStepUp, async (c) => {
  const b = await readBody(c.req.raw);
  const status = str(b.status);
  if (status === 'published') return c.json({ error: 'approval_required' }, 409);
  if (status !== 'archived') return c.json({ error: 'invalid_status' }, 400);
  const result = await c.env.DB.prepare("UPDATE projects SET status = 'archived', updated_at = unixepoch() WHERE id = ?")
    .bind(c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'project.archive', entity: 'project', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

// ---------- Events ----------
programmeRoutes.get('/events', requirePermission('programmes.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, slug, title_en, title_hi, description_en, description_hi, venue, starts_at, ends_at, status, review_status, review_note FROM events ORDER BY starts_at DESC LIMIT 500')
    .all();
  return c.json({ events: rows.results });
});

programmeRoutes.post('/events', requirePermission('programmes.write'), async (c) => {
  const b = await readBody(c.req.raw);
  const slug = str(b.slug);
  const titleEn = clampText(str(b.titleEn), 160);
  const startsAt = Number(b.startsAt);
  const endsAt = b.endsAt === undefined || b.endsAt === null || b.endsAt === '' ? null : Number(b.endsAt);
  if (!isValidSlugLike(slug)) return c.json({ error: 'invalid_slug' }, 400);
  if (!titleEn) return c.json({ error: 'invalid_title' }, 400);
  if (!Number.isInteger(startsAt) || startsAt <= 0) return c.json({ error: 'invalid_start' }, 400);
  if (endsAt !== null && (!Number.isInteger(endsAt) || endsAt < startsAt)) return c.json({ error: 'invalid_end' }, 400);

  const id = randomToken(12);
  try {
    await c.env.DB
      .prepare(
        `INSERT INTO events (id, slug, title_en, title_hi, description_en, description_hi, venue, starts_at, ends_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      )
      .bind(
        id,
        slug,
        titleEn,
        clampText(str(b.titleHi), 160) || null,
        clampText(str(b.descriptionEn), 4000),
        clampText(str(b.descriptionHi), 4000) || null,
        clampText(str(b.venue), 200) || null,
        startsAt,
        endsAt,
      )
      .run();
  } catch {
    return c.json({ error: 'slug_taken' }, 409);
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'event.create', entity: 'event', entityId: id });
  return c.json({ id }, 201);
});

programmeRoutes.put('/events/:id', requirePermission('programmes.write'), async (c) => {
  const b = await readBody(c.req.raw);
  const id = c.req.param('id');
  const slug = str(b.slug);
  const titleEn = clampText(str(b.titleEn), 160);
  const startsAt = Number(b.startsAt);
  const endsAt = b.endsAt === undefined || b.endsAt === null || b.endsAt === '' ? null : Number(b.endsAt);
  if (!isValidSlugLike(slug)) return c.json({ error: 'invalid_slug' }, 400);
  if (!titleEn) return c.json({ error: 'invalid_title' }, 400);
  if (!Number.isInteger(startsAt) || startsAt <= 0) return c.json({ error: 'invalid_start' }, 400);
  if (endsAt !== null && (!Number.isInteger(endsAt) || endsAt < startsAt)) return c.json({ error: 'invalid_end' }, 400);
  try {
    const result = await c.env.DB.prepare(
      `UPDATE events SET slug = ?, title_en = ?, title_hi = ?, description_en = ?, description_hi = ?, venue = ?,
              starts_at = ?, ends_at = ?, status = 'draft', review_status = 'draft', submitted_by = NULL,
              reviewed_by = NULL, review_note = NULL, updated_at = unixepoch() WHERE id = ?`,
    ).bind(slug, titleEn, clampText(str(b.titleHi), 160) || null, clampText(str(b.descriptionEn), 4000),
      clampText(str(b.descriptionHi), 4000) || null, clampText(str(b.venue), 200) || null, startsAt, endsAt, id).run();
    if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'event.update', entity: 'event', entityId: id });
  return c.json({ ok: true, reviewStatus: 'draft' });
});

programmeRoutes.post('/events/:id/submit', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const result = await submitRecord(c.env.DB, 'events', c.req.param('id'), user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'event.submit', entity: 'event', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

programmeRoutes.post('/events/:id/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const check = await checkApproval(c.env.DB, 'events', id, user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);
  const result = await c.env.DB.prepare(
    `UPDATE events SET review_status = 'approved', reviewed_by = ?, review_note = NULL,
            status = 'published', updated_at = unixepoch()
      WHERE id = ? AND review_status = 'submitted' AND submitted_by IS NOT ?`,
  ).bind(user.id, id, user.id).run();
  if (!result.meta.changes) return c.json({ error: 'needs_review' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'event.approve', entity: 'event', entityId: id });
  return c.json({ ok: true });
});

programmeRoutes.post('/events/:id/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const body = await readBody(c.req.raw);
  const result = await returnRecord(c.env.DB, 'events', c.req.param('id'), user.id, str(body.reason));
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await c.env.DB.prepare("UPDATE events SET status = 'draft' WHERE id = ?").bind(c.req.param('id')).run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'event.return', entity: 'event', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

programmeRoutes.post('/events/:id/status', requirePermission('programmes.write'), requireStepUp, async (c) => {
  const b = await readBody(c.req.raw);
  const status = str(b.status);
  if (status === 'published') return c.json({ error: 'approval_required' }, 409);
  if (status !== 'cancelled') return c.json({ error: 'invalid_status' }, 400);
  const result = await c.env.DB.prepare("UPDATE events SET status = 'cancelled', updated_at = unixepoch() WHERE id = ?")
    .bind(c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'event.cancel', entity: 'event', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

// ---------- Members ----------
programmeRoutes.get('/members', requirePermission('members.decide'), async (c) => {
  const status = c.req.query('status') ?? 'pending';
  if (!['pending', 'approved', 'rejected'].includes(status)) return c.json({ error: 'invalid_status' }, 400);
  const rows = await c.env.DB
    .prepare('SELECT id, name, email, phone, membership_type, status, applied_at FROM members WHERE status = ? ORDER BY applied_at DESC LIMIT 200')
    .bind(status)
    .all();
  return c.json({ members: rows.results });
});

programmeRoutes.post('/members/:id/decide', requirePermission('members.decide'), requireStepUp, async (c) => {
  const b = await readBody(c.req.raw);
  const decision = str(b.decision);
  if (decision !== 'approved' && decision !== 'rejected') return c.json({ error: 'invalid_decision' }, 400);
  const user = c.get('user');
  const result = await c.env.DB
    .prepare(`UPDATE members SET status = ?, decided_at = unixepoch(), decided_by = ? WHERE id = ? AND status = 'pending'`)
    .bind(decision, user.id, c.req.param('id'))
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_pending_or_not_found' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: `member.${decision}`, entity: 'member', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

// ---------- Volunteers ----------
programmeRoutes.get('/volunteers', requirePermission('programmes.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT v.id, v.name, v.email, v.status, v.skills, v.internal_note, v.reviewed_by, v.reviewed_at,
              COALESCE((SELECT SUM(hours) FROM volunteer_hours h WHERE h.volunteer_id = v.id), 0) AS hours_total
         FROM volunteers v ORDER BY v.created_at DESC LIMIT 300`,
    )
    .all();
  return c.json({ volunteers: rows.results });
});

programmeRoutes.get('/volunteers/:id/hours', requirePermission('programmes.read'), async (c) => {
  const volunteerId = c.req.param('id');
  const volunteer = await c.env.DB.prepare('SELECT id, name FROM volunteers WHERE id = ?').bind(volunteerId).first();
  if (!volunteer) return c.json({ error: 'not_found' }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT h.id, h.hours, h.activity, h.logged_on, h.logged_by, u.name AS logged_by_name
       FROM volunteer_hours h LEFT JOIN users u ON u.id = h.logged_by
      WHERE h.volunteer_id = ? ORDER BY h.logged_on DESC, h.id DESC LIMIT 200`,
  ).bind(volunteerId).all();
  return c.json({ volunteer, hours: rows.results });
});

programmeRoutes.post('/volunteers/:id/status', requirePermission('programmes.write'), requireStepUp, async (c) => {
  const b = await readBody(c.req.raw);
  const status = str(b.status);
  if (!['pending', 'active', 'inactive'].includes(status)) return c.json({ error: 'invalid_status' }, 400);
  const user = c.get('user');
  const note = clampText(str(b.note), 1000) || null;
  const result = await c.env.DB.prepare(
    'UPDATE volunteers SET status = ?, reviewed_by = ?, reviewed_at = unixepoch(), internal_note = COALESCE(?, internal_note) WHERE id = ?',
  ).bind(status, user.id, note, c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: `volunteer.status.${status}`, entity: 'volunteer', entityId: c.req.param('id'), detail: { note: note ? 'provided' : 'unchanged' } });
  return c.json({ ok: true });
});

programmeRoutes.post('/volunteers/:id/hours', requirePermission('programmes.write'), async (c) => {
  const b = await readBody(c.req.raw);
  const hours = Number(b.hours);
  const activity = clampText(str(b.activity), 160);
  const loggedOn = str(b.loggedOn);
  if (!(hours > 0 && hours <= 24)) return c.json({ error: 'invalid_hours' }, 400);
  if (!activity) return c.json({ error: 'invalid_activity' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(loggedOn)) return c.json({ error: 'invalid_date' }, 400);
  const exists = await c.env.DB.prepare('SELECT id FROM volunteers WHERE id = ?').bind(c.req.param('id')).first();
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const id = randomToken(12);
  await c.env.DB
    .prepare('INSERT INTO volunteer_hours (id, volunteer_id, hours, activity, logged_on, logged_by) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, c.req.param('id'), hours, activity, loggedOn, c.get('user').id)
    .run();
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'volunteer.hours.log', entity: 'volunteer', entityId: c.req.param('id'), detail: { hours, loggedOn } });
  return c.json({ ok: true, id }, 201);
});

// ---------- Contact messages ----------
programmeRoutes.get('/contact-messages', requirePermission('programmes.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      'SELECT id, name, email, message, handled, created_at, triage_status, assigned_to, response, responded_at, response_email_status, response_email_sent_at FROM contact_messages ORDER BY created_at DESC LIMIT 200',
    )
    .all();
  return c.json({ messages: rows.results });
});

programmeRoutes.post('/contact-messages/:id/handled', requirePermission('programmes.write'), async (c) => {
  await c.env.DB.prepare('UPDATE contact_messages SET handled = 1 WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// Triage: take a message, record the reply, close it. Only the person who took a message may reply to it.
programmeRoutes.post('/contact-messages/:id/take', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const res = await c.env.DB
    .prepare(`UPDATE contact_messages SET triage_status = 'in_progress', assigned_to = ? WHERE id = ? AND triage_status = 'new'`)
    .bind(user.id, id)
    .run();
  if (!res.meta.changes) return c.json({ error: 'not_available' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'contact.taken', entity: 'contact_message', entityId: id });
  return c.json({ ok: true });
});

programmeRoutes.post('/contact-messages/:id/respond', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ text?: unknown }>().catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 4000) return c.json({ error: 'invalid_text' }, 400);
  const res = await c.env.DB
    .prepare(
      `UPDATE contact_messages SET response = ?, responded_at = unixepoch(), triage_status = 'responded'
        WHERE id = ? AND triage_status IN ('in_progress', 'responded') AND assigned_to = ?`,
    )
    .bind(text, id, user.id)
    .run();
  if (!res.meta.changes) return c.json({ error: 'not_yours_or_not_open' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'contact.responded', entity: 'contact_message', entityId: id });
  return c.json({ ok: true });
});

/** Explicitly send a staff-written reply. Sending is separate from recording an internal response. */
programmeRoutes.post('/contact-messages/:id/send-response', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ text?: unknown }>().catch(() => null);
  const responseText = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!responseText || responseText.length > 4000) return c.json({ error: 'invalid_text' }, 400);
  if (!c.env.RESEND_API_KEY || !c.env.MAIL_FROM) return c.json({ error: 'email_not_configured' }, 503);

  const message = await c.env.DB.prepare(
    `SELECT id, name, email, triage_status, assigned_to FROM contact_messages WHERE id = ?`,
  ).bind(id).first<{ id: string; name: string; email: string; triage_status: string; assigned_to: string | null }>();
  if (!message) return c.json({ error: 'not_found' }, 404);
  if (!['in_progress', 'responded'].includes(message.triage_status) || message.assigned_to !== user.id) {
    return c.json({ error: 'not_yours_or_not_open' }, 409);
  }

  const digest = await sha256Hex(responseText);
  const idempotencyKey = `aas-contact-reply-${id}-${digest.slice(0, 32)}`;
  const sent = await sendMail(c.env, {
    to: message.email,
    subject: `AAS response to your message`,
    text: [`Dear ${message.name},`, '', responseText, '', `Regards,`, c.env.ORG_NAME].join('\n'),
    idempotencyKey,
  });
  if (!sent.sent) return c.json({ error: sent.reason === 'not_configured' ? 'email_not_configured' : 'email_provider_error' }, 503);

  await c.env.DB.prepare(
    `UPDATE contact_messages SET response = ?, responded_at = unixepoch(), triage_status = 'responded',
            response_email_status = 'sent', response_email_sent_at = unixepoch()
      WHERE id = ?`,
  ).bind(responseText, id).run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'contact.response_email_sent', entity: 'contact_message', entityId: id });
  return c.json({ ok: true, emailSent: true });
});

programmeRoutes.post('/contact-messages/:id/close', requirePermission('programmes.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const res = await c.env.DB
    .prepare(`UPDATE contact_messages SET triage_status = 'closed', handled = 1 WHERE id = ? AND triage_status <> 'closed'`)
    .bind(id)
    .run();
  if (!res.meta.changes) return c.json({ error: 'not_available' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'contact.closed', entity: 'contact_message', entityId: id });
  return c.json({ ok: true });
});

// Shared with the public forms, so validation lives in one place.
export const publicFormRules = { isValidEmail, isValidName, isValidPhone };

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const data = await req.json().catch(() => null);
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
