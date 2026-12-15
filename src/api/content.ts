// Content model: custom content types with typed fields, categories, tags and entries.
// Entries use the shared review workflow. Only approved entries are visible to the public API.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { parseLang, parseViewport, renderEntryPreview } from '../site/entries';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { RESET_TO_DRAFT_SQL, REVIEW_ERROR_STATUS, approveRecord, returnRecord, submitRecord } from '../workflow/review';

export const FIELD_KINDS = ['text', 'longtext', 'number', 'date', 'url', 'boolean', 'select'] as const;
type FieldKind = (typeof FIELD_KINDS)[number];

export interface FieldDef {
  id: string;
  key: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  options: string[];
}

const KEY = /^[a-z][a-z0-9-]{1,39}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type Body = Record<string, unknown>;
type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const parseJson = <T,>(value: string | null | undefined, fallback: T): T => { try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } };
const slugify = (s: string): string =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** Zod schema for one field. Empty values count as absent: required fields then fail as missing. */
function fieldSchema(f: FieldDef): z.ZodTypeAny {
  let base: z.ZodTypeAny;
  switch (f.kind) {
    case 'text':
      base = z.string().trim().min(1).max(300);
      break;
    case 'longtext':
      base = z.string().max(20000);
      break;
    case 'number':
      base = z.number().finite();
      break;
    case 'date':
      base = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)));
      break;
    case 'url':
      // Only https addresses or paths on this site, the same rule as the page builder.
      base = z.string().refine((v) => /^https:\/\/\S+$/.test(v) || /^\/(?!\/)\S*$/.test(v));
      break;
    case 'boolean':
      base = z.boolean();
      break;
    case 'select':
      base = z.string().refine((v) => f.options.includes(v));
      break;
  }
  const empty = (v: unknown) => (v === '' || v === null ? undefined : v);
  return z.preprocess(empty, f.required ? base : base.optional());
}

/**
 * Checks one submitted entry against the type's fields. Unknown keys are dropped.
 * Error codes: missing_<field> for a required field left empty, invalid_<field> for a wrong value.
 */
export function validateEntryData(fields: FieldDef[], data: unknown): Parsed<Record<string, string | number | boolean>> {
  const input = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) shape[f.key] = fieldSchema(f);
  const parsed = z.object(shape).safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const key = String(issue?.path[0] ?? '');
    const field = fields.find((candidate) => candidate.key === key);
    const raw = input[key];
    const missing = Boolean(field?.required && (raw === undefined || raw === null || raw === ''));
    return { ok: false, error: `${missing ? 'missing' : 'invalid'}_${key}` };
  }
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (v !== undefined) out[k] = v as string | number | boolean;
  }
  return { ok: true, value: out };
}

async function fieldsFor(db: D1Database, typeId: string): Promise<FieldDef[]> {
  const rows = await db
    .prepare('SELECT id, key, label, kind, required, options_json FROM content_fields WHERE type_id = ? ORDER BY position, key')
    .bind(typeId)
    .all<{ id: string; key: string; label: string; kind: FieldKind; required: number; options_json: string | null }>();
  return rows.results.map((r) => ({
    id: r.id,
    key: r.key,
    label: r.label,
    kind: r.kind,
    required: r.required === 1,
    options: parseJson<string[]>(r.options_json, []),
  }));
}

async function typeByKey(db: D1Database, key: string) {
  return db.prepare('SELECT id, key, label FROM content_types WHERE key = ?').bind(key).first<{ id: string; key: string; label: string }>();
}

async function tagIdsOk(db: D1Database, ids: string[]): Promise<boolean> {
  for (const id of ids) {
    const row = await db.prepare('SELECT id FROM tags WHERE id = ?').bind(id).first();
    if (!row) return false;
  }
  return true;
}

function parseEntry(body: Body | null): Parsed<{ typeKey: string; slug: string; title: string; data: unknown; categoryId: string | null; tagIds: string[] }> {
  if (!body) return { ok: false, error: 'invalid_body' };
  const slug = text(body.slug, 80);
  const title = text(body.title, 200);
  if (!SLUG.test(slug)) return { ok: false, error: 'invalid_slug' };
  if (!title) return { ok: false, error: 'invalid_title' };
  const typeKey = text(body.type, 40);
  if (!typeKey) return { ok: false, error: 'invalid_type' };
  const categoryId = text(body.categoryId, 64) || null;
  const tagIds = Array.isArray(body.tagIds) ? body.tagIds.filter((t): t is string => typeof t === 'string').slice(0, 20) : [];
  return { ok: true, value: { typeKey, slug, title, data: body.data, categoryId, tagIds } };
}

