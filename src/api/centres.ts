// Centres: Activity, Impact, Reports, Governance and Communication templates.
// Each centre has its own table and field list. The routes are the same for all of them,
// so the review rules cannot drift between centres.
import { Hono } from 'hono';
import { listOwnerAttachments, uploadOwnerAttachment, generateReportAttachment, attachmentRoutes, type OwnerTable } from './attachments';
import type { AppEnv, Permission } from '../types';
import { randomToken } from '../lib/crypto';
import { isValidDate, isValidSlugLike } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import {
  REVIEW_ERROR_STATUS,
  RESET_TO_DRAFT_SQL,
  approveRecord,
  returnRecord,
  submitRecord,
  type ReviewTable,
} from '../workflow/review';

type Value = string | number | null;

export type Field =
  | { name: string; kind: 'text'; max: number; required?: boolean }
  | { name: string; kind: 'int'; min: number; max: number }
  | { name: string; kind: 'real'; required: true }
  | { name: string; kind: 'date'; required?: boolean }
  | { name: string; kind: 'slug'; required: true }
  | { name: string; kind: 'enum'; values: readonly string[]; required: true };

export interface CentreDef {
  /** URL segment, e.g. /api/centres/activities */
  key: string;
  table: ReviewTable;
  fields: Field[];
  /** Columns returned in the list, besides id and review fields. */
  listColumns: string[];
  read: Permission;
  write: Permission;
  approve: Permission;
  /** Cross-field checks. Returns an error code, or null if the values are acceptable. */
  validate?: (values: Record<string, Value>) => string | null;
  /** Records of this centre can carry PDF attachments. */
  attachable?: OwnerTable;
  /** Reports can generate a PDF from their approved records. */
  generatable?: boolean;
}

const PERIOD_CHECK = (v: Record<string, Value>) =>
  String(v.period_end ?? '') < String(v.period_start ?? '') ? 'invalid_period' : null;

export const ACTIVITIES: CentreDef = {
  key: 'activities',
  table: 'activities',
  fields: [
    { name: 'title', kind: 'text', max: 200, required: true },
    { name: 'category', kind: 'enum', values: ['training', 'outreach', 'camp', 'workshop', 'other'], required: true },
    { name: 'activity_date', kind: 'date', required: true },
    { name: 'location', kind: 'text', max: 200 },
    { name: 'participants', kind: 'int', min: 0, max: 10_000_000 },
    { name: 'description', kind: 'text', max: 4000 },
  ],
  listColumns: ['title', 'category', 'activity_date', 'location', 'participants'],
  read: 'centres.read',
  write: 'centres.write',
  approve: 'centres.approve',
};

export const IMPACT: CentreDef = {
  key: 'impact',
  table: 'impact_metrics',
  fields: [
    { name: 'metric_key', kind: 'slug', required: true },
    { name: 'label', kind: 'text', max: 200, required: true },
    { name: 'unit', kind: 'text', max: 40 },
    { name: 'period_start', kind: 'date', required: true },
    { name: 'period_end', kind: 'date', required: true },
    { name: 'value_number', kind: 'real', required: true },
    // Every impact figure must say where it came from before it can be approved.
    { name: 'source_note', kind: 'text', max: 500, required: true },
  ],
  listColumns: ['metric_key', 'label', 'value_number', 'unit', 'period_start', 'period_end', 'source_note'],
  read: 'centres.read',
  write: 'centres.write',
  approve: 'centres.approve',
  validate: PERIOD_CHECK,
};

export const REPORTS: CentreDef = {
  key: 'reports',
  table: 'reports',
  fields: [
    { name: 'title', kind: 'text', max: 200, required: true },
    { name: 'report_type', kind: 'enum', values: ['annual', 'quarterly', 'donor', 'statutory', 'other'], required: true },
    { name: 'period_start', kind: 'date', required: true },
    { name: 'period_end', kind: 'date', required: true },
    { name: 'summary', kind: 'text', max: 5000 },
  ],
  listColumns: ['title', 'report_type', 'period_start', 'period_end'],
  read: 'centres.read',
  write: 'centres.write',
  approve: 'centres.approve',
  validate: PERIOD_CHECK,
  attachable: 'reports',
  generatable: true,
};

