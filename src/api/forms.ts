// Form builder. Editors define forms with their own fields and submit them for review.
// Only an approved, accepting form is public. Submissions are stored for staff.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from '../types';
import { randomToken } from '../lib/crypto';
import { escapeHtml } from '../lib/escape';
import { isValidEmail, clampText } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { clientIp, rateLimit } from '../security/ratelimit';
import { verifyTurnstile } from '../security/turnstile';
import { RESET_TO_DRAFT_SQL, REVIEW_ERROR_STATUS, approveRecord, returnRecord, submitRecord } from '../workflow/review';

export const FORM_KINDS = ['text', 'longtext', 'email', 'number', 'boolean', 'select'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

export interface FormField {
  key: string;
  label: string;
  kind: FormKind;
  required: boolean;
  options: string[];
}

const KEY = /^[a-z][a-z0-9-]{1,39}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_FIELDS = 30;

function parseSubmissionJson(value: string): Record<string, string | number | boolean> {
  try { const parsed: unknown = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, string | number | boolean> : {}; }
  catch { return {}; }
}

type Body = Record<string, unknown>;
type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const FieldSchema = z
  .object({
    key: z.string().regex(FIELD_KEY, 'invalid_field_key'),
    label: z.string().transform((v) => clampText(v.trim(), 160)).refine((v) => v.length > 0, 'invalid_field_label'),
    kind: z.custom<FormKind>((value) => typeof value === 'string' && (FORM_KINDS as readonly string[]).includes(value), 'invalid_field_kind'),
    required: z.unknown().optional().transform((v) => v === true),
    options: z.unknown().optional().transform((v) =>
      Array.isArray(v) ? v.filter((o): o is string => typeof o === 'string').map((o) => o.trim()).filter(Boolean).slice(0, 50) : [],
    ),
  })
  .superRefine((f, ctx) => {
    if (f.kind === 'select' && f.options.length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid_options', path: ['options'] });
  });

const FieldsSchema = z
  .array(z.unknown())
  .min(1, { message: 'invalid_fields' })
  .max(MAX_FIELDS, { message: 'invalid_fields' })
  .transform((items, ctx) => {
    const seen = new Set<string>();
    const out: FormField[] = [];
    for (const raw of items) {
      const parsed = FieldSchema.safeParse(raw ?? {});
      if (!parsed.success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error.issues[0]?.message ?? 'invalid_fields' });
        return z.NEVER;
      }
      if (seen.has(parsed.data.key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid_field_key' });
        return z.NEVER;
      }
      seen.add(parsed.data.key);
      out.push(parsed.data as FormField);
    }
    return out;
  });

/** Checks a form definition sent by an editor. Labels are stored as plain text and escaped on output. */
export function parseFields(input: unknown): Parsed<FormField[]> {
  const result = FieldsSchema.safeParse(input);
  if (!result.success) return { ok: false, error: result.error.issues[0]?.message ?? 'invalid_fields' };
  return { ok: true, value: result.data };
}

/** Checks a public submission against the form's fields. Returns the values to store. */
export function validateSubmission(fields: FormField[], data: Record<string, unknown>): Parsed<Record<string, string | number | boolean>> {
  const out: Record<string, string | number | boolean> = {};
  for (const f of fields) {
    const raw = data[f.key];
    if (f.kind === 'boolean') {
      out[f.key] = raw === 'on' || raw === true;
      continue;
    }
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (f.required) return { ok: false, error: `missing_${f.key}` };
      continue;
    }
    switch (f.kind) {
      case 'text':
        if (value.length > 300) return { ok: false, error: `invalid_${f.key}` };
        out[f.key] = value;
        break;
      case 'longtext':
        if (value.length > 5000) return { ok: false, error: `invalid_${f.key}` };
        out[f.key] = value;
        break;
      case 'email':
        if (!isValidEmail(value.toLowerCase())) return { ok: false, error: `invalid_${f.key}` };
        out[f.key] = value.toLowerCase();
        break;
      case 'number': {
        const n = Number(value);
        if (!Number.isFinite(n)) return { ok: false, error: `invalid_${f.key}` };
        out[f.key] = n;
        break;
      }
      case 'select':
        if (!f.options.includes(value)) return { ok: false, error: `invalid_${f.key}` };
        out[f.key] = value;
        break;
    }
  }
  return { ok: true, value: out };
}