export const contentRoutes = new Hono<AppEnv>();
contentRoutes.use('*', requireSession, requireCsrf);

// ---- Content types and fields ----
contentRoutes.get('/types', requirePermission('cms.read'), async (c) => {
  const types = await c.env.DB.prepare('SELECT id, key, label FROM content_types ORDER BY label').all<{ id: string; key: string; label: string }>();
  const out = [];
  for (const t of types.results) out.push({ ...t, fields: await fieldsFor(c.env.DB, t.id) });
  return c.json({ types: out });
});

contentRoutes.post('/types', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json<Body>().catch(() => null);
  const key = text(body?.key, 40);
  const label = text(body?.label, 120);
  if (!KEY.test(key)) return c.json({ error: 'invalid_key' }, 400);
  if (!label) return c.json({ error: 'invalid_label' }, 400);
  const id = randomToken(12);
  try {
    await c.env.DB.prepare('INSERT INTO content_types (id, key, label, created_by) VALUES (?, ?, ?, ?)').bind(id, key, label, user.id).run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'key_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_type.create', entity: 'content_type', entityId: id });
  return c.json({ ok: true, id }, 201);
});

contentRoutes.post('/types/:id/fields', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const typeId = c.req.param('id');
  const body = await c.req.json<Body>().catch(() => null);
  const key = text(body?.key, 40);
  const label = text(body?.label, 120);
  const kind = body?.kind;
  if (!/^[a-z][a-z0-9-]*$/.test(key)) return c.json({ error: 'invalid_key' }, 400);
  if (!label) return c.json({ error: 'invalid_label' }, 400);
  if (typeof kind !== 'string' || !(FIELD_KINDS as readonly string[]).includes(kind)) return c.json({ error: 'invalid_kind' }, 400);
  let options: string[] | null = null;
  if (kind === 'select') {
    const list = Array.isArray(body?.options) ? body.options.filter((o): o is string => typeof o === 'string').map((o) => o.trim()).filter(Boolean) : [];
    if (list.length < 1 || list.length > 50) return c.json({ error: 'invalid_options' }, 400);
    options = list.slice(0, 50);
  }
  const type = await c.env.DB.prepare('SELECT id FROM content_types WHERE id = ?').bind(typeId).first();
  if (!type) return c.json({ error: 'not_found' }, 404);
  const id = randomToken(12);
  try {
    await c.env.DB
      .prepare('INSERT INTO content_fields (id, type_id, key, label, kind, required, options_json, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, typeId, key, label, kind, body?.required === true ? 1 : 0, options ? JSON.stringify(options) : null, Number(body?.position) || 0)
      .run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'key_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_field.create', entity: 'content_type', entityId: typeId, detail: { key, kind } });
  return c.json({ ok: true, id }, 201);
});

/**
 * Edit a field's label, whether it is required, its choices and its order. The key and the kind cannot change:
 * entries are stored under the key, and a changed kind would make existing values invalid.
 */
contentRoutes.put('/types/:id/fields/:fieldId', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const { id: typeId, fieldId } = c.req.param();
  const body = await c.req.json<Body>().catch(() => null);
  const label = text(body?.label, 120);
  if (!label) return c.json({ error: 'invalid_label' }, 400);
  const field = await c.env.DB
    .prepare('SELECT id, kind FROM content_fields WHERE id = ? AND type_id = ?')
    .bind(fieldId, typeId)
    .first<{ id: string; kind: FieldKind }>();
  if (!field) return c.json({ error: 'not_found' }, 404);
  let options: string[] | null = null;
  if (field.kind === 'select') {
    const list = Array.isArray(body?.options) ? body.options.filter((o): o is string => typeof o === 'string').map((o) => o.trim()).filter(Boolean) : [];
    if (list.length < 1 || list.length > 50) return c.json({ error: 'invalid_options' }, 400);
    options = list;
  }
  await c.env.DB
    // An omitted position keeps the current one.
    .prepare('UPDATE content_fields SET label = ?, required = ?, options_json = ?, position = COALESCE(?, position) WHERE id = ?')
    .bind(label, body?.required === true ? 1 : 0, options ? JSON.stringify(options) : null, typeof body?.position === 'number' ? body.position : null, fieldId)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_field.update', entity: 'content_type', entityId: typeId, detail: { fieldId } });
  return c.json({ ok: true });
});