export const GOVERNANCE: CentreDef = {
  key: 'governance',
  table: 'governance_items',
  fields: [
    {
      name: 'kind',
      kind: 'enum',
      values: ['board_meeting', 'resolution', 'policy', 'conflict_declaration', 'annual_return'],
      required: true,
    },
    { name: 'title', kind: 'text', max: 200, required: true },
    { name: 'meeting_date', kind: 'date' },
    { name: 'body', kind: 'text', max: 10_000 },
  ],
  listColumns: ['kind', 'title', 'meeting_date'],
  read: 'centres.read',
  write: 'centres.write',
  approve: 'centres.approve',
  attachable: 'governance_items',
};

/** Only these placeholders may appear in a template. Anything else is refused at save time. */
export const TEMPLATE_PLACEHOLDERS = ['name', 'org'] as const;

export const EMAIL_TEMPLATES: CentreDef = {
  key: 'templates',
  table: 'email_templates',
  fields: [
    { name: 'template_key', kind: 'slug', required: true },
    { name: 'lang', kind: 'enum', values: ['en', 'hi'], required: true },
    { name: 'subject', kind: 'text', max: 200, required: true },
    { name: 'body', kind: 'text', max: 5000, required: true },
  ],
  listColumns: ['template_key', 'lang', 'subject'],
  read: 'comms.write',
  write: 'comms.write',
  approve: 'comms.approve',
  validate: (v) => {
    if (/[\r\n]/.test(String(v.subject ?? ''))) return 'invalid_subject';
    const text = `${v.subject ?? ''}\n${v.body ?? ''}`;
    for (const m of text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
      if (!(TEMPLATE_PLACEHOLDERS as readonly string[]).includes(m[1] ?? '')) return 'invalid_placeholder';
    }
    return null;
  },
};

/** Reads request values for a centre. For an update, `source` is the stored row merged with the request. */
export function parseValues(
  def: CentreDef,
  source: Record<string, unknown>,
): { ok: true; values: Record<string, Value> } | { ok: false; error: string } {
  const values: Record<string, Value> = {};
  for (const f of def.fields) {
    const raw = source[f.name];
    const empty = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
    const bad = { ok: false as const, error: `invalid_${f.name}` };

    switch (f.kind) {
      case 'text': {
        if (empty) {
          if (f.required) return bad;
          values[f.name] = null;
          break;
        }
        if (typeof raw !== 'string') return bad;
        const text = raw.trim();
        if (text.length > f.max) return bad;
        values[f.name] = text;
        break;
      }
      case 'int': {
        if (empty) {
          values[f.name] = 0;
          break;
        }
        const n = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isInteger(n) || n < f.min || n > f.max) return bad;
        values[f.name] = n;
        break;
      }
      case 'real': {
        if (empty) return bad;
        const n = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(n)) return bad;
        values[f.name] = n;
        break;
      }
      case 'date': {
        if (empty) {
          if (f.required) return bad;
          values[f.name] = null;
          break;
        }
        if (typeof raw !== 'string' || !isValidDate(raw)) return bad;
        values[f.name] = raw;
        break;
      }
      case 'slug': {
        if (empty || typeof raw !== 'string' || !isValidSlugLike(raw)) return bad;
        values[f.name] = raw;
        break;
      }
      case 'enum': {
        if (empty || typeof raw !== 'string' || !f.values.includes(raw)) return bad;
        values[f.name] = raw;
        break;
      }
    }
  }

  if (def.validate) {
    const error = def.validate(values);
    if (error) return { ok: false, error };
  }
  return { ok: true, values };
}