function fieldsOf(row: { fields_json: string }): FormField[] {
  const parsed = parseFields(JSON.parse(row.fields_json));
  return parsed.ok ? parsed.value : [];
}

/** Renders a public form. Every label and option is escaped. */
export function renderFormHtml(form: { key: string; title: string; intro: string; fields: FormField[] }, lang: string): string {
  const controls = form.fields
    .map((f) => {
      const id = `f-${f.key}`;
      const req = f.required ? ' required' : '';
      const label = escapeHtml(f.label);
      if (f.kind === 'boolean') {
        return `<div class="field"><label><input type="checkbox" name="${escapeHtml(f.key)}" id="${id}"${req}> ${label}</label></div>`;
      }
      if (f.kind === 'select') {
        const opts = f.options.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
        return `<div class="field"><label for="${id}">${label}</label><select name="${escapeHtml(f.key)}" id="${id}"${req}><option value="">—</option>${opts}</select></div>`;
      }
      const tag = f.kind === 'longtext' ? `<textarea name="${escapeHtml(f.key)}" id="${id}" rows="5"${req}></textarea>` : `<input name="${escapeHtml(f.key)}" id="${id}" type="${f.kind === 'email' ? 'email' : f.kind === 'number' ? 'number' : 'text'}" autocomplete="off"${req}>`;
      return `<div class="field"><label for="${id}">${label}${f.required ? ' *' : ''}</label>${tag}</div>`;
    })
    .join('');
  return `<h1>${escapeHtml(form.title)}</h1>${form.intro ? `<p>${escapeHtml(form.intro)}</p>` : ''}
<form method="post" action="/s/${escapeHtml(lang)}/forms/${escapeHtml(form.key)}" class="form">
  <input type="hidden" name="lang" value="${escapeHtml(lang)}">
  ${controls}
  <div class="cf-turnstile-slot"></div>
  <button type="submit" class="btn btn-primary">${lang === 'hi' ? 'भेजें' : 'Send'}</button>
</form>`;
}

export const formAdminRoutes = new Hono<AppEnv>();
formAdminRoutes.use('*', requireSession, requireCsrf);

function parseDefinition(body: Body | null): Parsed<{ key: string; title: string; intro: string; fields: FormField[] }> {
  if (!body) return { ok: false, error: 'invalid_body' };
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  const title = clampText(typeof body.title === 'string' ? body.title.trim() : '', 160);
  const intro = clampText(typeof body.intro === 'string' ? body.intro.trim() : '', 1000);
  if (!KEY.test(key)) return { ok: false, error: 'invalid_key' };
  if (!title) return { ok: false, error: 'invalid_title' };
  const fields = parseFields(body.fields);
  if (!fields.ok) return fields;
  return { ok: true, value: { key, title, intro, fields: fields.value } };
}

formAdminRoutes.get('/definitions', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(`SELECT id, key, title, intro, fields_json, accepting, review_status, submitted_by, reviewed_by, review_note, updated_at FROM form_definitions ORDER BY updated_at DESC LIMIT 200`)
    .all<{ id: string; key: string; title: string; intro: string; fields_json: string; accepting: number; review_status: string; submitted_by: string | null; reviewed_by: string | null; review_note: string | null; updated_at: number }>();
  return c.json({
    forms: rows.results.map((r) => ({
      id: r.id,
      key: r.key,
      title: r.title,
      intro: r.intro,
      fields: fieldsOf(r),
      accepting: r.accepting === 1,
      reviewStatus: r.review_status,
      submittedBy: r.submitted_by,
      reviewedBy: r.reviewed_by,
      reviewNote: r.review_note,
      updatedAt: r.updated_at,
    })),
  });
});