/**
 * Remove a field. Existing entries keep their values in the database but no longer show or check that field,
 * and the value is dropped the next time the entry is saved.
 */
contentRoutes.delete('/types/:id/fields/:fieldId', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const { id: typeId, fieldId } = c.req.param();
  const result = await c.env.DB.prepare('DELETE FROM content_fields WHERE id = ? AND type_id = ?').bind(fieldId, typeId).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_field.delete', entity: 'content_type', entityId: typeId, detail: { fieldId } });
  return c.json({ ok: true });
});

// ---- Categories and tags ----
for (const [path, table] of [['categories', 'categories'], ['tags', 'tags']] as const) {
  contentRoutes.get(`/${path}`, requirePermission('cms.read'), async (c) => {
    const rows = await c.env.DB.prepare(`SELECT id, slug, name FROM ${table} ORDER BY name`).all();
    return c.json({ [path]: rows.results });
  });
  contentRoutes.post(`/${path}`, requirePermission('cms.write'), async (c) => {
    const user = c.get('user');
    const body = await c.req.json<Body>().catch(() => null);
    const name = text(body?.name, 80);
    const slug = slugify(name);
    if (!name || !slug) return c.json({ error: 'invalid_name' }, 400);
    const id = randomToken(12);
    try {
      await c.env.DB.prepare(`INSERT INTO ${table} (id, slug, name) VALUES (?, ?, ?)`).bind(id, slug, name).run();
    } catch (err) {
      if (String(err).includes('UNIQUE')) return c.json({ error: 'name_taken' }, 409);
      throw err;
    }
    await logAudit(c.env.DB, { actorId: user.id, action: `${table}.create`, entity: table, entityId: id });
    return c.json({ ok: true, id }, 201);
  });
}

// ---- Entries ----
contentRoutes.get('/entries', requirePermission('cms.read'), async (c) => {
  const typeKey = c.req.query('type') ?? '';
  const type = await typeByKey(c.env.DB, typeKey);
  if (!type) return c.json({ error: 'not_found' }, 404);
  const rows = await c.env.DB
    .prepare(
      `SELECT id, slug, title, data_json, category_id, review_status, submitted_by, reviewed_by, review_note, updated_at
         FROM content_entries WHERE type_id = ? ORDER BY updated_at DESC LIMIT 300`,
    )
    .bind(type.id)
    .all<Record<string, unknown>>();
  // Tag ids come back with each entry, so an edit can send the full list and not silently clear the tags.
  const tags = await c.env.DB
    .prepare('SELECT et.entry_id, et.tag_id FROM entry_tags et JOIN content_entries e ON e.id = et.entry_id WHERE e.type_id = ?')
    .bind(type.id)
    .all<{ entry_id: string; tag_id: string }>();
  const byEntry = new Map<string, string[]>();
  for (const t of tags.results) byEntry.set(t.entry_id, [...(byEntry.get(t.entry_id) ?? []), t.tag_id]);
  return c.json({
    entries: rows.results.map((r) => ({
      ...r,
      data: parseJson<Record<string, string | number | boolean>>(String(r.data_json ?? '{}'), {}),
      tagIds: byEntry.get(String(r.id)) ?? [],
    })),
  });
});

/** Build statements for atomic tag replacement and immutable revision insertion. */
function tagStatements(db: D1Database, entryId: string, tagIds: string[]) {
  return [
    db.prepare('DELETE FROM entry_tags WHERE entry_id = ?').bind(entryId),
    ...tagIds.map((tagId) => db.prepare('INSERT INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').bind(entryId, tagId)),
  ];
}