/** Builds the routes for one centre. Every route needs a session, CSRF and a permission. */
export function buildCentreRoutes(def: CentreDef) {
  const r = new Hono<AppEnv>();
  r.use('*', requireSession, requireCsrf);

  r.get('/', requirePermission(def.read), async (c) => {
    const rows = await c.env.DB
      .prepare(
        `SELECT id, review_status, review_note, updated_at, ${def.listColumns.join(', ')}
           FROM ${def.table} ORDER BY updated_at DESC LIMIT 500`,
      )
      .all();
    return c.json({ items: rows.results });
  });

  r.get('/:id', requirePermission(def.read), async (c) => {
    const row = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).bind(c.req.param('id')).first();
    if (!row) return c.json({ error: 'not_found' }, 404);
    return c.json({ item: row });
  });

  r.post('/', requirePermission(def.write), async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json({ error: 'invalid_json' }, 400);
    const parsed = parseValues(def, body);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const user = c.get('user');
    const id = randomToken(12);
    const columns = Object.keys(parsed.values);
    await c.env.DB
      .prepare(
        `INSERT INTO ${def.table} (id, ${columns.join(', ')}, created_by) VALUES (?, ${columns.map(() => '?').join(', ')}, ?)`,
      )
      .bind(id, ...columns.map((k) => parsed.values[k] ?? null), user.id)
      .run();
    await logAudit(c.env.DB, { actorId: user.id, action: `${def.key}.create`, entity: def.key, entityId: id });
    return c.json({ id }, 201);
  });

  /** Editing an approved or submitted record returns it to draft, so the approver sees the final text. */
  r.put('/:id', requirePermission(def.write), async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json({ error: 'invalid_json' }, 400);
    const existing = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    if (!existing) return c.json({ error: 'not_found' }, 404);

    const parsed = parseValues(def, { ...existing, ...body });
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const columns = Object.keys(parsed.values);
    await c.env.DB
      .prepare(
        `UPDATE ${def.table} SET ${columns.map((k) => `${k} = ?`).join(', ')}, ${RESET_TO_DRAFT_SQL}, updated_at = unixepoch() WHERE id = ?`,
      )
      .bind(...columns.map((k) => parsed.values[k] ?? null), id)
      .run();
    await logAudit(c.env.DB, { actorId: c.get('user').id, action: `${def.key}.update`, entity: def.key, entityId: id });
    return c.json({ ok: true });
  });

  if (def.attachable) {
    r.get('/:id/attachments', requirePermission(def.read), (c) => listOwnerAttachments(c, def.attachable!));
    r.post('/:id/attachments', requirePermission(def.write), (c) => uploadOwnerAttachment(c, def.attachable!));
  }
  if (def.generatable) {
    r.post('/:id/generate', requirePermission(def.write), (c) => generateReportAttachment(c));
  }

  r.post('/:id/submit', requirePermission(def.write), async (c) => {
    const id = c.req.param('id');
    const user = c.get('user');
    const result = await submitRecord(c.env.DB, def.table, id, user.id);
    if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${def.key}.submit`, entity: def.key, entityId: id });
    return c.json({ ok: true });
  });

  /** Approval is sensitive, so it needs a fresh two-factor code (step-up), like publishing a page. */
  r.post('/:id/approve', requirePermission(def.approve), requireStepUp, async (c) => {
    const id = c.req.param('id');
    const user = c.get('user');
    const result = await approveRecord(c.env.DB, def.table, id, user.id);
    if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${def.key}.approve`, entity: def.key, entityId: id });
    return c.json({ ok: true });
  });

  r.post('/:id/return', requirePermission(def.approve), async (c) => {
    const id = c.req.param('id');
    const user = c.get('user');
    const body = (await c.req.json().catch(() => ({}))) as { reason?: unknown; note?: unknown };
    const note = typeof body.note === 'string' ? body.note : typeof body.reason === 'string' ? body.reason : '';
    const result = await returnRecord(c.env.DB, def.table, id, user.id, note);
    if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${def.key}.return`, entity: def.key, entityId: id });
    return c.json({ ok: true });
  });

  return r;
}

export const centreRoutes = new Hono<AppEnv>();
for (const def of [ACTIVITIES, IMPACT, REPORTS, GOVERNANCE]) {
  centreRoutes.route(`/${def.key}`, buildCentreRoutes(def));
}
centreRoutes.route('/attachments', attachmentRoutes);