formAdminRoutes.post('/definitions', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const parsed = parseDefinition(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  const id = randomToken(12);
  try {
    await c.env.DB
      .prepare('INSERT INTO form_definitions (id, key, title, intro, fields_json, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, v.key, v.title, v.intro, JSON.stringify(v.fields), user.id)
      .run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'key_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'form.create', entity: 'form', entityId: id });
  return c.json({ ok: true, id }, 201);
});

/** Any edit returns the form to draft and closes it until it is approved again. */
formAdminRoutes.put('/definitions/:id', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const parsed = parseDefinition(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  try {
    const result = await c.env.DB
      .prepare(`UPDATE form_definitions SET key = ?, title = ?, intro = ?, fields_json = ?, accepting = 0, ${RESET_TO_DRAFT_SQL}, updated_at = unixepoch() WHERE id = ?`)
      .bind(v.key, v.title, v.intro, JSON.stringify(v.fields), id)
      .run();
    if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'key_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'form.update', entity: 'form', entityId: id });
  return c.json({ ok: true });
});

formAdminRoutes.post('/definitions/:id/submit', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const r = await submitRecord(c.env.DB, 'form_definitions', id, user.id);
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_definitions.submit', entity: 'form', entityId: id });
  return c.json({ ok: true });
});

/** Approving a form also opens it for submissions. */
formAdminRoutes.post('/definitions/:id/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const r = await approveRecord(c.env.DB, 'form_definitions', id, user.id);
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await c.env.DB.prepare('UPDATE form_definitions SET accepting = 1 WHERE id = ?').bind(id).run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_definitions.approve', entity: 'form', entityId: id });
  return c.json({ ok: true });
});

formAdminRoutes.post('/definitions/:id/close', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await c.env.DB.prepare('UPDATE form_definitions SET accepting = 0 WHERE id = ?').bind(id).run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'form.close', entity: 'form', entityId: id });
  return c.json({ ok: true });
});

formAdminRoutes.post('/definitions/:id/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ reason?: unknown }>().catch(() => null);
  const r = await returnRecord(c.env.DB, 'form_definitions', id, user.id, typeof body?.reason === 'string' ? body.reason : '');
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_definitions.return', entity: 'form', entityId: id });
  return c.json({ ok: true });
});

formAdminRoutes.get('/definitions/:id/submissions', requirePermission('cms.write'), async (c) => {
  const formId = c.req.param('id');
  const form = await c.env.DB.prepare('SELECT id FROM form_definitions WHERE id = ?').bind(formId).first();
  if (!form) return c.json({ error: 'not_found' }, 404);
  // Paginated and filtered. The cursor is "<submitted_at>:<id>" from the last row of the previous page.
  const limitRaw = c.req.query('limit') === undefined ? 50 : Number(c.req.query('limit'));
  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 100) return c.json({ error: 'invalid_limit' }, 400);
  const status = c.req.query('status') ?? 'all';
  if (!['all', 'new', 'handled'].includes(status)) return c.json({ error: 'invalid_status' }, 400);
  const beforeRaw = c.req.query('before');
  let beforeTime: number | null = null;
  let beforeId: string | null = null;
  if (beforeRaw !== undefined) {
    const m = /^(\d{1,12}):([A-Za-z0-9_-]{1,64})$/.exec(beforeRaw);
    if (!m) return c.json({ error: 'invalid_cursor' }, 400);
    beforeTime = Number(m[1]);
    beforeId = m[2]!;
  }
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  const clauses = ['form_id = ?'];
  const params: (string | number)[] = [formId];
  if (status !== 'all') {
    clauses.push('status = ?');
    params.push(status);
  }
  if (beforeTime !== null && beforeId !== null) {
    clauses.push('(submitted_at < ? OR (submitted_at = ? AND id < ?))');
    params.push(beforeTime, beforeTime, beforeId);
  }
  if (q) {
    // Escape LIKE wildcards so the search text is matched literally.
    clauses.push("data_json LIKE ? ESCAPE '\\'");
    params.push(`%${q.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`);
  }
  const fetched = await c.env.DB
    .prepare(
      `SELECT id, data_json, status, submitted_at, assigned_to, internal_note, handled_by, handled_at
         FROM form_submissions WHERE ${clauses.join(' AND ')}
        ORDER BY submitted_at DESC, id DESC LIMIT ?`,
    )
    .bind(...params, limitRaw + 1)
    .all<{ id: string; data_json: string; status: string; submitted_at: number; assigned_to: string | null; internal_note: string | null; handled_by: string | null; handled_at: number | null }>();
  const hasMore = fetched.results.length > limitRaw;
  const pageRows = fetched.results.slice(0, limitRaw);
  const ids = pageRows.map((r) => r.id);
  const notesBySubmission = new Map<string, { id: string; note: string; authorName: string | null; createdAt: number }[]>();
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(', ');
    const notes = await c.env.DB.prepare(
      `SELECT n.id, n.submission_id, n.note, n.created_at, u.name AS author_name
         FROM form_submission_notes n LEFT JOIN users u ON u.id = n.author_id
        WHERE n.submission_id IN (${placeholders}) ORDER BY n.created_at DESC LIMIT 2000`,
    ).bind(...ids).all<{ id: string; submission_id: string; note: string; created_at: number; author_name: string | null }>();
    for (const n of notes.results) {
      const list = notesBySubmission.get(n.submission_id) ?? [];
      if (list.length < 20) list.push({ id: n.id, note: n.note, authorName: n.author_name, createdAt: n.created_at });
      notesBySubmission.set(n.submission_id, list);
    }
  }
  return c.json({
    nextCursor: hasMore && pageRows.length ? `${pageRows[pageRows.length - 1]!.submitted_at}:${pageRows[pageRows.length - 1]!.id}` : null,
    submissions: pageRows.map((r) => ({ id: r.id, data: parseSubmissionJson(r.data_json), status: r.status, submittedAt: r.submitted_at, assignedTo: r.assigned_to, internalNote: r.internal_note, notes: notesBySubmission.get(r.id) ?? [], handledBy: r.handled_by, handledAt: r.handled_at })),
  });
});