function revisionStatement(db: D1Database, entryId: string, userId: string, snapshot: Record<string, unknown>, note: string) {
  return db.prepare(
    `INSERT INTO content_entry_revisions (id, entry_id, revision_number, snapshot_json, change_note, created_by)
     SELECT ?, ?, COALESCE(MAX(revision_number), 0) + 1, ?, ?, ? FROM content_entry_revisions WHERE entry_id = ?`,
  ).bind(randomToken(12), entryId, JSON.stringify(snapshot), note.slice(0, 240), userId, entryId);
}

contentRoutes.post('/entries', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const parsed = parseEntry(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  const type = await typeByKey(c.env.DB, v.typeKey);
  if (!type) return c.json({ error: 'unknown_type' }, 400);
  const data = validateEntryData(await fieldsFor(c.env.DB, type.id), v.data);
  if (!data.ok) return c.json({ error: data.error }, 400);
  if (!(await tagIdsOk(c.env.DB, v.tagIds))) return c.json({ error: 'unknown_tag' }, 400);

  const id = randomToken(12);
  const dataJson = JSON.stringify(data.value);
  const snapshot = {
    id, type_id: type.id, slug: v.slug, title: v.title, data_json: dataJson,
    category_id: v.categoryId, review_status: 'draft', submitted_by: null,
    reviewed_by: null, review_note: null, tagIds: v.tagIds,
  };
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO content_entries (id, type_id, slug, title, data_json, category_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, type.id, v.slug, v.title, dataJson, v.categoryId, user.id),
      ...tagStatements(c.env.DB, id, v.tagIds),
      revisionStatement(c.env.DB, id, user.id, snapshot, 'Created'),
    ]);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.create', entity: 'content_entry', entityId: id });
  return c.json({ ok: true, id }, 201);
});

/** Any edit returns the entry to draft, so an approver always sees the final text. */
contentRoutes.put('/entries/:id', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const parsed = parseEntry(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  const existing = await c.env.DB
    .prepare('SELECT id, type_id FROM content_entries WHERE id = ?')
    .bind(id)
    .first<{ id: string; type_id: string }>();
  if (!existing) return c.json({ error: 'not_found' }, 404);
  const data = validateEntryData(await fieldsFor(c.env.DB, existing.type_id), v.data);
  if (!data.ok) return c.json({ error: data.error }, 400);
  if (!(await tagIdsOk(c.env.DB, v.tagIds))) return c.json({ error: 'unknown_tag' }, 400);
  const dataJson = JSON.stringify(data.value);
  const snapshot = {
    id, type_id: existing.type_id, slug: v.slug, title: v.title, data_json: dataJson,
    category_id: v.categoryId, review_status: 'draft', submitted_by: null,
    reviewed_by: null, review_note: null, tagIds: v.tagIds,
  };
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE content_entries SET slug = ?, title = ?, data_json = ?, category_id = ?, ${RESET_TO_DRAFT_SQL}, updated_at = unixepoch() WHERE id = ?`,
      ).bind(v.slug, v.title, dataJson, v.categoryId, id),
      ...tagStatements(c.env.DB, id, v.tagIds),
      revisionStatement(c.env.DB, id, user.id, snapshot, 'Updated'),
    ]);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.update', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

// Private draft preview. This endpoint is never mounted on the public content router.
/**
 * The draft as it would look on the public site, in the public layout, framed at the chosen width.
 * Requires cms.read. Not cached, not indexed, and it never changes the entry.
 */
contentRoutes.get('/entries/:id/preview.html', requirePermission('cms.read'), async (c) => {
  const html = await renderEntryPreview(
    c.env,
    c.req.param('id'),
    parseLang(c.req.query('lang')),
    parseViewport(c.req.query('viewport')),
  );
  if (!html) return c.json({ error: 'not_found' }, 404);
  return c.html(html, 200, {
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
});

contentRoutes.get('/entries/:id/preview', requirePermission('cms.read'), async (c) => {
  const id = c.req.param('id');
  const entry = await c.env.DB.prepare(
    `SELECT e.id, e.type_id, e.slug, e.title, e.data_json, e.category_id, e.review_status,
            e.review_note, e.updated_at, t.key AS type_key, t.label AS type_label
       FROM content_entries e JOIN content_types t ON t.id = e.type_id WHERE e.id = ?`,
  ).bind(id).first<{
    id: string; type_id: string; slug: string; title: string; data_json: string; category_id: string | null;
    review_status: string; review_note: string | null; updated_at: number; type_key: string; type_label: string;
  }>();
  if (!entry) return c.json({ error: 'not_found' }, 404);
  const [fields, tags, translations] = await Promise.all([
    fieldsFor(c.env.DB, entry.type_id),
    c.env.DB.prepare(
      `SELECT t.slug, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = ? ORDER BY t.name`,
    ).bind(id).all<{ slug: string; name: string }>(),
    c.env.DB.prepare(
      `SELECT t.locale, e.slug, e.title, e.review_status FROM content_entry_translations t
         JOIN content_entries e ON e.id = t.translated_entry_id WHERE t.source_entry_id = ? ORDER BY t.locale`,
    ).bind(id).all<{ locale: string; slug: string; title: string; review_status: string }>(),
  ]);
  return c.json({
    preview: {
      id: entry.id, slug: entry.slug, title: entry.title, typeKey: entry.type_key, typeLabel: entry.type_label,
      categoryId: entry.category_id, reviewStatus: entry.review_status, reviewNote: entry.review_note,
      updatedAt: entry.updated_at, fields: fields.map(({ key, label, kind }) => ({ key, label, kind })),
      data: parseJson<Record<string, string | number | boolean>>(entry.data_json, {}),
      tags: tags.results, translations: translations.results,
    },
  });
});

// Immutable revision history. Restore creates a new draft revision; it never rewrites history.
contentRoutes.get('/entries/:id/revisions', requirePermission('cms.read'), async (c) => {
  const id = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT id FROM content_entries WHERE id = ?').bind(id).first();
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.revision_number, r.change_note, r.created_at, u.name AS author_name
       FROM content_entry_revisions r LEFT JOIN users u ON u.id = r.created_by
      WHERE r.entry_id = ? ORDER BY r.revision_number DESC LIMIT 100`,
  ).bind(id).all();
  return c.json({ revisions: rows.results });
});

contentRoutes.post('/entries/:id/revisions/:revisionId/restore', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const { id, revisionId } = c.req.param();
  const revision = await c.env.DB.prepare(
    'SELECT snapshot_json FROM content_entry_revisions WHERE id = ? AND entry_id = ?',
  ).bind(revisionId, id).first<{ snapshot_json: string }>();
  if (!revision) return c.json({ error: 'not_found' }, 404);
  let snapshot: Record<string, unknown>;
  try { snapshot = JSON.parse(revision.snapshot_json) as Record<string, unknown>; } catch { return c.json({ error: 'revision_corrupt' }, 409); }
  const slug = typeof snapshot.slug === 'string' ? snapshot.slug : '';
  const title = typeof snapshot.title === 'string' ? snapshot.title : '';
  const dataJson = typeof snapshot.data_json === 'string' ? snapshot.data_json : '{}';
  const categoryId = typeof snapshot.category_id === 'string' ? snapshot.category_id : null;
  if (!SLUG.test(slug) || !title || dataJson.length > 100_000) return c.json({ error: 'revision_invalid' }, 409);
  let restoredData: unknown;
  try { restoredData = JSON.parse(dataJson); } catch { return c.json({ error: 'revision_invalid' }, 409); }
  const current = await c.env.DB.prepare('SELECT type_id FROM content_entries WHERE id = ?').bind(id).first<{ type_id: string }>();
  if (!current) return c.json({ error: 'not_found' }, 404);
  const checkedData = validateEntryData(await fieldsFor(c.env.DB, current.type_id), restoredData);
  if (!checkedData.ok) return c.json({ error: 'revision_invalid' }, 409);
  const tagIds = Array.isArray(snapshot.tagIds) ? snapshot.tagIds.filter((v): v is string => typeof v === 'string').slice(0, 20) : [];
  if (!(await tagIdsOk(c.env.DB, tagIds))) return c.json({ error: 'revision_invalid' }, 409);
  const restoredJson = JSON.stringify(checkedData.value);
  const restoredSnapshot = {
    ...snapshot, id, type_id: current.type_id, slug, title, data_json: restoredJson,
    category_id: categoryId, review_status: 'draft', submitted_by: null,
    reviewed_by: null, review_note: null, tagIds,
  };
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE content_entries SET slug = ?, title = ?, data_json = ?, category_id = ?, ${RESET_TO_DRAFT_SQL}, updated_at = unixepoch() WHERE id = ?`,
      ).bind(slug, title, restoredJson, categoryId, id),
      ...tagStatements(c.env.DB, id, tagIds),
      revisionStatement(c.env.DB, id, user.id, restoredSnapshot, `Restored revision ${revisionId}`),
    ]);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.revision_restore', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

// Link an existing Hindi or English entry as a translation of another entry.
contentRoutes.get('/entries/:id/translations', requirePermission('cms.read'), async (c) => {
  const id = c.req.param('id');
  const rows = await c.env.DB.prepare(
    `SELECT t.locale, e.id, e.slug, e.title, e.review_status
       FROM content_entry_translations t JOIN content_entries e ON e.id = t.translated_entry_id
      WHERE t.source_entry_id = ? ORDER BY t.locale`,
  ).bind(id).all();
  return c.json({ translations: rows.results });
});

contentRoutes.put('/entries/:id/translations/:locale', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const sourceId = c.req.param('id');
  const locale = c.req.param('locale');
  if (locale !== 'en' && locale !== 'hi') return c.json({ error: 'invalid_locale' }, 400);
  const body = await c.req.json<{ translatedEntryId?: unknown }>().catch(() => null);
  const targetId = typeof body?.translatedEntryId === 'string' ? body.translatedEntryId : '';
  if (!targetId || targetId === sourceId) return c.json({ error: 'invalid_translation' }, 400);
  const pair = await c.env.DB.prepare(
    `SELECT a.type_id AS source_type, b.type_id AS target_type
       FROM content_entries a JOIN content_entries b ON b.id = ? WHERE a.id = ?`,
  ).bind(targetId, sourceId).first<{ source_type: string; target_type: string }>();
  if (!pair) return c.json({ error: 'not_found' }, 404);
  if (pair.source_type !== pair.target_type) return c.json({ error: 'translation_type_mismatch' }, 400);
  const cycle = await c.env.DB.prepare(
    `SELECT 1 AS hit FROM content_entry_translations
      WHERE source_entry_id = ? OR translated_entry_id = ? LIMIT 1`,
  ).bind(targetId, sourceId).first();
  if (cycle) return c.json({ error: 'translation_cycle' }, 409);
  try {
    await c.env.DB.prepare(
      `INSERT INTO content_entry_translations(source_entry_id, locale, translated_entry_id, created_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(source_entry_id, locale) DO UPDATE SET translated_entry_id = excluded.translated_entry_id, created_by = excluded.created_by, created_at = unixepoch()`,
    ).bind(sourceId, locale, targetId, user.id).run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'translation_already_linked' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.translation_link', entity: 'content_entry', entityId: sourceId, detail: { locale } });
  return c.json({ ok: true });
});

contentRoutes.delete('/entries/:id/translations/:locale', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const { id, locale } = c.req.param();
  if (locale !== 'en' && locale !== 'hi') return c.json({ error: 'invalid_locale' }, 400);
  const result = await c.env.DB.prepare('DELETE FROM content_entry_translations WHERE source_entry_id = ? AND locale = ?').bind(id, locale).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.translation_unlink', entity: 'content_entry', entityId: id, detail: { locale } });
  return c.json({ ok: true });
});

contentRoutes.post('/entries/:id/unpublish', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const result = await c.env.DB.prepare(
    `UPDATE content_entries SET review_status = 'draft', submitted_by = NULL, reviewed_by = NULL,
            review_note = 'Unpublished by administrator', updated_at = unixepoch()
      WHERE id = ? AND review_status = 'approved'`,
  ).bind(id).run();
  if (!result.meta.changes) return c.json({ error: 'not_published_or_not_found' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entry.unpublish', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

contentRoutes.post('/entries/:id/submit', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const r = await submitRecord(c.env.DB, 'content_entries', id, user.id);
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entries.submit', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

contentRoutes.post('/entries/:id/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const r = await approveRecord(c.env.DB, 'content_entries', id, user.id);
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entries.approve', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

contentRoutes.post('/entries/:id/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json<{ reason?: unknown }>().catch(() => null);
  const r = await returnRecord(c.env.DB, 'content_entries', id, user.id, typeof body?.reason === 'string' ? body.reason : '');
  if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'content_entries.return', entity: 'content_entry', entityId: id });
  return c.json({ ok: true });
});

/**
 * Public read: approved entries of one type, optionally filtered by category or tag.
 * Drafts and submitted entries never appear here.
 */
export const contentPublicRoutes = new Hono<AppEnv>();
contentPublicRoutes.get('/:typeKey/:slug', async (c) => {
  const type = await typeByKey(c.env.DB, c.req.param('typeKey'));
  if (!type) return c.json({ error: 'not_found' }, 404);
  const entry = await c.env.DB.prepare(
    `SELECT e.id, e.slug, e.title, e.data_json, e.updated_at, cat.slug AS category
       FROM content_entries e LEFT JOIN categories cat ON cat.id = e.category_id
      WHERE e.type_id = ? AND e.slug = ? AND e.review_status = 'approved'`,
  ).bind(type.id, c.req.param('slug')).first<{ id: string; slug: string; title: string; data_json: string; updated_at: number; category: string | null }>();
  if (!entry) return c.json({ error: 'not_found' }, 404);
  const tags = await c.env.DB.prepare(
    `SELECT t.slug, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = ? ORDER BY t.name`,
  ).bind(entry.id).all<{ slug: string; name: string }>();
  const translations = await c.env.DB.prepare(
    `SELECT locale, e.slug, e.title FROM content_entry_translations t
       JOIN content_entries e ON e.id = t.translated_entry_id
      WHERE t.source_entry_id = ? AND e.review_status = 'approved' ORDER BY locale`,
  ).bind(entry.id).all<{ locale: string; slug: string; title: string }>();
  return c.json({
    type: type.key,
    entry: {
      slug: entry.slug, title: entry.title, category: entry.category,
      updatedAt: entry.updated_at,
      data: parseJson<Record<string, string | number | boolean>>(entry.data_json, {}),
      tags: tags.results,
      translations: Object.fromEntries(translations.results.map((row) => [row.locale, { slug: row.slug, title: row.title }])),
    },
  });
});

contentPublicRoutes.get('/:typeKey', async (c) => {
  const type = await typeByKey(c.env.DB, c.req.param('typeKey'));
  if (!type) return c.json({ error: 'not_found' }, 404);
  const category = c.req.query('category') ?? '';
  const tag = c.req.query('tag') ?? '';
  const rows = await c.env.DB
    .prepare(
      `SELECT e.id, e.slug, e.title, e.data_json, e.updated_at, cat.slug AS category
         FROM content_entries e
         LEFT JOIN categories cat ON cat.id = e.category_id
        WHERE e.type_id = ? AND e.review_status = 'approved'
          AND (? = '' OR cat.slug = ?)
          AND (? = '' OR EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.slug = ?))
        ORDER BY e.updated_at DESC LIMIT 100`,
    )
    .bind(type.id, category, category, tag, tag)
    .all<{ id: string; slug: string; title: string; data_json: string; updated_at: number; category: string | null }>();
  const ids = rows.results.map((row) => row.id);
  const translationMap = new Map<string, Record<string, { slug: string; title: string; status: string }>>();
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(', ');
    const translations = await c.env.DB.prepare(
      `SELECT t.source_entry_id, t.locale, e.slug, e.title, e.review_status
         FROM content_entry_translations t JOIN content_entries e ON e.id = t.translated_entry_id
        WHERE t.source_entry_id IN (${placeholders}) AND e.review_status = 'approved'`,
    ).bind(...ids).all<{ source_entry_id: string; locale: string; slug: string; title: string; review_status: string }>();
    for (const item of translations.results) {
      const current = translationMap.get(item.source_entry_id) ?? {};
      current[item.locale] = { slug: item.slug, title: item.title, status: item.review_status };
      translationMap.set(item.source_entry_id, current);
    }
  }
  return c.json({
    type: type.key,
    entries: rows.results.map((r) => ({
      slug: r.slug,
      title: r.title,
      category: r.category,
      updatedAt: r.updated_at,
      data: parseJson<Record<string, string | number | boolean>>(r.data_json, {}),
      translations: translationMap.get(r.id) ?? {},
    })),
  });
});