formAdminRoutes.post('/definitions/:id/submissions/:submissionId/claim', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const result = await c.env.DB.prepare(
    `UPDATE form_submissions SET assigned_to = ? WHERE id = ? AND form_id = ? AND status = 'new' AND (assigned_to IS NULL OR assigned_to = ?)`,
  ).bind(user.id, c.req.param('submissionId'), c.req.param('id'), user.id).run();
  if (!result.meta.changes) return c.json({ error: 'already_assigned_or_not_found' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_submission.claim', entity: 'form_submission', entityId: c.req.param('submissionId') });
  return c.json({ ok: true });
});

formAdminRoutes.post('/definitions/:id/submissions/:submissionId/release', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const result = await c.env.DB.prepare(
    'UPDATE form_submissions SET assigned_to = NULL WHERE id = ? AND form_id = ? AND assigned_to = ?',
  ).bind(c.req.param('submissionId'), c.req.param('id'), user.id).run();
  if (!result.meta.changes) return c.json({ error: 'not_assigned_to_you' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_submission.release', entity: 'form_submission', entityId: c.req.param('submissionId') });
  return c.json({ ok: true });
});

formAdminRoutes.post('/definitions/:id/submissions/:submissionId/note', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const note = await c.req.json<{ note?: unknown }>().catch(() => null);
  const value = typeof note?.note === 'string' ? clampText(note.note, 2000) : '';
  if (!value) return c.json({ error: 'invalid_note' }, 400);
  const submissionId = c.req.param('submissionId');
  const formId = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT id FROM form_submissions WHERE id = ? AND form_id = ?')
    .bind(submissionId, formId).first();
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const noteId = randomToken(12);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO form_submission_notes(id, submission_id, author_id, note) VALUES (?, ?, ?, ?)')
      .bind(noteId, submissionId, user.id, value),
    c.env.DB.prepare('UPDATE form_submissions SET internal_note = ? WHERE id = ? AND form_id = ?')
      .bind(value, submissionId, formId),
  ]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_submission.note', entity: 'form_submission', entityId: submissionId });
  return c.json({ ok: true, id: noteId }, 201);
});

formAdminRoutes.post('/definitions/:id/submissions/:submissionId/handled', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const result = await c.env.DB.prepare(
    `UPDATE form_submissions SET status = 'handled', handled_by = ?, handled_at = unixepoch()
      WHERE id = ? AND form_id = ? AND status = 'new'`,
  ).bind(user.id, c.req.param('submissionId'), c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_already_handled' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'form_submission.handled', entity: 'form_submission', entityId: c.req.param('submissionId') });
  return c.json({ ok: true });
});

/**
 * Secure CSV export of form submissions.
 * - Requires cms.publish (higher privilege than ordinary write).
 * - Caps rows to limit formula-injection and data-exfiltration risk.
 * - Escapes every cell and prefixes dangerous values with a single quote.
 * - Honours optional per-form redaction list (export_redact_fields).
 * - Writes an audit event with row count.
 */
formAdminRoutes.get('/definitions/:id/submissions/export.csv', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const formId = c.req.param('id');
  const user = c.get('user');
  const form = await c.env.DB
    .prepare('SELECT id, key, title, fields_json, export_redact_fields FROM form_definitions WHERE id = ?')
    .bind(formId)
    .first<{ id: string; key: string; title: string; fields_json: string; export_redact_fields: string }>();
  if (!form) return c.json({ error: 'not_found' }, 404);

  let redact = new Set<string>();
  try {
    const parsed: unknown = JSON.parse(form.export_redact_fields || '[]');
    if (Array.isArray(parsed)) {
      redact = new Set(parsed.filter((k): k is string => typeof k === 'string').map((k) => k.trim()).filter(Boolean));
    }
  } catch { /* keep empty */ }

  const fields = parseFields(JSON.parse(form.fields_json || '[]'));
  const fieldKeys = fields.ok ? fields.value.map((f) => f.key).filter((k) => !redact.has(k)) : [];

  const limit = Math.min(2000, Math.max(1, Number(c.req.query('limit') ?? 500)));

  // Optional inclusive date range on submission time (UTC days). Invalid input is rejected, not ignored.
  const fromRaw = c.req.query('from');
  const toRaw = c.req.query('to');
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  let fromTs: number | null = null;
  let toTs: number | null = null;
  if (fromRaw !== undefined || toRaw !== undefined) {
    if (!fromRaw || !toRaw || !DAY.test(fromRaw) || !DAY.test(toRaw)) return c.json({ error: 'invalid_range' }, 400);
    fromTs = Math.floor(Date.parse(`${fromRaw}T00:00:00Z`) / 1000);
    toTs = Math.floor(Date.parse(`${toRaw}T00:00:00Z`) / 1000) + 86_400 - 1;
    if (!Number.isFinite(fromTs) || !Number.isFinite(toTs) || fromTs > toTs) return c.json({ error: 'invalid_range' }, 400);
  }

  const rows = await c.env.DB
    .prepare(
      `SELECT id, data_json, status, submitted_at, assigned_to, internal_note, handled_by, handled_at
         FROM form_submissions
        WHERE form_id = ?
          AND (? IS NULL OR submitted_at >= ?)
          AND (? IS NULL OR submitted_at <= ?)
        ORDER BY submitted_at DESC LIMIT ?`,
    )
    .bind(formId, fromTs, fromTs, toTs, toTs, limit)
    .all<{
      id: string;
      data_json: string;
      status: string;
      submitted_at: number;
      assigned_to: string | null;
      internal_note: string | null;
      handled_by: string | null;
      handled_at: number | null;
    }>();

  const header = ['submission_id', 'status', 'submitted_at', 'assigned_to', 'handled_by', 'handled_at', ...fieldKeys, 'internal_note'];
  const lines: string[] = [header.map(csvEscape).join(',')];

  for (const r of rows.results) {
    const data = parseSubmissionJson(r.data_json);
    const cells = [
      r.id,
      r.status,
      new Date(r.submitted_at * 1000).toISOString(),
      r.assigned_to ?? '',
      r.handled_by ?? '',
      r.handled_at ? new Date(r.handled_at * 1000).toISOString() : '',
      ...fieldKeys.map((k) => {
        const v = data[k];
        if (v === undefined || v === null) return '';
        return String(v);
      }),
      r.internal_note ?? '',
    ];
    lines.push(cells.map(csvEscape).join(','));
  }

  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'form_submission.export',
    entity: 'form_definition',
    entityId: formId,
    detail: { rows: rows.results.length, limit, redacted: [...redact] },
  });

  const body = '\uFEFF' + lines.join('\r\n') + '\r\n'; // BOM for Excel + CRLF
  const filename = `form-${form.key}-submissions-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/** Escape a CSV cell and neutralise formula injection (Excel/LibreOffice). */
function csvEscape(value: string): string {
  let s = String(value ?? '');
  // Prefix values that look like formulas or commands so spreadsheets treat them as text.
  // Spreadsheets ignore leading spaces and control characters before a formula, so check past them.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Public form page and submission. Only approved, accepting forms are served. */
export function publicFormRoutes(loadForm: (env: Env, key: string) => Promise<{ id: string; key: string; title: string; intro: string; fields: FormField[] } | null>) {
  const routes = new Hono<AppEnv>();
  routes.get('/:lang/forms/:key', async (c) => {
    const lang = c.req.param('lang') === 'hi' ? 'hi' : 'en';
    const form = await loadForm(c.env, c.req.param('key'));
    if (!form) return c.notFound();
    return c.html(renderFormHtml(form, lang));
  });
  routes.post('/:lang/forms/:key', async (c) => {
    const lang = c.req.param('lang') === 'hi' ? 'hi' : 'en';
    const key = c.req.param('key');
    const back = `/s/${lang}/forms/${key}`;
    const ip = clientIp(c.req.raw);
    const limit = await rateLimit(c.env.KV, `form-builder-${key}`, ip, 8, 10 * 60);
    if (!limit.allowed) return c.redirect(`${back}?error=rate_limited`, 303);
    const form = await loadForm(c.env, key);
    if (!form) return c.notFound();
    const data = await c.req.parseBody();
    const turnstile = await verifyTurnstile(c.env, typeof data['cf-turnstile-response'] === 'string' ? data['cf-turnstile-response'] : null, ip);
    if (!turnstile.ok) return c.redirect(`${back}?error=verification_failed`, 303);
    const checked = validateSubmission(form.fields, data as Record<string, unknown>);
    if (!checked.ok) return c.redirect(`${back}?error=${encodeURIComponent(checked.error)}`, 303);
    const submittedAt = new Date().toISOString().slice(0, 10);
    const submissionId = randomToken(12);
    const statements = [
      c.env.DB.prepare('INSERT INTO form_submissions (id, form_id, data_json) VALUES (?, ?, ?)')
        .bind(submissionId, form.id, JSON.stringify(checked.value)),
      c.env.DB.prepare(
        `INSERT INTO analytics_form_daily(day, form_id, submissions) VALUES (?, ?, 1)
         ON CONFLICT(day, form_id) DO UPDATE SET submissions = submissions + 1`,
      ).bind(submittedAt, form.id),
    ];
    // The notification is part of the same D1 batch as the submission. The event carries IDs only.
    if (c.env.OPS_NOTIFICATION_EMAIL) {
      statements.push(c.env.DB.prepare(
        `INSERT INTO event_outbox(id, event_type, payload) VALUES (?, 'form.submitted', ?)`
      ).bind(randomToken(12), JSON.stringify({ eventType: 'form.submitted', formId: form.id, recordId: submissionId })));
    }
    await c.env.DB.batch(statements);
    return c.redirect(`${back}?sent=1`, 303);
  });
  return routes;
}

/** Loads a form only if it is approved and accepting. Drafts and closed forms are never served. */
export async function loadPublicForm(env: Env, key: string) {
  const row = await env.DB
    .prepare(`SELECT id, key, title, intro, fields_json FROM form_definitions WHERE key = ? AND review_status = 'approved' AND accepting = 1`)
    .bind(key)
    .first<{ id: string; key: string; title: string; intro: string; fields_json: string }>();
  if (!row) return null;
  return { id: row.id, key: row.key, title: row.title, intro: row.intro, fields: fieldsOf(row) };
}
